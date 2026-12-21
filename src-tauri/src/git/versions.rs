use super::tree::{RawChange, is_file_mode};
use super::{Error, Git, git_dir, io_failure, object_id, paths};
use crate::library::names;
use crate::sync::format::{LEGACY, Manifest, object};
use serde::Serialize;
use serde_json::{Map, Value};
use std::cmp::Reverse;
use std::collections::{BTreeSet, BinaryHeap, HashMap, HashSet};
use std::path::Path;
use std::time::{Duration, Instant};
use std::{fs, io};

const MANIFESTS: &str = ":(glob)*/project.json";

const DRAFTS: &str = ":(glob)*/drafts/*.tir";

const CAP: usize = 10_000;

const DEADLINE: Duration = Duration::from_secs(10);

pub(crate) struct OpenDraft {
    pub(crate) folder: String,
    pub(crate) project: String,
    pub(crate) draft: String,
    pub(crate) explicit: bool,
    pub(crate) project_elsewhere: bool,
    pub(crate) entries: HashSet<String>,
}

#[derive(Debug, Default, PartialEq)]
pub(crate) struct Found {
    pub(crate) versions: Vec<Version>,
    pub(crate) limits: BTreeSet<Limit>,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Version {
    pub(crate) commit: String,
    pub(crate) path: String,
    pub(crate) blob: String,
    pub(crate) authored: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Limit {
    UncertainStart,
    OlderNotSearched,
    Uncertain,
    Unreadable,
    ShallowBoundary,
    MissingDraftBytes,
}

#[derive(Clone, Debug, PartialEq)]
struct Place {
    folder: String,
    file: String,
    manifest: String,
    draft: Option<String>,
}

impl Place {
    fn path(&self) -> String {
        names::draft_path(&self.folder, &self.file)
    }
}

enum Start {
    Nothing,
    Limited(Limit),
    At(Place),
}

enum Followed {
    To(Place),
    Begins,
    Limited(Limit),
}

struct Parent {
    at: Option<usize>,
    place: Place,
}

enum Slot {
    Placed(Place),
    Conflicted,
}

#[derive(Clone)]
enum Held {
    Blob(String),
    Absent,
    BeyondCap,
}

enum Base {
    At(usize),
    Unrelated,
    Unknown(Limit),
}

struct Ends {
    before: Option<String>,
    after: Option<String>,
}

#[derive(Default)]
struct Diff(HashMap<String, Ends>);

impl Diff {
    fn add(&mut self, raw: &[u8], path: &[u8]) -> Option<()> {
        let change = RawChange::parse(raw)?;
        let Ok(path) = std::str::from_utf8(path) else {
            return Some(());
        };
        if names::is_draft_path(path) || recorded_manifest(path).is_some() {
            let ends = Ends {
                before: file_blob(change.old_mode, change.old_id),
                after: file_blob(change.new_mode, change.new_id),
            };
            self.0.insert(path.to_owned(), ends);
        }
        Some(())
    }

    fn manifests(&self) -> impl Iterator<Item = (&str, &Ends)> {
        self.0
            .iter()
            .filter_map(|(path, ends)| Some((recorded_manifest(path)?, ends)))
    }

    fn blobs(&self) -> impl Iterator<Item = &str> {
        self.manifests()
            .flat_map(|(_, ends)| [ends.before.as_deref(), ends.after.as_deref()])
            .flatten()
    }
}

struct Commit {
    id: String,
    parents: Vec<String>,
    authored: i64,
    diff: Diff,
}

impl Commit {
    fn read(header: &[u8]) -> Option<Self> {
        let header = std::str::from_utf8(header).ok()?;
        let mut fields: Vec<&str> = header
            .split(' ')
            .filter(|field| !field.is_empty())
            .collect();
        let authored = fields.pop()?.parse().ok()?;
        let mut ids = fields.into_iter();
        let id = ids.next()?;
        let parents: Vec<String> = ids.map(str::to_owned).collect();
        if !object_id(id) || !parents.iter().all(|parent| object_id(parent)) {
            return None;
        }
        Some(Commit {
            id: id.to_owned(),
            parents,
            authored,
            diff: Diff::default(),
        })
    }
}

struct Graph {
    commits: Vec<Commit>,
    parents: Vec<Vec<Option<usize>>>,
    shallow: Vec<bool>,
    order: Vec<usize>,
    rank: Vec<usize>,
}

impl Graph {
    fn new(commits: Vec<Commit>, shallow: &HashSet<String>) -> Self {
        let index: HashMap<&str, usize> = commits
            .iter()
            .enumerate()
            .map(|(at, commit)| (commit.id.as_str(), at))
            .collect();
        let parents: Vec<Vec<Option<usize>>> = commits
            .iter()
            .map(|commit| {
                commit
                    .parents
                    .iter()
                    .map(|parent| index.get(parent.as_str()).copied())
                    .collect()
            })
            .collect();
        let order = children_first(&parents);
        let mut rank = vec![0; commits.len()];
        for (position, &at) in order.iter().enumerate() {
            rank[at] = position;
        }
        let shallow = commits
            .iter()
            .map(|commit| shallow.contains(&commit.id))
            .collect();
        Graph {
            commits,
            parents,
            shallow,
            order,
            rank,
        }
    }

    fn history_of(&self, path: &str) -> Vec<Held> {
        let mut held = vec![Held::Absent; self.commits.len()];
        for &at in self.order.iter().rev() {
            held[at] = match self.commits[at].diff.0.get(path) {
                Some(ends) => ends.after.clone().map_or(Held::Absent, Held::Blob),
                None => match self.parents[at].first() {
                    None => Held::Absent,
                    Some(Some(parent)) => held[*parent].clone(),
                    Some(None) => Held::BeyondCap,
                },
            };
        }
        held
    }

    fn merge_base(&self, first: usize, second: usize) -> Base {
        let (mine, my_edge) = self.ancestry(first);
        let (theirs, their_edge) = self.ancestry(second);
        let common = (0..self.commits.len())
            .filter(|&at| mine[at] && theirs[at])
            .min_by_key(|&at| self.rank[at]);
        match (common, my_edge.or(their_edge)) {
            (Some(base), _) => Base::At(base),
            (None, Some(edge)) => Base::Unknown(edge),
            (None, None) => Base::Unrelated,
        }
    }

    fn ancestry(&self, from: usize) -> (Vec<bool>, Option<Limit>) {
        let mut seen = vec![false; self.commits.len()];
        let mut edge = None;
        let mut waiting = vec![from];
        seen[from] = true;
        while let Some(at) = waiting.pop() {
            if self.shallow[at] {
                edge = edge.or(Some(Limit::ShallowBoundary));
            }
            for parent in &self.parents[at] {
                match *parent {
                    Some(parent) if !seen[parent] => {
                        seen[parent] = true;
                        waiting.push(parent);
                    }
                    Some(_) => {}
                    None => edge = Some(Limit::OlderNotSearched),
                }
            }
        }
        (seen, edge)
    }
}

#[derive(Default)]
struct Manifests(HashMap<String, Option<Map<String, Value>>>);

impl Manifests {
    fn read_more<'a>(
        &mut self,
        git: &Git,
        root: &Path,
        blobs: impl Iterator<Item = &'a str>,
    ) -> Result<(), Error> {
        let wanted: HashSet<&str> = blobs.filter(|blob| !self.0.contains_key(*blob)).collect();
        let mut read = git.blobs(root, wanted.iter().copied())?;
        for blob in wanted {
            let data = read
                .remove(blob)
                .and_then(|bytes| object(&bytes).ok())
                .filter(|data| Manifest::read(data).is_ok());
            self.0.insert(blob.to_owned(), data);
        }
        Ok(())
    }

    fn get(&self, blob: &str) -> Option<Manifest<'_>> {
        Manifest::read(self.0.get(blob)?.as_ref()?).ok()
    }
}

