use super::runner::{QUICK, none_on_exit_one, output};
use super::{Error, Git, git_dir, io_failure, not_a_library_file, object_id, paths, tracking};
use crate::library::{self, names};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

const DRAFT_PATHS: &str = ":(glob)*/drafts/*.tir";

const PLAIN_FILE: &[u8] = b"100644";

const EXECUTABLE_FILE: &[u8] = b"100755";

#[derive(Default)]
pub(crate) struct DraftDates {
    head: String,
    commits: HashMap<String, Option<f64>>,
    whole_history: bool,
}

pub(crate) struct DatedDraft<'a> {
    pub(crate) folder: &'a str,
    pub(crate) file: &'a str,
    pub(crate) edited: &'a mut f64,
}

impl DraftDates {
    pub(crate) fn prefer_committed<'a>(
        &mut self,
        git: &Git,
        root: &Path,
        drafts: impl Iterator<Item = DatedDraft<'a>>,
    ) {
        let mut drafts = drafts.peekable();
        if drafts.peek().is_none() || !matches!(git_dir(root), Ok(true)) {
            return;
        }
        let Some(head) = git.date_query(root, &["rev-parse", "--verify", "HEAD"]) else {
            return;
        };
        let Ok(head) = std::str::from_utf8(head.trim_ascii_end()) else {
            return;
        };
        if self.head != head {
            self.walk(git, root, head);
        }
        if self.commits.is_empty() {
            return;
        }
        let Some(changed) = git.date_query(
            root,
            &[
                "diff-index",
                "--name-only",
                "--no-renames",
                "--no-ext-diff",
                "--no-textconv",
                "--ignore-submodules=all",
                "-z",
                head,
                "--",
                DRAFT_PATHS,
            ],
        ) else {
            return;
        };
        let changed: HashSet<_> = paths(&changed).collect();
        for DatedDraft {
            folder,
            file,
            edited,
        } in drafts
        {
            let path = names::draft_path(folder, file);
            if let Some(Some(time)) = self.commits.get(&path)
                && !changed.contains(path.as_bytes())
            {
                *edited = edited.min(*time);
            }
        }
    }

    fn walk(&mut self, git: &Git, root: &Path, head: &str) {
        let since = format!("{}..{head}", self.head);
        let grows = self.whole_history
            && git
                .date_query(root, &["merge-base", "--is-ancestor", &self.head, head])
                .is_some();
        let walked = git
            .date_query(
                root,
                &[
                    "log",
                    "--root",
                    "--no-renames",
                    "--no-ext-diff",
                    "--no-textconv",
                    "--no-notes",
                    "--no-show-signature",
                    "--no-color",
                    "--format=tformat:%x00%at",
                    "--name-status",
                    "-z",
                    if grows { &since } else { head },
                    "--",
                    DRAFT_PATHS,
                ],
            )
            .as_deref()
            .and_then(draft_commit_dates);
        self.whole_history = match walked {
            Some(walked) if grows => {
                self.commits.extend(walked);
                true
            }
            Some(walked) => {
                self.commits = walked;
                true
            }
            None => {
                self.commits.clear();
                false
            }
        };
        self.head = head.to_owned();
    }
}

#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Coverage {
    None,
    All,
    Older,
    Unknown,
}

#[derive(serde::Serialize, Debug, PartialEq, Clone)]
pub struct Change {
    pub path: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

#[derive(Debug, PartialEq)]
pub struct MissingDraft {
    pub project: String,
    pub draft: String,
    pub path: String,
}

#[derive(Debug, PartialEq)]
pub struct Standing {
    pub waiting: u32,
    pub behind: u32,
    pub backed_up: Option<f64>,
}

struct TreeRecord<'a> {
    mode: &'a [u8],
    kind: &'a [u8],
    id: &'a [u8],
    path: &'a [u8],
}

impl<'a> TreeRecord<'a> {
    fn parse(record: &'a [u8]) -> Option<Self> {
        let tab = record.iter().position(|&byte| byte == b'\t')?;
        let mut fields = record[..tab].split(|&byte| byte == b' ');
        match (fields.next(), fields.next(), fields.next(), fields.next()) {
            (Some(mode), Some(kind), Some(id), None) => Some(TreeRecord {
                mode,
                kind,
                id,
                path: &record[tab + 1..],
            }),
            _ => None,
        }
    }

    fn plain_blob(&self) -> Option<String> {
        (self.mode == PLAIN_FILE && self.kind == b"blob")
            .then(|| String::from_utf8_lossy(self.id).into_owned())
    }
}

struct RawChange<'a> {
    old_mode: &'a [u8],
    new_mode: &'a [u8],
    old_id: &'a [u8],
    new_id: &'a [u8],
}

impl<'a> RawChange<'a> {
    fn parse(header: &'a [u8]) -> Option<Self> {
        let header = header.trim_ascii_start();
        let mut fields = header
            .strip_prefix(b":")
            .unwrap_or(header)
            .split(|&byte| byte == b' ');
        match (
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
        ) {
            (Some(old_mode), Some(new_mode), Some(old_id), Some(new_id), Some(_status), None) => {
                Some(RawChange {
                    old_mode,
                    new_mode,
                    old_id,
                    new_id,
                })
            }
            _ => None,
        }
    }
}