impl Git {
    pub(crate) fn versions(&self, root: &Path, draft: &OpenDraft) -> Result<Found, Error> {
        self.until(Instant::now() + DEADLINE)
            .versions_within(root, draft, CAP)
    }

    fn versions_within(&self, root: &Path, draft: &OpenDraft, cap: usize) -> Result<Found, Error> {
        if !git_dir(root)? {
            return Ok(Found::default());
        }
        let Some(head) = self.head(root)? else {
            return Ok(Found::default());
        };
        let mut manifests = Manifests::default();
        let start = match self.start(root, &head, draft, &mut manifests)? {
            Start::Nothing => return Ok(Found::default()),
            Start::Limited(limit) => {
                return Ok(Found {
                    versions: Vec::new(),
                    limits: BTreeSet::from([limit]),
                });
            }
            Start::At(place) => place,
        };
        let commits = self.walk(root, &head, cap)?;
        let second = self.second_parents(root, &commits)?;
        let named = commits
            .iter()
            .flat_map(|commit| commit.diff.blobs())
            .chain(second.values().flat_map(Diff::blobs));
        manifests.read_more(self, root, named)?;
        let graph = Graph::new(commits, &shallow_boundary(root)?);
        let found = Lookup {
            git: self,
            root,
            draft,
            graph: &graph,
            second: &second,
            manifests,
            histories: HashMap::new(),
            limits: BTreeSet::new(),
        }
        .follow(&head, start)?;
        self.without_missing_bytes(root, found)
    }

    fn start(
        &self,
        root: &Path,
        head: &str,
        draft: &OpenDraft,
        manifests: &mut Manifests,
    ) -> Result<Start, Error> {
        let files = self.files_at(root, head)?;
        let recorded: Vec<(&str, &str)> = files
            .iter()
            .filter_map(|(path, blob)| Some((recorded_manifest(path)?, blob.as_str())))
            .collect();
        manifests.read_more(self, root, recorded.iter().map(|(_, blob)| *blob))?;
        let mut holding = Vec::new();
        let mut unreadable = Vec::new();
        for &(folder, blob) in &recorded {
            match manifests.get(blob) {
                Some(manifest) if manifest.holds(folder, &draft.project) => {
                    holding.push((folder, blob));
                }
                Some(_) => {}
                None => unreadable.push(folder),
            }
        }
        let chosen = match holding.iter().find(|(folder, _)| *folder == draft.folder) {
            Some(same) => *same,
            None if !unreadable.is_empty() => return Ok(Start::Limited(Limit::Unreadable)),
            None => match holding.as_slice() {
                [] if !draft.project_elsewhere => return Ok(Start::Nothing),
                [(folder, blob)]
                    if draft.explicit
                        && !draft.project_elsewhere
                        && !draft.entries.contains(*folder) =>
                {
                    (*folder, *blob)
                }
                _ => return Ok(Start::Limited(Limit::UncertainStart)),
            },
        };
        let (folder, blob) = chosen;
        let Some(file) = manifests
            .get(blob)
            .and_then(|manifest| manifest.file_of(folder, &draft.draft))
        else {
            return Ok(Start::Nothing);
        };
        Ok(Start::At(Place {
            folder: folder.to_owned(),
            file: file.to_owned(),
            manifest: blob.to_owned(),
            draft: files.get(&names::draft_path(folder, file)).cloned(),
        }))
    }

    fn walk(&self, root: &Path, head: &str, cap: usize) -> Result<Vec<Commit>, Error> {
        let most = format!("--max-count={cap}");
        let log = self.run(
            root,
            &[
                "log",
                &most,
                "--full-history",
                "--sparse",
                "--diff-merges=first-parent",
                "--raw",
                "--no-renames",
                "--no-abbrev",
                "--root",
                "--no-ext-diff",
                "--no-textconv",
                "-z",
                "--format=tformat:%x00%H %P %at",
                head,
                "--",
                MANIFESTS,
                DRAFTS,
            ],
        )?;
        walked(&log).ok_or_else(unreadable_history)
    }

    fn second_parents(
        &self,
        root: &Path,
        commits: &[Commit],
    ) -> Result<HashMap<String, Diff>, Error> {
        let mut input = Vec::new();
        for commit in commits {
            if let [_, second, ..] = commit.parents.as_slice() {
                input.extend_from_slice(format!("{} {second}\n", commit.id).as_bytes());
            }
        }
        if input.is_empty() {
            return Ok(HashMap::new());
        }
        let compared = self.run_with_input(
            root,
            &[
                "diff-tree",
                "--stdin",
                "-r",
                "--raw",
                "--no-renames",
                "--no-abbrev",
                "-z",
                "--",
                MANIFESTS,
                DRAFTS,
            ],
            input,
        )?;
        merge_diffs(&compared).ok_or_else(unreadable_history)
    }

    fn without_missing_bytes(&self, root: &Path, mut found: Found) -> Result<Found, Error> {
        let present = self.present_blobs(
            root,
            found.versions.iter().map(|version| version.blob.as_str()),
        )?;
        let listed = found.versions.len();
        found
            .versions
            .retain(|version| present.contains(&version.blob));
        if found.versions.len() < listed {
            found.limits.insert(Limit::MissingDraftBytes);
        }
        Ok(found)
    }
}

struct Lookup<'a> {
    git: &'a Git,
    root: &'a Path,
    draft: &'a OpenDraft,
    graph: &'a Graph,
    second: &'a HashMap<String, Diff>,
    manifests: Manifests,
    histories: HashMap<String, Vec<Held>>,
    limits: BTreeSet<Limit>,
}