enum DraftChanges {
    All,
    Deleted,
}

impl Git {
    pub fn holds(&self, root: &Path, id: &str) -> Result<bool, Error> {
        if !object_id(id)
            || !git_dir(root)?
            || self.head(root)?.is_none()
            || self.verified(root, &format!("{id}^{{commit}}"))?.is_none()
        {
            return Ok(false);
        }
        self.is_ancestor(root, id, "HEAD")
    }

    pub(super) fn commit_id(&self, root: &Path, name: &str) -> Result<Option<String>, Error> {
        let commit = self.verified(root, &format!("{name}^{{commit}}"))?;
        if commit.is_none() && self.verified(root, name)?.is_some() {
            return Err(Error::Damaged(format!("bad object {name}")));
        }
        Ok(commit)
    }

    fn verified(&self, root: &Path, name: &str) -> Result<Option<String>, Error> {
        none_on_exit_one(self.text(root, &["rev-parse", "-q", "--verify", name]))
    }

    pub fn project_coverage(
        &self,
        root: &Path,
        branch: &str,
        folder: &str,
    ) -> Result<Coverage, Error> {
        let Some(tip) = self.heard(root, branch)? else {
            return Ok(Coverage::None);
        };
        let folder = literal_folder(folder);
        let held = self.text(root, &["ls-tree", "--name-only", &tip, "--", &folder])?;
        if held.is_empty() {
            return Ok(Coverage::None);
        }
        let same =
            none_on_exit_one(self.run(root, &["diff", "--quiet", &tip, "--", &folder]))?.is_some();
        let new = self.text(
            root,
            &["ls-files", "--others", "--exclude-standard", "--", &folder],
        )?;
        let ignored = self.run(
            root,
            &[
                "ls-files",
                "--others",
                "--ignored",
                "--exclude-standard",
                "-z",
                "--",
                &folder,
            ],
        )?;
        let stray = paths(&ignored).any(|file| !is_write_leftover(file));
        Ok(if same && new.is_empty() && !stray {
            Coverage::All
        } else {
            Coverage::Older
        })
    }

    pub fn draft_coverage(&self, root: &Path, branch: &str, path: &str) -> Result<Coverage, Error> {
        let Some(tip) = self.heard(root, branch)? else {
            return Ok(Coverage::None);
        };
        refuse_unless_stored_draft(root, path)?;
        let id = self.text(root, &["hash-object", "--no-filters", "--", path])?;
        let history = self.draft_folder_history(root, &tip, path)?;
        let mut records = paths(&history);
        let mut coverage = Coverage::None;
        while let Some(header) = records.next() {
            let name = records.next().ok_or_else(incomplete_draft_history)?;
            let Ok(name) = std::str::from_utf8(name) else {
                continue;
            };
            if !names::is_draft_path(name) {
                continue;
            }
            let change = RawChange::parse(header).ok_or_else(incomplete_draft_history)?;
            for (mode, object) in [
                (change.old_mode, change.old_id),
                (change.new_mode, change.new_id),
            ] {
                if !is_file_mode(mode) {
                    continue;
                }
                if object == id.as_bytes() {
                    self.run(root, &["cat-file", "-e", &format!("{id}^{{blob}}")])?;
                    return Ok(Coverage::All);
                }
                if name == path {
                    coverage = Coverage::Older;
                }
            }
        }
        Ok(coverage)
    }

    fn draft_folder_history(&self, root: &Path, tip: &str, path: &str) -> Result<Vec<u8>, Error> {
        let (folder, _) = path
            .rsplit_once('/')
            .expect("a library draft has a directory");
        let folder = literal_folder(folder);
        let mut command = self.command_in(root)?;
        command.args([
            "log",
            "--format=",
            "--raw",
            "--full-history",
            "--diff-merges=separate",
            "--root",
            "--no-renames",
            "--no-abbrev",
            "-z",
            tip,
            "--",
            &folder,
        ]);
        output(command, QUICK)
    }

    pub fn incoming(&self, root: &Path, branch: &str) -> Result<Vec<String>, Error> {
        let tracking = tracking(branch);
        if self.commit_id(root, &tracking)?.is_none() {
            return Ok(Vec::new());
        }
        match self.head(root)? {
            Some(_) => self.drafts_changed_since_parting(root, &tracking, DraftChanges::All),
            None => self
                .run(root, &["ls-tree", "-r", "--name-only", "-z", &tracking])
                .map(|listed| drafts_among(&listed)),
        }
    }

    pub fn gone(&self, root: &Path, branch: &str) -> Result<Vec<String>, Error> {
        let tracking = tracking(branch);
        if self.commit_id(root, &tracking)?.is_none() || self.head(root)?.is_none() {
            return Ok(Vec::new());
        }
        self.drafts_changed_since_parting(root, &tracking, DraftChanges::Deleted)
    }

    fn drafts_changed_since_parting(
        &self,
        root: &Path,
        tracking: &str,
        which: DraftChanges,
    ) -> Result<Vec<String>, Error> {
        let parting = format!("HEAD...{tracking}");
        let mut args = vec!["diff", "--name-only", "--no-renames", "--no-ext-diff"];
        if let DraftChanges::Deleted = which {
            args.push("--diff-filter=D");
        }
        args.extend(["-z", &parting, "--"]);
        match self.run(root, &args) {
            Ok(listed) => Ok(drafts_among(&listed)),
            Err(_) if self.merge_base(root, "HEAD", tracking)?.is_none() => Ok(Vec::new()),
            Err(error) => Err(error),
        }
    }

    pub fn heard(&self, root: &Path, branch: &str) -> Result<Option<String>, Error> {
        self.commit_id(root, &tracking(branch))
    }

    pub fn head(&self, root: &Path) -> Result<Option<String>, Error> {
        self.commit_id(root, "HEAD")
    }

    pub fn merge_base(&self, root: &Path, a: &str, b: &str) -> Result<Option<String>, Error> {
        none_on_exit_one(self.text(root, &["merge-base", "--", a, b]))
    }

    fn count(&self, root: &Path, range: &str) -> Result<u32, Error> {
        let count = self.text(root, &["rev-list", "--count", range])?;
        count
            .parse()
            .map_err(|_| Error::Io(format!("git counted “{count}”")))
    }

    pub fn standing(&self, root: &Path, branch: &str) -> Result<Standing, Error> {
        let tracking = tracking(branch);
        let head = self.head(root)?;
        let heard = self.commit_id(root, &tracking)?;
        let (waiting, behind) = match (&head, &heard) {
            (None, None) => (0, 0),
            (None, Some(_)) => (0, self.count(root, &tracking)?),
            (Some(_), None) => (self.count(root, "HEAD")?, 0),
            (Some(_), Some(_)) => (
                self.count(root, &format!("{tracking}..HEAD"))?,
                self.count(root, &format!("HEAD..{tracking}"))?,
            ),
        };
        let backed_up = match heard {
            Some(_) => match self.moved(root, &tracking)? {
                Some(moved) => Some(moved),
                None => {
                    let seconds = self.text(root, &["log", "-1", "--format=%ct", &tracking])?;
                    seconds.parse::<f64>().ok().map(|seconds| seconds * 1000.0)
                }
            },
            None => None,
        };
        Ok(Standing {
            waiting,
            behind,
            backed_up,
        })
    }

    fn moved(&self, root: &Path, tracking: &str) -> Result<Option<f64>, Error> {
        let entry = self.text(
            root,
            &["log", "-g", "-1", "--date=unix", "--format=%gd", tracking],
        )?;
        Ok(entry
            .rsplit_once("@{")
            .and_then(|(_, seconds)| seconds.strip_suffix('}')?.parse::<f64>().ok())
            .map(|seconds| seconds * 1000.0))
    }

    pub fn changes_since(
        &self,
        root: &Path,
        base: Option<&str>,
        to: &str,
    ) -> Result<Vec<Change>, Error> {
        match base {
            Some(base) => self.diff_changes(root, base, to),
            None => self.tree_changes(root, to),
        }
    }

    pub fn diff_changes(&self, root: &Path, from: &str, to: &str) -> Result<Vec<Change>, Error> {
        let listed = self.run(
            root,
            &[
                "diff-tree",
                "-r",
                "-z",
                "--raw",
                "--no-renames",
                "--no-abbrev",
                from,
                to,
                "--",
            ],
        )?;
        let mut records = paths(&listed);
        let mut changes = Vec::new();
        while let Some(header) = records.next() {
            let path = changed_path(records.next().ok_or_else(incomplete_changes)?)?;
            let change = RawChange::parse(header).ok_or_else(incomplete_changes)?;
            changes.push(Change {
                path: path.to_owned(),
                before: held_blob(change.old_mode, change.old_id),
                after: incoming_file_blob(path, change.new_mode, change.new_id)?,
            });
        }
        Ok(changes)
    }

    pub fn tree_changes(&self, root: &Path, to: &str) -> Result<Vec<Change>, Error> {
        let listed = self.run(root, &["ls-tree", "-r", "-z", "--full-tree", to])?;
        paths(&listed)
            .map(|record| {
                let record = TreeRecord::parse(record).ok_or_else(incomplete_changes)?;
                let path = changed_path(record.path)?;
                Ok(Change {
                    path: path.to_owned(),
                    before: None,
                    after: incoming_file_blob(path, record.mode, record.id)?,
                })
            })
            .collect()
    }

    pub fn entry(&self, root: &Path, commit: &str, path: &str) -> Result<Option<String>, Error> {
        let literal = literal_path(path);
        let listed = self.run(root, &["ls-tree", "-z", commit, "--", &literal])?;
        Ok(paths(&listed)
            .filter_map(TreeRecord::parse)
            .find(|record| record.path == path.as_bytes())
            .and_then(|record| record.plain_blob()))
    }

    pub fn top_names(&self, root: &Path, commit: &str) -> Result<Vec<String>, Error> {
        let listed = self.run(root, &["ls-tree", "-z", "--name-only", commit])?;
        Ok(entry_names(&listed))
    }

    pub fn names_in(&self, root: &Path, commit: &str, folder: &str) -> Result<Vec<String>, Error> {
        let folder = literal_folder(folder);
        let listed = self.run(
            root,
            &["ls-tree", "-z", "--name-only", commit, "--", &folder],
        )?;
        Ok(entry_names(&listed))
    }