impl Lookup<'_> {
    fn follow(mut self, head: &str, start: Place) -> Result<Found, Error> {
        let graph = self.graph;
        let mut slots: Vec<Option<Slot>> = Vec::new();
        slots.resize_with(graph.commits.len(), || None);
        if let Some(at) = graph.commits.iter().position(|commit| commit.id == head) {
            slots[at] = Some(Slot::Placed(start));
        }
        let mut followed: Vec<Vec<Parent>> = Vec::new();
        followed.resize_with(graph.commits.len(), Vec::new);
        for &at in &graph.order {
            let Some(Slot::Placed(place)) = &slots[at] else {
                continue;
            };
            if graph.shallow[at] {
                self.limits.insert(Limit::ShallowBoundary);
            }
            let parents = self.parents(at, &place.clone())?;
            for parent in &parents {
                let Some(earlier) = parent.at else {
                    self.limits.insert(Limit::OlderNotSearched);
                    continue;
                };
                match &slots[earlier] {
                    None => slots[earlier] = Some(Slot::Placed(parent.place.clone())),
                    Some(Slot::Placed(held)) if *held == parent.place => {}
                    Some(_) => {
                        slots[earlier] = Some(Slot::Conflicted);
                        self.limits.insert(Limit::Uncertain);
                    }
                }
            }
            followed[at] = parents;
        }
        let mut versions: Vec<(usize, Version)> = Vec::new();
        for (position, &at) in graph.order.iter().enumerate() {
            let Some(Slot::Placed(place)) = &slots[at] else {
                continue;
            };
            let Some(blob) = place.draft.as_ref().filter(|_| !graph.shallow[at]) else {
                continue;
            };
            let kept = followed[at].iter().any(|parent| {
                parent.place.draft.as_ref() == Some(blob)
                    && parent
                        .at
                        .is_none_or(|earlier| matches!(slots[earlier], Some(Slot::Placed(_))))
            });
            if !kept {
                let commit = &graph.commits[at];
                versions.push((
                    position,
                    Version {
                        commit: commit.id.clone(),
                        path: place.path(),
                        blob: blob.clone(),
                        authored: commit.authored,
                    },
                ));
            }
        }
        versions.sort_by_key(|(position, version)| (Reverse(version.authored), *position));
        Ok(Found {
            versions: versions.into_iter().map(|(_, version)| version).collect(),
            limits: self.limits,
        })
    }

    fn parents(&mut self, at: usize, place: &Place) -> Result<Vec<Parent>, Error> {
        let graph = self.graph;
        let commit = &graph.commits[at];
        if commit.parents.len() > 2 {
            self.limits.insert(Limit::Uncertain);
        }
        let unchanged = Diff::default();
        let mut placed = Vec::new();
        for (nth, &earlier) in graph.parents[at].iter().take(2).enumerate() {
            let diff = match nth {
                0 => &commit.diff,
                _ => self.second.get(&commit.id).unwrap_or(&unchanged),
            };
            match self.parent_place(place, diff, &commit.id)? {
                Followed::To(place) => placed.push(Parent { at: earlier, place }),
                Followed::Begins => {}
                Followed::Limited(limit) => {
                    self.limits.insert(limit);
                }
            }
        }
        if let [first, second] = placed.as_slice()
            && self.legacy()
            && let Some(limit) = self.made_apart(first, second)
        {
            placed.clear();
            self.limits.insert(limit);
        }
        Ok(placed)
    }

    fn parent_place(&self, place: &Place, diff: &Diff, commit: &str) -> Result<Followed, Error> {
        let Some(manifest) = diff.0.get(&names::manifest_path(&place.folder)) else {
            let draft = match diff.0.get(&place.path()) {
                Some(ends) => ends.before.clone(),
                None => place.draft.clone(),
            };
            return Ok(Followed::To(Place {
                draft,
                ..place.clone()
            }));
        };
        if let Some(before) = &manifest.before {
            match self.holds(before, &place.folder) {
                Some(true) => return self.found_in(&place.folder, before, diff, place, commit),
                Some(false) => {}
                None => return Ok(Followed::Limited(Limit::Unreadable)),
            }
        }
        let explicit = self
            .manifests
            .get(&place.manifest)
            .is_some_and(|manifest| manifest.explicit());
        if !explicit {
            return Ok(Followed::Begins);
        }
        let mut held_before = Vec::new();
        let mut held_after = false;
        for (folder, ends) in diff.manifests() {
            if folder == place.folder {
                continue;
            }
            if let Some(before) = &ends.before {
                match self.holds(before, folder) {
                    Some(true) => held_before.push((folder, before)),
                    Some(false) => {}
                    None => return Ok(Followed::Limited(Limit::Unreadable)),
                }
            }
            if let Some(after) = &ends.after {
                match self.holds(after, folder) {
                    Some(held) => held_after |= held,
                    None => return Ok(Followed::Limited(Limit::Unreadable)),
                }
            }
        }
        match held_before.as_slice() {
            [] => Ok(Followed::Begins),
            [(folder, before)] if !held_after => self.found_in(folder, before, diff, place, commit),
            _ => Ok(Followed::Limited(Limit::Uncertain)),
        }
    }

    fn found_in(
        &self,
        folder: &str,
        manifest: &str,
        diff: &Diff,
        place: &Place,
        commit: &str,
    ) -> Result<Followed, Error> {
        let Some(file) = self
            .manifests
            .get(manifest)
            .and_then(|read| read.file_of(folder, &self.draft.draft))
        else {
            return Ok(Followed::Begins);
        };
        let path = names::draft_path(folder, file);
        let draft = match diff.0.get(&path) {
            Some(ends) => ends.before.clone(),
            None if path == place.path() => place.draft.clone(),
            None => self.git.file_at(self.root, commit, &path)?,
        };
        Ok(Followed::To(Place {
            folder: folder.to_owned(),
            file: file.to_owned(),
            manifest: manifest.to_owned(),
            draft,
        }))
    }

    fn holds(&self, manifest: &str, folder: &str) -> Option<bool> {
        self.manifests
            .get(manifest)
            .map(|read| read.holds(folder, &self.draft.project))
    }

    fn legacy(&self) -> bool {
        self.draft.project.starts_with(LEGACY) || self.draft.draft.starts_with(LEGACY)
    }

    fn made_apart(&mut self, first: &Parent, second: &Parent) -> Option<Limit> {
        let (Some(mine), Some(theirs)) = (first.at, second.at) else {
            return Some(Limit::OlderNotSearched);
        };
        let base = match self.graph.merge_base(mine, theirs) {
            Base::At(base) => base,
            Base::Unrelated => return Some(Limit::Uncertain),
            Base::Unknown(limit) => return Some(limit),
        };
        let folders: BTreeSet<&str> = [&first.place.folder, &second.place.folder]
            .into_iter()
            .map(String::as_str)
            .collect();
        let mut unsure = None;
        for folder in folders {
            match self.held_at(base, &names::manifest_path(folder)) {
                Held::Blob(blob) => match self.manifests.get(&blob) {
                    Some(manifest)
                        if manifest.holds(folder, &self.draft.project)
                            && manifest.file_of(folder, &self.draft.draft).is_some() =>
                    {
                        return None;
                    }
                    Some(_) => {}
                    None => unsure = Some(Limit::Unreadable),
                },
                Held::Absent => {}
                Held::BeyondCap => unsure = unsure.or(Some(Limit::OlderNotSearched)),
            }
        }
        Some(unsure.unwrap_or(Limit::Uncertain))
    }

    fn held_at(&mut self, at: usize, path: &str) -> Held {
        let graph = self.graph;
        self.histories
            .entry(path.to_owned())
            .or_insert_with(|| graph.history_of(path))[at]
            .clone()
    }
}

fn children_first(parents: &[Vec<Option<usize>>]) -> Vec<usize> {
    let mut children = vec![0_usize; parents.len()];
    for &parent in parents.iter().flatten().flatten() {
        children[parent] += 1;
    }
    let mut ready: BinaryHeap<Reverse<usize>> = (0..parents.len())
        .filter(|&at| children[at] == 0)
        .map(Reverse)
        .collect();
    let mut order = Vec::with_capacity(parents.len());
    while let Some(Reverse(at)) = ready.pop() {
        order.push(at);
        for &parent in parents[at].iter().flatten() {
            children[parent] -= 1;
            if children[parent] == 0 {
                ready.push(Reverse(parent));
            }
        }
    }
    order
}