    pub fn is_ancestor(&self, root: &Path, a: &str, b: &str) -> Result<bool, Error> {
        none_on_exit_one(self.run(root, &["merge-base", "--is-ancestor", a, b]))
            .map(|ancestor| ancestor.is_some())
    }

    pub fn blob(&self, root: &Path, id: &str) -> Result<Vec<u8>, Error> {
        if !object_id(id) {
            return Err(Error::Io(format!("“{id}” is not a blob")));
        }
        self.run(root, &["cat-file", "blob", id])
    }

    pub fn missing_drafts(&self, root: &Path, branch: &str) -> Result<Vec<MissingDraft>, Error> {
        let Some(tip) = self.heard(root, branch)? else {
            return Ok(Vec::new());
        };
        let tree = self.run(root, &["ls-tree", "-r", "-z", "--full-tree", &tip])?;
        let mut files = HashSet::new();
        let mut manifests = Vec::new();
        for record in paths(&tree) {
            let record = TreeRecord::parse(record).ok_or_else(incomplete_file_list)?;
            let (Ok(path), Ok(object)) = (
                std::str::from_utf8(record.path),
                std::str::from_utf8(record.id),
            ) else {
                continue;
            };
            if !is_file_mode(record.mode) {
                continue;
            }
            match names::manifest_folder(path) {
                Some(folder) if names::is_backup_path(path) => manifests.push((folder, object)),
                _ => {
                    files.insert(path);
                }
            }
        }
        let mut missing = Vec::new();
        for (folder, object) in manifests {
            if let Some(manifest) = ManifestOfAnyVersion::read(&self.blob(root, object)?) {
                missing.extend(manifest.drafts_missing_from(folder, &files));
            }
        }
        Ok(missing)
    }
}

#[derive(serde::Deserialize)]
struct ManifestOfAnyVersion {
    format: String,
    #[serde(default)]
    name: String,
    drafts: Vec<ManifestDraft>,
}

#[derive(serde::Deserialize)]
struct ManifestDraft {
    #[serde(default)]
    name: String,
    file: String,
}

impl ManifestOfAnyVersion {
    fn read(text: &[u8]) -> Option<Self> {
        serde_json::from_slice::<Self>(text)
            .ok()
            .filter(|manifest| manifest.format == library::PROJECT_FORMAT_NAME)
    }

    fn drafts_missing_from(
        self,
        folder: &str,
        files: &HashSet<&str>,
    ) -> impl Iterator<Item = MissingDraft> {
        let project = if self.name.is_empty() {
            folder.to_owned()
        } else {
            self.name
        };
        self.drafts.into_iter().filter_map(move |draft| {
            let path = names::draft_path(folder, &draft.file);
            (names::is_draft_path(&path) && !files.contains(path.as_str())).then(|| MissingDraft {
                project: project.clone(),
                draft: if draft.name.is_empty() {
                    draft.file
                } else {
                    draft.name
                },
                path,
            })
        })
    }
}

fn draft_commit_dates(log: &[u8]) -> Option<HashMap<String, Option<f64>>> {
    let mut fields = log.split(|&byte| byte == 0).peekable();
    let mut commits = HashMap::new();
    let mut time = None;
    while let Some(field) = fields.next() {
        if field.is_empty() {
            if fields.peek().is_none() {
                break;
            }
            let seconds: u64 = std::str::from_utf8(fields.next()?).ok()?.parse().ok()?;
            time = Some(seconds as f64 * 1_000.0);
        } else {
            let status = field.strip_prefix(b"\n").unwrap_or(field);
            let path = fields.next()?;
            if let Ok(path) = std::str::from_utf8(path)
                && !commits.contains_key(path)
            {
                commits.insert(path.to_owned(), if status == b"D" { None } else { time });
            }
        }
    }
    Some(commits)
}

fn drafts_among(listed: &[u8]) -> Vec<String> {
    let mut drafts: Vec<String> = paths(listed)
        .filter_map(|path| std::str::from_utf8(path).ok())
        .filter(|path| names::is_draft_path(path))
        .map(str::to_owned)
        .collect();
    drafts.sort();
    drafts
}

fn incomplete_changes() -> Error {
    Error::Io("Git returned an incomplete list of changes.".into())
}

fn incomplete_file_list() -> Error {
    Error::Io("Git returned an incomplete file list.".into())
}

fn changed_path(path: &[u8]) -> Result<&str, Error> {
    std::str::from_utf8(path).map_err(|_| not_a_library_file(&String::from_utf8_lossy(path)))
}

fn held_blob(mode: &[u8], id: &[u8]) -> Option<String> {
    if mode.iter().all(|&byte| byte == b'0') {
        None
    } else {
        Some(String::from_utf8_lossy(id).into_owned())
    }
}

fn incoming_file_blob(path: &str, mode: &[u8], id: &[u8]) -> Result<Option<String>, Error> {
    match held_blob(mode, id) {
        Some(_) if mode != PLAIN_FILE => Err(Error::Refused(format!(
            "“{path}” on GitHub is not a plain file, so Tir brought nothing in."
        ))),
        blob => Ok(blob),
    }
}

fn is_write_leftover(path: &[u8]) -> bool {
    path.split(|&byte| byte == b'/')
        .any(|part| part.ends_with(b".tmp"))
}

fn is_file_mode(mode: &[u8]) -> bool {
    mode == PLAIN_FILE || mode == EXECUTABLE_FILE
}

fn literal_path(path: &str) -> String {
    format!(":(literal){path}")
}

fn literal_folder(folder: &str) -> String {
    format!(":(literal){folder}/")
}

fn entry_names(listed: &[u8]) -> Vec<String> {
    paths(listed)
        .filter_map(|path| std::str::from_utf8(path).ok())
        .map(|path| {
            path.rsplit_once('/')
                .map_or(path, |(_, name)| name)
                .to_owned()
        })
        .collect()
}

fn refuse_unless_stored_draft(root: &Path, path: &str) -> Result<(), Error> {
    if !names::is_draft_path(path) {
        return Err(not_a_library_file(path));
    }
    let file = Path::new(path);
    for folder in file.ancestors().skip(1).take(2) {
        if !fs::symlink_metadata(root.join(folder))
            .map_err(io_failure)?
            .is_dir()
        {
            return Err(not_a_library_file(path));
        }
    }
    if !fs::symlink_metadata(root.join(file))
        .map_err(io_failure)?
        .is_file()
    {
        return Err(not_a_library_file(path));
    }
    Ok(())
}

fn incomplete_draft_history() -> Error {
    Error::Io("Git returned incomplete draft history.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::fixtures::{connected, edit, library, within_a_minute_of_now};
    use crate::git::transfer::{NETWORK, Pushed};
    use crate::git::{BRANCH, REMOTE};
    use crate::test_support::{
        TempDir, draft_fixture, elsewhere, elsewhere_with, github, library_in, sandboxed, wrapped,
    };
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;
    use std::path::PathBuf;

    #[test]
    fn tells_how_much_of_a_project_or_draft_github_holds() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        let draft = "Salt Line/drafts/First Draft.tir";
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::None
        );
        git.push(&root, BRANCH, NETWORK).unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::All
        );
        assert_eq!(
            git.draft_coverage(&root, BRANCH, draft).unwrap(),
            Coverage::All
        );
        edit(&root, "{\"later\":1}\n");
        assert_eq!(
            git.draft_coverage(&root, BRANCH, draft).unwrap(),
            Coverage::Older
        );
        git.commit(&root).unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::Older
        );
        git.push(&root, BRANCH, NETWORK).unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::All
        );
        fs::write(root.join("Salt Line/drafts/Rewrite.tir"), "{\"new\":1}\n").unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::Older
        );
        assert_eq!(
            git.draft_coverage(&root, BRANCH, "Salt Line/drafts/Rewrite.tir")
                .unwrap(),
            Coverage::None
        );
    }

    #[test]
    fn counts_a_projects_unrecorded_files_but_not_a_writes_leftovers() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        git.push(&root, BRANCH, NETWORK).unwrap();
        fs::write(root.join("Salt Line/research.pdf"), "%PDF").unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::Older
        );
        fs::remove_file(root.join("Salt Line/research.pdf")).unwrap();
        fs::write(root.join("Salt Line/drafts/First Draft.123-1.tmp"), "{").unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::All
        );
    }

    #[test]
    fn matches_a_project_name_with_pattern_characters_only_as_itself() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        git.push(&root, BRANCH, NETWORK).unwrap();
        fs::create_dir_all(root.join("[Salt] Line/drafts")).unwrap();
        fs::write(root.join("[Salt] Line/project.json"), "{}\n").unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "[Salt] Line").unwrap(),
            Coverage::None
        );
        assert_eq!(
            git.project_coverage(&root, BRANCH, "S*").unwrap(),
            Coverage::None
        );
    }

    #[test]
    fn finds_renamed_draft_bytes_only_in_known_remote_history() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        let original = "Salt Line/drafts/First Draft.tir";
        let renamed = "Salt Line/drafts/[Final] Rêwrite.tir";
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));

        fs::rename(root.join(original), root.join(renamed)).unwrap();
        assert_eq!(
            git.draft_coverage(&root, BRANCH, renamed),
            Ok(Coverage::All)
        );

        fs::write(root.join(renamed), "{\"local\":1}\n").unwrap();
        git.commit(&root).unwrap();
        assert_eq!(
            git.draft_coverage(&root, BRANCH, renamed),
            Ok(Coverage::None)
        );
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));

        fs::write(root.join(renamed), draft_fixture("INT.", 1)).unwrap();
        assert_eq!(
            git.draft_coverage(&root, BRANCH, renamed),
            Ok(Coverage::All)
        );
        fs::write(root.join(renamed), "{\"new\":1}\n").unwrap();
        assert_eq!(
            git.draft_coverage(&root, BRANCH, renamed),
            Ok(Coverage::Older)
        );
    }

    #[test]
    fn identical_bytes_in_another_project_are_no_backup_of_a_draft() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let other = "Tide Line/drafts/First Draft.tir";
        fs::create_dir_all(root.join("Tide Line/drafts")).unwrap();
        fs::write(root.join(other), draft_fixture("INT.", 1)).unwrap();
        assert_eq!(git.draft_coverage(&root, BRANCH, other), Ok(Coverage::None));
    }

    fn merged_on_the_laptop(dir: &TempDir, bare: &Path) -> PathBuf {
        elsewhere(
            dir,
            &dir.0,
            &["clone", "-q", bare.to_str().unwrap(), "laptop"],
        );
        let laptop = dir.0.join("laptop");
        elsewhere(dir, &laptop, &["checkout", "-q", "-b", "side"]);
        edit(&laptop, "{\"side\":1}\n");
        elsewhere(dir, &laptop, &["commit", "-q", "-am", "Side"]);
        elsewhere(dir, &laptop, &["checkout", "-q", BRANCH]);
        edit(&laptop, "{\"main\":1}\n");
        elsewhere(dir, &laptop, &["commit", "-q", "-am", "Main"]);
        elsewhere(
            dir,
            &laptop,
            &["merge", "-q", "-s", "ours", "-m", "Merge", "side"],
        );
        laptop
    }

    #[test]
    fn finds_draft_bytes_from_the_side_a_merge_left_out() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let laptop = merged_on_the_laptop(&dir, &bare);
        elsewhere(&dir, &laptop, &["push", "-q", "origin", BRANCH]);
        git.fetch(&root, BRANCH, NETWORK).unwrap();
        edit(&root, "{\"side\":1}\n");
        assert_eq!(
            git.draft_coverage(&root, BRANCH, "Salt Line/drafts/First Draft.tir"),
            Ok(Coverage::All)
        );
    }

    #[test]
    fn finds_draft_bytes_a_merge_made_itself() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let laptop = merged_on_the_laptop(&dir, &bare);
        edit(&laptop, "{\"merged\":1}\n");
        elsewhere(&dir, &laptop, &["commit", "-q", "--amend", "-am", "Merge"]);
        elsewhere(&dir, &laptop, &["push", "-q", "origin", BRANCH]);
        git.fetch(&root, BRANCH, NETWORK).unwrap();
        edit(&root, "{\"merged\":1}\n");
        assert_eq!(
            git.draft_coverage(&root, BRANCH, "Salt Line/drafts/First Draft.tir"),
            Ok(Coverage::All)
        );
    }

    #[test]
    fn names_no_missing_draft_from_a_project_record_tir_cannot_read() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        fs::write(root.join("Salt Line/project.json"), "{").unwrap();
        for (folder, format) in [("Low Tide", "other"), ("Tide Line", "tir-project")] {
            fs::create_dir_all(root.join(folder)).unwrap();
            fs::write(
                root.join(folder).join("project.json"),
                format!("{{\"format\": \"{format}\", \"drafts\": [{{\"file\": \"Gone.tir\"}}]}}"),
            )
            .unwrap();
        }
        git.commit(&root).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        assert_eq!(
            git.missing_drafts(&root, BRANCH),
            Ok(vec![MissingDraft {
                project: "Tide Line".into(),
                draft: "Gone.tir".into(),
                path: "Tide Line/drafts/Gone.tir".into(),
            }])
        );
    }

    #[test]
    fn names_the_missing_drafts_of_a_project_record_of_any_version() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        fs::create_dir_all(root.join("Tide Line")).unwrap();
        fs::write(
            root.join("Tide Line/project.json"),
            "{\"format\": \"tir-project\", \"version\": 9, \"id\": \"p1\", \"name\": \"Tide\", \
             \"later\": true, \"drafts\": [{\"id\": \"d1\", \"name\": \"Gone\", \
             \"file\": \"Gone.tir\", \"colour\": \"blue\"}]}",
        )
        .unwrap();
        git.commit(&root).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        assert_eq!(
            git.missing_drafts(&root, BRANCH),
            Ok(vec![MissingDraft {
                project: "Tide".into(),
                draft: "Gone".into(),
                path: "Tide Line/drafts/Gone.tir".into(),
            }])
        );
    }

    fn pushed_long_ago(dir: &TempDir) -> (Git, PathBuf) {
        let git = sandboxed(dir);
        let bare = github(dir);
        let root = connected(dir, &git, &bare);
        edit(&root, "{\"old\":1}\n");
        let old = [
            ("GIT_AUTHOR_DATE", "2020-01-01T00:00:00Z"),
            ("GIT_COMMITTER_DATE", "2020-01-01T00:00:00Z"),
        ];
        elsewhere_with(dir, &root, &old, &["commit", "-qam", "Long ago"]);
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        (git, root)
    }

    #[test]
    fn says_when_github_last_moved_not_when_its_newest_commit_was_made() {
        let dir = TempDir::new();
        let (git, root) = pushed_long_ago(&dir);
        let standing = git.standing(&root, BRANCH).unwrap();
        assert!(within_a_minute_of_now(standing.backed_up), "{standing:?}");
    }

    #[test]
    fn says_the_newest_commits_time_with_no_record_of_githubs_branch_moving() {
        let dir = TempDir::new();
        let (git, root) = pushed_long_ago(&dir);
        fs::remove_dir_all(root.join(".git/logs")).unwrap();
        assert_eq!(
            git.standing(&root, BRANCH).unwrap().backed_up,
            Some(1_577_836_800_000.0)
        );
    }

    #[test]
    fn holds_no_commit_before_its_first_even_one_git_has() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        let tree = elsewhere(&dir, &root, &["write-tree"]);
        let made = elsewhere(&dir, &root, &["commit-tree", &tree, "-m", "Elsewhere"]);
        assert_eq!(git.holds(&root, &made), Ok(false));
    }

    #[test]
    fn a_ref_naming_a_missing_commit_is_damaged_not_absent() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let head = git.text(&root, &["rev-parse", "HEAD"]).unwrap();
        fs::remove_file(root.join(".git/objects").join(&head[..2]).join(&head[2..])).unwrap();
        assert_eq!(
            git.head(&root),
            Err(Error::Damaged("bad object HEAD".into()))
        );
        assert_eq!(
            git.heard(&root, BRANCH),
            Err(Error::Damaged(format!("bad object {}", tracking(BRANCH))))
        );
        assert!(git.standing(&root, BRANCH).is_err());
        assert!(git.push(&root, BRANCH, NETWORK).is_err());
        assert!(git.project_coverage(&root, BRANCH, "Salt Line").is_err());
        assert!(git.holds(&root, &head).is_err());
    }

    const LATER_THAN_ANY_COMMIT: f64 = 2e12;

    const JANUARY: f64 = 1_577_836_800_000.0;

    const FEBRUARY: f64 = 1_580_515_200_000.0;

    fn commit_dated(dir: &TempDir, root: &Path, date: &str) {
        elsewhere(dir, root, &["add", "--all"]);
        elsewhere(dir, root, &["commit", "-qm", "Drafts", "--date", date]);
    }

    fn dated_library(dir: &TempDir) -> (Git, PathBuf) {
        let git = sandboxed(dir);
        let root = library(dir);
        git.init(&root).unwrap();
        commit_dated(dir, &root, "2020-01-01T00:00:00Z");
        (git, root)
    }

    fn listed(git: &Git, root: &Path, dates: &mut DraftDates, files: &[&str]) -> Vec<f64> {
        let mut edited = vec![LATER_THAN_ANY_COMMIT; files.len()];
        dates.prefer_committed(
            git,
            root,
            files
                .iter()
                .zip(edited.iter_mut())
                .map(|(file, edited)| DatedDraft {
                    folder: "Salt Line",
                    file,
                    edited,
                }),
        );
        edited
    }

    fn after_a_walk_that_failed_at(head: String) -> DraftDates {
        DraftDates {
            head,
            ..DraftDates::default()
        }
    }

    #[test]
    fn walks_only_the_commits_a_descendant_head_adds() {
        let dir = TempDir::new();
        let (git, root) = dated_library(&dir);
        let mut dates = DraftDates::default();
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [JANUARY]
        );
        dates
            .commits
            .insert("Salt Line/drafts/Kept.tir".into(), Some(42.0));
        edit(&root, "{\"two\":2}\n");
        fs::write(root.join("Salt Line/drafts/Second.tir"), "{}\n").unwrap();
        commit_dated(&dir, &root, "2020-02-01T00:00:00Z");
        assert_eq!(
            listed(
                &git,
                &root,
                &mut dates,
                &["First Draft.tir", "Second.tir", "Kept.tir"]
            ),
            [FEBRUARY, FEBRUARY, 42.0]
        );
    }

    #[test]
    fn walks_the_whole_history_again_when_head_moves_to_no_descendant() {
        let dir = TempDir::new();
        let (git, root) = dated_library(&dir);
        let mut dates = DraftDates::default();
        listed(&git, &root, &mut dates, &["First Draft.tir"]);
        dates
            .commits
            .insert("Salt Line/drafts/Kept.tir".into(), Some(42.0));
        edit(&root, "{\"two\":2}\n");
        commit_dated(&dir, &root, "2020-02-01T00:00:00Z");
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir", "Kept.tir"]),
            [FEBRUARY, 42.0]
        );
        elsewhere(&dir, &root, &["reset", "-q", "--hard", "HEAD~1"]);
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir", "Kept.tir"]),
            [JANUARY, LATER_THAN_ANY_COMMIT]
        );
    }

    #[test]
    fn a_draft_deleted_and_made_again_keeps_its_own_date() {
        let dir = TempDir::new();
        let (git, root) = dated_library(&dir);
        let mut dates = DraftDates::default();
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [JANUARY]
        );
        let draft = root.join("Salt Line/drafts/First Draft.tir");
        fs::remove_file(&draft).unwrap();
        commit_dated(&dir, &root, "2020-02-01T00:00:00Z");
        fs::write(&draft, "{}\n").unwrap();
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [LATER_THAN_ANY_COMMIT]
        );
        assert_eq!(
            listed(
                &git,
                &root,
                &mut DraftDates::default(),
                &["First Draft.tir"]
            ),
            [LATER_THAN_ANY_COMMIT]
        );
    }

    #[test]
    fn keeps_a_modification_time_earlier_than_the_drafts_commit() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        commit_dated(&dir, &root, "2020-02-01T00:00:00Z");
        let mut edited = JANUARY;
        DraftDates::default().prefer_committed(
            &git,
            &root,
            std::iter::once(DatedDraft {
                folder: "Salt Line",
                file: "First Draft.tir",
                edited: &mut edited,
            }),
        );
        assert_eq!(edited, JANUARY);
    }

    #[test]
    fn a_draft_a_merge_brought_in_keeps_the_date_of_the_commit_that_changed_it() {
        let dir = TempDir::new();
        let (git, root) = dated_library(&dir);
        elsewhere(&dir, &root, &["checkout", "-q", "-b", "side"]);
        edit(&root, "{\"side\":1}\n");
        commit_dated(&dir, &root, "2020-02-01T00:00:00Z");
        elsewhere(&dir, &root, &["checkout", "-q", BRANCH]);
        elsewhere(
            &dir,
            &root,
            &["merge", "-q", "--no-ff", "-m", "Merge", "side"],
        );
        assert_eq!(
            listed(
                &git,
                &root,
                &mut DraftDates::default(),
                &["First Draft.tir"]
            ),
            [FEBRUARY]
        );
    }

    #[test]
    fn walks_the_whole_history_after_a_walk_that_failed() {
        let dir = TempDir::new();
        let (git, root) = dated_library(&dir);
        let head = git.text(&root, &["rev-parse", "HEAD"]).unwrap();
        let mut dates = after_a_walk_that_failed_at(head);
        fs::write(root.join("dictionary.txt"), "Harbour\n").unwrap();
        commit_dated(&dir, &root, "2020-02-01T00:00:00Z");
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [JANUARY]
        );
    }

    #[test]
    fn a_failed_walk_drops_every_cached_date_until_head_moves() {
        let dir = TempDir::new();
        let (_, root) = dated_library(&dir);
        let failing = dir.0.join("failing");
        let git = wrapped(
            &dir,
            &format!(
                "if [ -e '{}' ]; then case \" $* \" in *' log '*) exit 1;; esac; fi",
                failing.display()
            ),
        );
        let mut dates = DraftDates::default();
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [JANUARY]
        );
        edit(&root, "{\"two\":2}\n");
        commit_dated(&dir, &root, "2020-02-01T00:00:00Z");
        fs::write(&failing, "").unwrap();
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [LATER_THAN_ANY_COMMIT]
        );
        fs::remove_file(&failing).unwrap();
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [LATER_THAN_ANY_COMMIT]
        );
    }

    #[test]
    fn reads_a_path_containing_a_tab_whole() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        let before = git.head(&root).unwrap().unwrap();
        let project = "Tab\tLine/project.json";
        fs::create_dir_all(root.join("Tab\tLine/drafts")).unwrap();
        fs::write(
            root.join(project),
            "{\"format\": \"tir-project\", \"drafts\": [{\"file\": \"Gone.tir\"}]}",
        )
        .unwrap();
        git.commit(&root).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let after = git.head(&root).unwrap().unwrap();
        let blob = git.entry(&root, &after, project).unwrap();
        assert!(blob.is_some());
        let added = Change {
            path: project.into(),
            before: None,
            after: blob,
        };
        assert_eq!(
            git.diff_changes(&root, &before, &after),
            Ok(vec![added.clone()])
        );
        assert!(git.tree_changes(&root, &after).unwrap().contains(&added));
        assert_eq!(
            git.missing_drafts(&root, BRANCH),
            Ok(vec![MissingDraft {
                project: "Tab\tLine".into(),
                draft: "Gone.tir".into(),
                path: "Tab\tLine/drafts/Gone.tir".into(),
            }])
        );
    }

    #[test]
    fn refuses_a_change_to_a_path_that_is_not_utf8_and_names_no_draft_missing_from_it() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        let before = git.head(&root).unwrap().unwrap();
        let folder = root.join(OsStr::from_bytes(b"Caf\xe9"));
        fs::create_dir(&folder).unwrap();
        fs::write(
            folder.join("project.json"),
            "{\"format\": \"tir-project\", \"drafts\": [{\"file\": \"Gone.tir\"}]}",
        )
        .unwrap();
        elsewhere(&dir, &root, &["add", "--all"]);
        elsewhere(&dir, &root, &["commit", "-qm", "Not UTF-8"]);
        elsewhere(&dir, &root, &["push", "-q", "origin", BRANCH]);
        git.fetch(&root, BRANCH, NETWORK).unwrap();
        let after = git.head(&root).unwrap().unwrap();
        let refused = Err(not_a_library_file("Caf\u{FFFD}/project.json"));
        assert_eq!(git.diff_changes(&root, &before, &after), refused);
        assert_eq!(git.tree_changes(&root, &after), refused);
        assert_eq!(git.missing_drafts(&root, BRANCH), Ok(vec![]));
    }

    #[test]
    fn with_no_commit_of_its_own_everything_github_holds_is_incoming() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        fs::write(root.join("Salt Line/drafts/Another.tir"), "{}\n").unwrap();
        git.commit(&root).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let fresh = library_in(&dir.0.join("fresh"));
        git.init(&fresh).unwrap();
        git.run(&fresh, &["remote", "add", REMOTE, bare.to_str().unwrap()])
            .unwrap();
        git.fetch(&fresh, BRANCH, NETWORK).unwrap();
        assert_eq!(
            git.incoming(&fresh, BRANCH),
            Ok(vec![
                "Salt Line/drafts/Another.tir".into(),
                "Salt Line/drafts/First Draft.tir".into(),
            ])
        );
        assert_eq!(git.gone(&fresh, BRANCH), Ok(vec![]));
    }
}