fn shallow_boundary(root: &Path) -> Result<HashSet<String>, Error> {
    match fs::read_to_string(root.join(".git/shallow")) {
        Ok(listed) => Ok(listed
            .lines()
            .filter(|id| object_id(id))
            .map(str::to_owned)
            .collect()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(HashSet::new()),
        Err(error) => Err(io_failure(error)),
    }
}

fn walked(log: &[u8]) -> Option<Vec<Commit>> {
    let mut fields = log.split(|&byte| byte == 0).peekable();
    let mut commits: Vec<Commit> = Vec::new();
    while let Some(field) = fields.next() {
        if field.is_empty() {
            if fields.peek().is_none() {
                break;
            }
            commits.push(Commit::read(fields.next()?)?);
        } else {
            let path = fields.next()?;
            commits.last_mut()?.diff.add(field, path)?;
        }
    }
    Some(commits)
}

fn merge_diffs(compared: &[u8]) -> Option<HashMap<String, Diff>> {
    let mut diffs: HashMap<String, Diff> = HashMap::new();
    let mut fields = paths(compared);
    let mut current = None;
    while let Some(field) = fields.next() {
        if field.trim_ascii_start().starts_with(b":") {
            let path = fields.next()?;
            diffs.get_mut(current.as_ref()?)?.add(field, path)?;
        } else {
            let id = std::str::from_utf8(field).ok().filter(|id| object_id(id))?;
            diffs.entry(id.to_owned()).or_default();
            current = Some(id.to_owned());
        }
    }
    Some(diffs)
}

fn recorded_manifest(path: &str) -> Option<&str> {
    names::manifest_folder(path).filter(|_| names::is_backup_path(path))
}

fn file_blob(mode: &[u8], id: &[u8]) -> Option<String> {
    is_file_mode(mode).then(|| String::from_utf8_lossy(id).into_owned())
}

fn unreadable_history() -> Error {
    Error::Damaged("Git returned history Tir could not read.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::versions::draft_on_disk;
    use crate::sync::format::PROJECT_VERSION;
    use crate::test_support::{TempDir, elsewhere, elsewhere_with, initialised, snapshot, wrapped};
    use serde_json::json;
    use std::path::PathBuf;

    const COMPLETE: &[Limit] = &[];

    const UNCERTAIN: &[Limit] = &[Limit::Uncertain];

    const UNCERTAIN_START: &[Limit] = &[Limit::UncertainStart];

    struct History {
        dir: TempDir,
        git: Git,
        root: PathBuf,
        minutes: i64,
        head: Option<String>,
    }

    impl History {
        fn new() -> Self {
            let dir = TempDir::new();
            let (git, root) = initialised(&dir);
            fs::remove_dir_all(root.join("Salt Line")).unwrap();
            History {
                dir,
                git,
                root,
                minutes: 0,
                head: None,
            }
        }

        fn project(&self, folder: &str, manifest: Value) -> &Self {
            fs::create_dir_all(self.root.join(folder).join("drafts")).unwrap();
            fs::write(
                self.root.join(names::manifest_path(folder)),
                format!("{manifest:#}\n"),
            )
            .unwrap();
            self
        }

        fn draft(&self, folder: &str, file: &str, text: &str) -> &Self {
            fs::write(self.root.join(names::draft_path(folder, file)), text).unwrap();
            self
        }

        fn remove(&self, path: &str) -> &Self {
            let path = self.root.join(path);
            if path.is_dir() {
                fs::remove_dir_all(path).unwrap();
            } else {
                fs::remove_file(path).unwrap();
            }
            self
        }

        fn rename(&self, from: &str, to: &str) -> &Self {
            fs::rename(self.root.join(from), self.root.join(to)).unwrap();
            self
        }

        fn file(&self, path: &str, text: &str) -> &Self {
            fs::write(self.root.join(path), text).unwrap();
            self
        }

        fn lose(&self, object: &str) {
            let id = elsewhere(&self.dir, &self.root, &["rev-parse", object]);
            let (fan, rest) = id.split_at(2);
            fs::remove_file(self.root.join(".git/objects").join(fan).join(rest)).unwrap();
        }

        fn copy(&self, from: &str, to: &str) -> &Self {
            let status = std::process::Command::new("cp")
                .arg("-R")
                .arg(self.root.join(from))
                .arg(self.root.join(to))
                .status()
                .unwrap();
            assert!(status.success());
            self
        }

        fn next(&mut self) -> String {
            let head = self.head.clone();
            let parents: Vec<&str> = head.as_deref().into_iter().collect();
            self.merge(&parents)
        }

        fn merge(&mut self, parents: &[&str]) -> String {
            self.minutes += 1;
            let date = format!("{} +0000", 1_577_836_800 + self.minutes * 60);
            elsewhere(&self.dir, &self.root, &["add", "--all"]);
            let tree = elsewhere(&self.dir, &self.root, &["write-tree"]);
            let mut args = vec!["commit-tree", tree.as_str(), "-m", "Back up"];
            for parent in parents {
                args.extend(["-p", parent]);
            }
            let dated = [
                ("GIT_AUTHOR_DATE", date.as_str()),
                ("GIT_COMMITTER_DATE", date.as_str()),
            ];
            let commit = elsewhere_with(&self.dir, &self.root, &dated, &args);
            elsewhere(&self.dir, &self.root, &["update-ref", "HEAD", &commit]);
            self.head = Some(commit.clone());
            commit
        }

        fn looked_up(
            &self,
            folder: &str,
            file: &str,
            look: impl FnOnce(&OpenDraft) -> Result<Found, Error>,
        ) -> Result<Found, Error> {
            let before = snapshot(&self.root);
            let open = draft_on_disk(&self.root, folder, file).unwrap();
            let found = look(&open);
            assert_eq!(
                snapshot(&self.root),
                before,
                "the lookup changed the library"
            );
            found
        }

        fn found(&self, folder: &str, file: &str) -> Found {
            self.looked_up(folder, file, |open| self.git.versions(&self.root, open))
                .unwrap()
        }

        fn listed(&self, folder: &str, file: &str) -> (Vec<String>, Vec<Limit>) {
            texts(&self.git, &self.root, self.found(folder, file))
        }

        fn listed_within(&self, folder: &str, file: &str, cap: usize) -> (Vec<String>, Vec<Limit>) {
            let found = self.looked_up(folder, file, |open| {
                self.git.versions_within(&self.root, open, cap)
            });
            texts(&self.git, &self.root, found.unwrap())
        }
    }

    fn texts(git: &Git, root: &Path, found: Found) -> (Vec<String>, Vec<Limit>) {
        let texts = found
            .versions
            .iter()
            .map(|version| String::from_utf8(git.blob(root, &version.blob).unwrap()).unwrap())
            .collect();
        (texts, found.limits.into_iter().collect())
    }

    fn listing(texts: &[&str], limits: &[Limit]) -> (Vec<String>, Vec<Limit>) {
        (
            texts.iter().map(|text| text.to_string()).collect(),
            limits.to_vec(),
        )
    }

    fn by_id(name: &str, id: &str, drafts: &[(&str, &str)]) -> Value {
        let drafts: Vec<Value> = drafts
            .iter()
            .map(
                |(file, id)| json!({"name": file.trim_end_matches(".tir"), "file": file, "id": id}),
            )
            .collect();
        json!({
            "format": "tir-project",
            "version": 2,
            "name": name,
            "activeDraft": drafts[0]["file"].clone(),
            "drafts": drafts,
            "id": id,
        })
    }

    fn by_path(name: &str, files: &[&str]) -> Value {
        let drafts: Vec<Value> = files
            .iter()
            .map(|file| json!({"name": file.trim_end_matches(".tir"), "file": file}))
            .collect();
        json!({
            "format": "tir-project",
            "version": 1,
            "name": name,
            "activeDraft": drafts[0]["file"].clone(),
            "drafts": drafts,
        })
    }

    const FIRST: &str = "First Draft.tir";

    fn salt_line(drafts: &[(&str, &str)]) -> Value {
        by_id("Salt Line", "salt", drafts)
    }

    fn four_recordings() -> History {
        let mut history = History::new();
        history.project("Salt Line", salt_line(&[(FIRST, "first")]));
        for text in ["one", "two", "three", "four"] {
            history.draft("Salt Line", FIRST, text);
            history.next();
        }
        history
    }

    #[test]
    fn follows_a_draft_through_draft_and_folder_renames_but_not_to_the_same_bytes_elsewhere() {
        let mut history = History::new();
        history
            .project("Salt Line", salt_line(&[(FIRST, "first")]))
            .draft("Salt Line", FIRST, "one");
        history.next();
        history
            .draft("Salt Line", FIRST, "two")
            .project(
                "Low Tide",
                by_id("Low Tide", "low", &[(FIRST, "low-first")]),
            )
            .draft("Low Tide", FIRST, "two");
        history.next();
        history
            .remove("Salt Line/drafts/First Draft.tir")
            .project("Salt Line", salt_line(&[("Polish.tir", "first")]))
            .draft("Salt Line", "Polish.tir", "two");
        history.next();
        history.draft("Salt Line", "Polish.tir", "three");
        history.next();
        history.rename("Salt Line", "Tide Line").project(
            "Tide Line",
            by_id("Tide Line", "salt", &[("Polish.tir", "first")]),
        );
        history.next();
        history.draft("Tide Line", "Polish.tir", "four");
        history.next();
        assert_eq!(
            history.listed("Tide Line", "Polish.tir"),
            listing(&["four", "three", "two", "one"], COMPLETE)
        );
        let paths: Vec<String> = history
            .found("Tide Line", "Polish.tir")
            .versions
            .into_iter()
            .map(|version| version.path)
            .collect();
        assert_eq!(
            paths,
            [
                "Tide Line/drafts/Polish.tir",
                "Salt Line/drafts/Polish.tir",
                "Salt Line/drafts/First Draft.tir",
                "Salt Line/drafts/First Draft.tir",
            ]
        );
        assert_eq!(
            history.listed("Low Tide", FIRST),
            listing(&["two"], COMPLETE)
        );
    }

    #[test]
    fn follows_a_legacy_draft_upgraded_while_its_folder_and_file_were_renamed() {
        let mut history = History::new();
        history.project("Salt Line", by_path("Salt Line", &[FIRST]));
        for text in ["v1-one", "v1-two"] {
            history.draft("Salt Line", FIRST, text);
            history.next();
        }
        let upgraded = by_id(
            "Tide Line",
            "legacy:Salt Line",
            &[("Polish.tir", "legacy:Salt Line/drafts/First Draft.tir")],
        );
        history
            .remove("Salt Line")
            .project("Tide Line", upgraded)
            .draft("Tide Line", "Polish.tir", "v1-two");
        history.next();
        for text in ["v2-three", "v2-four"] {
            history.draft("Tide Line", "Polish.tir", text);
            history.next();
        }
        assert_eq!(
            history.listed("Tide Line", "Polish.tir"),
            listing(&["v2-four", "v2-three", "v1-two", "v1-one"], COMPLETE)
        );
        history
            .remove("Tide Line")
            .project("Salt Line", by_path("Salt Line", &[FIRST]))
            .draft("Salt Line", FIRST, "later");
        history.next();
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(&["later"], COMPLETE)
        );
    }

    #[test]
    fn follows_a_legacy_draft_through_a_chosen_cover() {
        let mut history = History::new();
        history
            .project("Salt Line", by_path("Salt Line", &[FIRST]))
            .draft("Salt Line", FIRST, "one");
        history.next();
        let mut covered = by_id(
            "Salt Line",
            "legacy:Salt Line",
            &[(FIRST, "legacy:Salt Line/drafts/First Draft.tir")],
        );
        covered["version"] = json!(3);
        covered["cover"] = json!("forest");
        history.project("Salt Line", covered);
        history.next();
        history.draft("Salt Line", FIRST, "two");
        history.next();
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(&["two", "one"], COMPLETE)
        );
    }

    #[test]
    fn a_draft_at_a_reused_path_begins_where_its_identity_does() {
        let notes = ("Notes.tir", "notes");
        let mut deleted = History::new();
        deleted
            .project("Salt Line", salt_line(&[notes, (FIRST, "old")]))
            .draft("Salt Line", "Notes.tir", "notes")
            .draft("Salt Line", FIRST, "old-life");
        deleted.next();
        deleted
            .project("Salt Line", salt_line(&[notes]))
            .remove("Salt Line/drafts/First Draft.tir");
        deleted.next();
        deleted
            .project("Salt Line", salt_line(&[notes, (FIRST, "new")]))
            .draft("Salt Line", FIRST, "old-life");
        let again = deleted.next();
        deleted.draft("Salt Line", FIRST, "new-life");
        deleted.next();
        let found = deleted.found("Salt Line", FIRST);
        assert_eq!(found.versions.len(), 2);
        assert_eq!(found.versions[1].commit, again);
        assert_eq!(
            deleted.listed("Salt Line", FIRST),
            listing(&["new-life", "old-life"], COMPLETE)
        );

        let mut replaced = History::new();
        replaced
            .project("Salt Line", salt_line(&[notes, (FIRST, "old")]))
            .draft("Salt Line", "Notes.tir", "notes")
            .draft("Salt Line", FIRST, "old-life");
        replaced.next();
        replaced
            .project("Salt Line", salt_line(&[notes, (FIRST, "new")]))
            .draft("Salt Line", FIRST, "new-life");
        replaced.next();
        assert_eq!(
            replaced.listed("Salt Line", FIRST),
            listing(&["new-life"], COMPLETE)
        );
    }

    #[test]
    fn a_legacy_draft_begins_where_its_path_left_the_project_file() {
        let mut history = History::new();
        history
            .project("Salt Line", by_path("Salt Line", &["Notes.tir", FIRST]))
            .draft("Salt Line", "Notes.tir", "notes")
            .draft("Salt Line", FIRST, "old-life");
        history.next();
        history
            .project("Salt Line", by_path("Salt Line", &["Notes.tir"]))
            .remove("Salt Line/drafts/First Draft.tir");
        history.next();
        history
            .project("Salt Line", by_path("Salt Line", &["Notes.tir", FIRST]))
            .draft("Salt Line", FIRST, "new-life");
        history.next();
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(&["new-life"], COMPLETE)
        );
        history
            .remove("Salt Line/drafts/First Draft.tir")
            .draft("Salt Line", FIRST, "recreated");
        history.next();
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(&["recreated", "new-life"], COMPLETE)
        );
        let upgraded = by_id(
            "Tide Line",
            "legacy:Salt Line",
            &[
                ("Notes.tir", "legacy:Salt Line/drafts/Notes.tir"),
                (FIRST, "legacy:Salt Line/drafts/First Draft.tir"),
            ],
        );
        history
            .rename("Salt Line", "Tide Line")
            .project("Tide Line", upgraded);
        assert_eq!(
            history.listed("Tide Line", FIRST),
            listing(&["recreated", "new-life"], COMPLETE)
        );
    }

    #[test]
    fn a_combination_keeps_both_sides_versions_and_starts_its_conflict_copy() {
        let mut history = History::new();
        history
            .project("Salt Line", salt_line(&[(FIRST, "first")]))
            .draft("Salt Line", FIRST, "base");
        let base = history.next();
        history.draft("Salt Line", FIRST, "laptop-edit");
        let laptop = history.merge(&[&base]);
        history.draft("Salt Line", FIRST, "desk-edit");
        let desk = history.merge(&[&base]);
        let copy = "First Draft (from desk, Jan 1).tir";
        history
            .project(
                "Salt Line",
                salt_line(&[
                    (FIRST, "first"),
                    (
                        copy,
                        "combined-draft:Salt Line/drafts/First Draft (from desk, Jan 1).tir",
                    ),
                ]),
            )
            .draft("Salt Line", FIRST, "laptop-edit")
            .draft("Salt Line", copy, "desk-edit");
        let combined = history.merge(&[&desk, &laptop]);
        history.draft("Salt Line", FIRST, "after-merge");
        history.next();
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(
                &["after-merge", "desk-edit", "laptop-edit", "base"],
                COMPLETE
            )
        );
        let found = history.found("Salt Line", copy);
        assert_eq!(found.versions.len(), 1);
        assert_eq!(found.versions[0].commit, combined);
        assert_eq!(
            history.listed("Salt Line", copy),
            listing(&["desk-edit"], COMPLETE)
        );
    }

    #[test]
    fn a_legacy_draft_both_computers_edited_keeps_both_sides_versions() {
        let mut history = History::new();
        history
            .project("Salt Line", by_path("Salt Line", &[FIRST]))
            .draft("Salt Line", FIRST, "base");
        let base = history.next();
        history.draft("Salt Line", FIRST, "laptop-edit");
        let laptop = history.merge(&[&base]);
        history.draft("Salt Line", FIRST, "desk-edit");
        let desk = history.merge(&[&base]);
        let copy = "First Draft (from desk, Jan 1).tir";
        history
            .project("Salt Line", by_path("Salt Line", &[FIRST, copy]))
            .draft("Salt Line", FIRST, "laptop-edit")
            .draft("Salt Line", copy, "desk-edit");
        history.merge(&[&desk, &laptop]);
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(&["desk-edit", "laptop-edit", "base"], COMPLETE)
        );
    }

    #[test]
    fn follows_a_parent_recorded_after_one_of_its_children_by_the_clock() {
        let mut history = History::new();
        history.minutes = 1;
        history
            .project(
                "Salt Line",
                salt_line(&[(FIRST, "first"), ("Notes.tir", "notes")]),
            )
            .draft("Salt Line", FIRST, "grandparent")
            .draft("Salt Line", "Notes.tir", "notes");
        history.next();
        history.draft("Salt Line", FIRST, "parent");
        let parent = history.next();
        history.minutes = 0;
        history.draft("Salt Line", FIRST, "slow-clock");
        let slow = history.merge(&[&parent]);
        history.minutes = 3;
        history
            .project("Salt Line", salt_line(&[("Notes.tir", "notes")]))
            .remove("Salt Line/drafts/First Draft.tir");
        let removed = history.merge(&[&parent]);
        history
            .project(
                "Salt Line",
                salt_line(&[(FIRST, "first"), ("Notes.tir", "notes")]),
            )
            .draft("Salt Line", FIRST, "slow-clock");
        history.merge(&[&removed, &slow]);
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(&["parent", "grandparent", "slow-clock"], COMPLETE)
        );
    }

    #[test]
    fn a_draft_both_sides_renamed_keeps_its_identity_on_one_side_and_starts_the_other() {
        let mut history = History::new();
        history
            .project("Salt Line", salt_line(&[(FIRST, "first")]))
            .draft("Salt Line", FIRST, "base");
        let base = history.next();
        history
            .remove("Salt Line/drafts/First Draft.tir")
            .project("Salt Line", salt_line(&[("Laptop B.tir", "first")]))
            .draft("Salt Line", "Laptop B.tir", "laptop-b");
        let laptop = history.merge(&[&base]);
        history
            .remove("Salt Line/drafts/Laptop B.tir")
            .project("Salt Line", salt_line(&[("Desk A.tir", "first")]))
            .draft("Salt Line", "Desk A.tir", "desk-a");
        let desk = history.merge(&[&base]);
        history
            .project(
                "Salt Line",
                salt_line(&[
                    ("Desk A.tir", "combined-file:Desk A.tir"),
                    ("Laptop B.tir", "first"),
                ]),
            )
            .draft("Salt Line", "Laptop B.tir", "laptop-b");
        history.merge(&[&desk, &laptop]);
        history.draft("Salt Line", "Desk A.tir", "desk-a-later");
        history.next();
        assert_eq!(
            history.listed("Salt Line", "Laptop B.tir"),
            listing(&["desk-a", "laptop-b", "base"], COMPLETE)
        );
        assert_eq!(
            history.listed("Salt Line", "Desk A.tir"),
            listing(&["desk-a-later", "desk-a"], COMPLETE)
        );
    }

    fn both_made(laptop: Value, desk: Value, moved: Value) -> History {
        let mut history = History::new();
        history
            .project("Salt Line", salt_line(&[(FIRST, "first")]))
            .draft("Salt Line", FIRST, "elsewhere");
        let base = history.next();
        history
            .project("Tide Line", laptop.clone())
            .draft("Tide Line", FIRST, "laptop-one");
        let laptop_made = history.merge(&[&base]);
        history
            .project("Tide Line", desk)
            .draft("Tide Line", FIRST, "desk-one");
        let desk_made = history.merge(&[&base]);
        history
            .project("Tide Line 2", moved)
            .draft("Tide Line 2", FIRST, "desk-one")
            .project("Tide Line", laptop)
            .draft("Tide Line", FIRST, "laptop-one");
        history.merge(&[&desk_made, &laptop_made]);
        history
    }

    #[test]
    fn projects_both_computers_made_with_identities_keep_their_own_versions() {
        let history = both_made(
            by_id("Tide Line", "laptop-tide", &[(FIRST, "laptop-first")]),
            by_id("Tide Line", "desk-tide", &[(FIRST, "desk-first")]),
            by_id("Tide Line 2", "desk-tide", &[(FIRST, "desk-first")]),
        );
        assert_eq!(
            history.listed("Tide Line", FIRST),
            listing(&["laptop-one"], COMPLETE)
        );
        assert_eq!(
            history.listed("Tide Line 2", FIRST),
            listing(&["desk-one"], COMPLETE)
        );
    }

    #[test]
    fn legacy_projects_both_computers_made_start_at_their_combination() {
        let mut history = both_made(
            by_path("Tide Line", &[FIRST]),
            by_path("Tide Line", &[FIRST]),
            by_path("Tide Line 2", &[FIRST]),
        );
        history.draft("Tide Line", FIRST, "laptop-two");
        history.next();
        assert_eq!(
            history.listed("Tide Line", FIRST),
            listing(&["laptop-two", "laptop-one"], UNCERTAIN)
        );
        assert_eq!(
            history.listed("Tide Line 2", FIRST),
            listing(&["desk-one"], COMPLETE)
        );
    }

    #[test]
    fn a_copied_folder_starts_its_own_versions_where_it_was_recorded() {
        let mut history = History::new();
        history.project("Salt Line", salt_line(&[(FIRST, "first")]));
        for text in ["one", "two"] {
            history.draft("Salt Line", FIRST, text);
            history.next();
        }
        history.copy("Salt Line", "Salt Copy");
        history.next();
        history.draft("Salt Copy", FIRST, "copy-edit");
        history.next();
        assert_eq!(
            history.listed("Salt Copy", FIRST),
            listing(&["copy-edit", "two"], COMPLETE)
        );
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(&["two", "one"], COMPLETE)
        );
    }

    #[test]
    fn a_folder_renamed_and_copied_in_one_recording_is_uncertain_for_both() {
        let mut history = History::new();
        history
            .project("Salt Line", salt_line(&[(FIRST, "first")]))
            .draft("Salt Line", FIRST, "one");
        history.next();
        history
            .copy("Salt Line", "Salt Copy")
            .rename("Salt Line", "Tide Line")
            .project("Tide Line", by_id("Tide Line", "salt", &[(FIRST, "first")]));
        history.next();
        for folder in ["Tide Line", "Salt Copy"] {
            assert_eq!(
                history.listed(folder, FIRST),
                listing(&["one"], UNCERTAIN),
                "{folder}"
            );
        }
    }

    #[test]
    fn starts_from_the_last_recording_across_unrecorded_renames() {
        let mut history = four_recordings();
        let all = listing(&["four", "three", "two", "one"], COMPLETE);
        fs::write(history.root.join("dictionary.txt"), "Mara\n").unwrap();
        history.next();
        assert_eq!(history.listed("Salt Line", FIRST), all);
        history
            .rename(
                "Salt Line/drafts/First Draft.tir",
                "Salt Line/drafts/Polish.tir",
            )
            .project("Salt Line", salt_line(&[("Polish.tir", "first")]));
        assert_eq!(history.listed("Salt Line", "Polish.tir"), all);
        history.rename("Salt Line", "Tide Line").project(
            "Tide Line",
            by_id("Tide Line", "salt", &[("Polish.tir", "first")]),
        );
        assert_eq!(history.listed("Tide Line", "Polish.tir"), all);
        history.copy("Tide Line", "Tide Line.tmp");
        assert_eq!(history.listed("Tide Line", "Polish.tir"), all);
        history.remove("Tide Line.tmp");
        history
            .project(
                "Tide Line",
                by_id(
                    "Tide Line",
                    "salt",
                    &[("Polish.tir", "first"), ("New.tir", "new")],
                ),
            )
            .draft("Tide Line", "New.tir", "new");
        assert_eq!(
            history.listed("Tide Line", "New.tir"),
            listing(&[], COMPLETE)
        );
    }

    #[test]
    fn an_unrecorded_copy_has_an_uncertain_start_whether_or_not_the_original_moved() {
        let history = four_recordings();
        history.copy("Salt Line", "Salt Copy");
        assert_eq!(
            history.listed("Salt Copy", FIRST),
            listing(&[], UNCERTAIN_START)
        );
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(&["four", "three", "two", "one"], COMPLETE)
        );
        history
            .rename("Salt Line", "Tide Line")
            .project("Tide Line", by_id("Tide Line", "salt", &[(FIRST, "first")]));
        for folder in ["Salt Copy", "Tide Line"] {
            assert_eq!(
                history.listed(folder, FIRST),
                listing(&[], UNCERTAIN_START),
                "{folder}"
            );
        }
        history
            .project(
                "Low Tide",
                by_id("Low Tide", "low", &[(FIRST, "low-first")]),
            )
            .draft("Low Tide", FIRST, "new")
            .copy("Low Tide", "Low Copy");
        assert_eq!(
            history.listed("Low Copy", FIRST),
            listing(&[], UNCERTAIN_START)
        );
    }

    #[test]
    fn a_recorded_folder_still_on_disk_makes_an_unrecorded_move_uncertain() {
        let history = four_recordings();
        history
            .rename("Salt Line", "Tide Line")
            .project("Tide Line", by_id("Tide Line", "salt", &[(FIRST, "first")]))
            .project(
                "Salt Line",
                by_id("Salt Line", "another", &[(FIRST, "other")]),
            )
            .draft("Salt Line", FIRST, "another");
        assert_eq!(
            history.listed("Tide Line", FIRST),
            listing(&[], UNCERTAIN_START)
        );
        history.remove("Salt Line");
        assert_eq!(
            history.listed("Tide Line", FIRST),
            listing(&["four", "three", "two", "one"], COMPLETE)
        );
    }

    #[test]
    fn a_legacy_identity_follows_no_unrecorded_move() {
        let mut history = History::new();
        history
            .project("Tide Line", by_path("Tide Line", &[FIRST]))
            .draft("Tide Line", FIRST, "one");
        history.next();
        let upgraded = by_id(
            "Other",
            "legacy:Tide Line",
            &[(FIRST, "legacy:Tide Line/drafts/First Draft.tir")],
        );
        history
            .rename("Tide Line", "Other")
            .project("Other", upgraded);
        history.next();
        history
            .remove("Other")
            .project("Tide Line", by_path("Tide Line", &[FIRST]))
            .draft("Tide Line", FIRST, "put back");
        assert_eq!(
            history.listed("Tide Line", FIRST),
            listing(&[], UNCERTAIN_START)
        );
    }

    #[test]
    fn follows_only_the_first_two_parents_of_a_merge() {
        let mut history = History::new();
        history
            .project("Salt Line", salt_line(&[(FIRST, "first")]))
            .draft("Salt Line", FIRST, "base");
        let base = history.next();
        let sides: Vec<String> = ["x", "y", "z"]
            .into_iter()
            .map(|text| {
                history.draft("Salt Line", FIRST, text);
                history.merge(&[&base])
            })
            .collect();
        history.merge(&sides.iter().map(String::as_str).collect::<Vec<_>>());
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(&["z", "y", "x", "base"], UNCERTAIN)
        );
    }

    #[test]
    fn a_parent_its_children_place_differently_is_uncertain() {
        let mut history = History::new();
        history
            .project("Salt Line", salt_line(&[(FIRST, "first")]))
            .draft("Salt Line", FIRST, "one")
            .copy("Salt Line", "Salt Copy");
        let both = history.next();
        history.remove("Salt Copy");
        let desk = history.merge(&[&both]);
        history.copy("Salt Line", "Salt Copy").remove("Salt Line");
        let laptop = history.merge(&[&both]);
        history
            .rename("Salt Copy", "Tide Line")
            .project("Tide Line", by_id("Tide Line", "salt", &[(FIRST, "first")]));
        history.merge(&[&desk, &laptop]);
        let found = history.found("Tide Line", FIRST);
        let commits: Vec<&str> = found
            .versions
            .iter()
            .map(|version| version.commit.as_str())
            .collect();
        assert_eq!(commits, [laptop.as_str(), desk.as_str()]);
        assert_eq!(found.limits, BTreeSet::from([Limit::Uncertain]));
    }

    const OLDER_NOT_SEARCHED: &[Limit] = &[Limit::OlderNotSearched];

    const UNREADABLE: &[Limit] = &[Limit::Unreadable];

    #[test]
    fn a_cap_lists_the_newest_versions_and_says_older_history_was_not_searched() {
        let mut history = History::new();
        history
            .project(
                "Low Tide",
                by_id("Low Tide", "low", &[(FIRST, "low-first")]),
            )
            .draft("Low Tide", FIRST, "low");
        history.next();
        history.project("Salt Line", salt_line(&[(FIRST, "first")]));
        for text in ["one", "two"] {
            history.draft("Salt Line", FIRST, text);
            history.next();
        }
        history.file("dictionary.txt", "Mara\n");
        history.next();
        history.draft("Salt Line", FIRST, "three");
        history.next();
        let capped = |cap| history.listed_within("Salt Line", FIRST, cap);
        assert_eq!(capped(2), listing(&["three"], OLDER_NOT_SEARCHED));
        assert_eq!(capped(3), listing(&["three", "two"], OLDER_NOT_SEARCHED));
        assert_eq!(capped(4), listing(&["three", "two", "one"], COMPLETE));
    }

    fn edited_on_two_computers(base: Value, sides: Value) -> History {
        let mut history = History::new();
        history
            .project("Salt Line", base)
            .draft("Salt Line", FIRST, "base");
        let base = history.next();
        history
            .project("Salt Line", sides)
            .draft("Salt Line", FIRST, "laptop-edit");
        let laptop = history.merge(&[&base]);
        history.draft("Salt Line", FIRST, "desk-edit");
        let desk = history.merge(&[&base]);
        history.draft("Salt Line", FIRST, "laptop-edit");
        history.merge(&[&desk, &laptop]);
        history
    }

    fn listed_in_shallow_clone(history: &History, depth: &str) -> (Vec<String>, Vec<Limit>) {
        let url = format!("file://{}", history.root.display());
        elsewhere(
            &history.dir,
            &history.dir.0,
            &["clone", "-q", "--depth", depth, &url, "shallow"],
        );
        let clone = history.dir.0.join("shallow");
        let open = draft_on_disk(&clone, "Salt Line", FIRST).unwrap();
        let found = history.git.versions(&clone, &open).unwrap();
        texts(&history.git, &clone, found)
    }

    #[test]
    fn a_merge_whose_second_parent_is_beyond_the_cap_still_compares_its_bytes() {
        let explicit = || salt_line(&[(FIRST, "first")]);
        let history = edited_on_two_computers(explicit(), explicit());
        assert_eq!(
            history.listed_within("Salt Line", FIRST, 2),
            listing(&["desk-edit"], OLDER_NOT_SEARCHED)
        );
    }

    #[test]
    fn a_legacy_merge_whose_base_is_out_of_reach_follows_neither_side() {
        let legacy = || by_path("Salt Line", &[FIRST]);
        let both_sides = listing(&["desk-edit", "laptop-edit", "base"], COMPLETE);
        let history = edited_on_two_computers(legacy(), legacy());
        assert_eq!(
            history.listed_within("Salt Line", FIRST, 3),
            listing(&["laptop-edit"], OLDER_NOT_SEARCHED)
        );
        assert_eq!(history.listed_within("Salt Line", FIRST, 4), both_sides);
        assert_eq!(
            listed_in_shallow_clone(&history, "2"),
            listing(&["laptop-edit"], &[Limit::ShallowBoundary])
        );
        let renamed = by_path("Salt Line Revised", &[FIRST]);
        let history = edited_on_two_computers(legacy(), renamed);
        assert_eq!(history.listed("Salt Line", FIRST), both_sides);
        history.lose("HEAD~2:Salt Line/project.json");
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(&["laptop-edit"], UNREADABLE)
        );
    }

    #[test]
    fn an_unreadable_project_file_elsewhere_stops_a_folder_move_recorded_or_not() {
        let low_tide = |name| by_id(name, "low", &[(FIRST, "low-first")]);
        let mut recorded = four_recordings();
        recorded
            .project("Low Tide", low_tide("Low Tide"))
            .draft("Low Tide", FIRST, "low");
        recorded.next();
        recorded
            .rename("Salt Line", "Tide Line")
            .project("Tide Line", by_id("Tide Line", "salt", &[(FIRST, "first")]))
            .project("Low Tide", low_tide("Low Water"));
        recorded.next();
        recorded.lose("HEAD~1:Low Tide/project.json");
        assert_eq!(
            recorded.listed("Tide Line", FIRST),
            listing(&["four"], UNREADABLE)
        );

        let mut unrecorded = four_recordings();
        unrecorded
            .project("Low Tide", low_tide("Low Tide"))
            .file("Low Tide/project.json", "{\n")
            .draft("Low Tide", FIRST, "low");
        unrecorded.next();
        unrecorded
            .rename("Salt Line", "Tide Line")
            .project("Tide Line", by_id("Tide Line", "salt", &[(FIRST, "first")]));
        assert_eq!(
            unrecorded.listed("Tide Line", FIRST),
            listing(&[], UNREADABLE)
        );
    }

    #[test]
    fn checks_legacy_merges_without_asking_git_about_each_one() {
        let calls = |merges: usize| {
            let mut history = History::new();
            history
                .project("Salt Line", by_path("Salt Line", &[FIRST]))
                .draft("Salt Line", FIRST, "base");
            let mut tip = history.next();
            for merge in 0..merges {
                history.draft("Salt Line", FIRST, &format!("laptop-{merge}"));
                let laptop = history.merge(&[&tip]);
                history.draft("Salt Line", FIRST, &format!("desk-{merge}"));
                let desk = history.merge(&[&tip]);
                history.draft("Salt Line", FIRST, &format!("laptop-{merge}"));
                tip = history.merge(&[&desk, &laptop]);
            }
            let log = history.dir.0.join("calls");
            let counting = wrapped(&history.dir, &format!("echo \"$*\" >> '{}'", log.display()));
            let found = history
                .looked_up("Salt Line", FIRST, |open| {
                    counting.versions(&history.root, open)
                })
                .unwrap();
            assert_eq!(found.versions.len(), 1 + 2 * merges);
            assert_eq!(found.limits, BTreeSet::new());
            fs::read_to_string(&log).unwrap().lines().count()
        };
        assert_eq!(calls(4), calls(1));
    }

    #[test]
    fn lists_no_version_whose_draft_bytes_are_missing() {
        let history = four_recordings();
        history.lose("HEAD~3:Salt Line/drafts/First Draft.tir");
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(&["four", "three", "two"], &[Limit::MissingDraftBytes])
        );
    }

    #[test]
    fn a_missing_project_file_ends_the_list_where_it_was_replaced() {
        let mut history = History::new();
        history.project("Salt Line", salt_line(&[(FIRST, "first")]));
        for text in ["one", "two"] {
            history.draft("Salt Line", FIRST, text);
            history.next();
        }
        history
            .remove("Salt Line/drafts/First Draft.tir")
            .project("Salt Line", salt_line(&[("Polish.tir", "first")]))
            .draft("Salt Line", "Polish.tir", "two");
        let renamed = history.next();
        history.draft("Salt Line", "Polish.tir", "three");
        history.next();
        history.lose("HEAD~2:Salt Line/project.json");
        assert_eq!(
            history.listed("Salt Line", "Polish.tir"),
            listing(&["three", "two"], UNREADABLE)
        );
        assert_eq!(
            history.found("Salt Line", "Polish.tir").versions[1].commit,
            renamed
        );
    }

    #[test]
    fn a_damaged_or_newer_project_file_ends_the_list_after_it() {
        let mut newer = salt_line(&[(FIRST, "first")]);
        newer["version"] = json!(PROJECT_VERSION + 1);
        for unreadable in ["{\n".to_owned(), format!("{newer:#}\n")] {
            let mut history = History::new();
            history
                .project("Salt Line", salt_line(&[(FIRST, "first")]))
                .draft("Salt Line", FIRST, "one");
            history.next();
            history
                .file("Salt Line/project.json", &unreadable)
                .draft("Salt Line", FIRST, "two");
            history.next();
            history
                .project("Salt Line", salt_line(&[(FIRST, "first")]))
                .draft("Salt Line", FIRST, "three");
            history.next();
            assert_eq!(
                history.listed("Salt Line", FIRST),
                listing(&["three"], UNREADABLE),
                "{unreadable}"
            );
            history.file("Salt Line/project.json", &unreadable);
            history.next();
            history.project("Salt Line", salt_line(&[(FIRST, "first")]));
            assert_eq!(
                history.listed("Salt Line", FIRST),
                listing(&[], UNREADABLE),
                "{unreadable}"
            );
        }
    }

    #[test]
    fn a_missing_tree_means_history_could_not_be_read() {
        let history = four_recordings();
        history.lose("HEAD~2^{tree}");
        let looked = history.looked_up("Salt Line", FIRST, |open| {
            history.git.versions(&history.root, open)
        });
        assert!(matches!(looked, Err(Error::Failed { .. })), "{looked:?}");
    }

    #[test]
    fn a_shallow_clone_lists_nothing_from_its_boundary_and_says_so() {
        assert_eq!(
            listed_in_shallow_clone(&four_recordings(), "2"),
            listing(&["four"], &[Limit::ShallowBoundary])
        );
    }

    #[test]
    fn a_grafts_file_changes_nothing() {
        let history = four_recordings();
        let parent = elsewhere(&history.dir, &history.root, &["rev-parse", "HEAD~1"]);
        fs::create_dir_all(history.root.join(".git/info")).unwrap();
        fs::write(history.root.join(".git/info/grafts"), format!("{parent}\n")).unwrap();
        assert_eq!(
            elsewhere(
                &history.dir,
                &history.root,
                &["rev-list", "--count", "HEAD"]
            ),
            "2"
        );
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(&["four", "three", "two", "one"], COMPLETE)
        );
    }

    #[test]
    fn a_failed_walk_or_a_refused_configuration_reads_nothing() {
        let history = four_recordings();
        let failing = wrapped(
            &history.dir,
            "for arg; do\n\
             \tif [ \"$arg\" = log ]; then git \"$@\"; echo 'fatal: unable to read tree' >&2; exit 128; fi\n\
             done",
        );
        assert_eq!(
            history.looked_up("Salt Line", FIRST, |open| failing
                .versions(&history.root, open)),
            Err(Error::Failed {
                code: Some(128),
                message: "unable to read tree".into()
            })
        );
        elsewhere(
            &history.dir,
            &history.root,
            &["config", "core.pager", "cat"],
        );
        let refused = history.looked_up("Salt Line", FIRST, |open| {
            history.git.versions(&history.root, open)
        });
        assert!(matches!(refused, Err(Error::Refused(_))), "{refused:?}");
    }

    #[test]
    fn stops_at_one_deadline_for_the_whole_lookup() {
        let history = four_recordings();
        let release = history.dir.0.join("release");
        let held = format!(
            "for arg; do\n\
             \tif [ \"$arg\" = log ]; then while [ ! -e '{}' ]; do sleep 0.02; done; fi\n\
             done",
            release.display()
        );
        for script in [held.as_str(), "sleep 0.1"] {
            let git = wrapped(&history.dir, script);
            let started = Instant::now();
            let looked = history.looked_up("Salt Line", FIRST, |open| {
                git.until(Instant::now() + Duration::from_millis(500))
                    .versions_within(&history.root, open, CAP)
            });
            assert_eq!(looked, Err(Error::TimedOut));
            assert!(started.elapsed() < Duration::from_secs(5));
        }
        assert_eq!(
            history.listed("Salt Line", FIRST),
            listing(&["four", "three", "two", "one"], COMPLETE)
        );
    }
}
