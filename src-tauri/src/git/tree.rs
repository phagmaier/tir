use super::runner::none_on_exit_one;
use super::{Error, Git, git_dir, not_a_library_file, object_id, paths, tracking};
use crate::library::{self, names};
use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};

const PLAIN_FILE: &[u8] = b"100644";

const EXECUTABLE_FILE: &[u8] = b"100755";

#[derive(serde::Serialize, Debug, PartialEq, Clone)]
pub(crate) struct Change {
    pub(crate) path: String,
    pub(crate) before: Option<String>,
    pub(crate) after: Option<String>,
}

#[derive(Debug, PartialEq)]
pub(crate) struct MissingDraft {
    pub(crate) project: String,
    pub(crate) draft: String,
    pub(crate) path: String,
}

#[derive(Debug, PartialEq)]
pub(crate) struct Standing {
    pub(crate) waiting: u32,
    pub(crate) behind: u32,
    pub(crate) backed_up: Option<f64>,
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

    fn blob_where(&self, mode: impl Fn(&[u8]) -> bool) -> Option<String> {
        (mode(self.mode) && self.kind == b"blob")
            .then(|| String::from_utf8_lossy(self.id).into_owned())
    }
}

pub(super) struct RawChange<'a> {
    pub(super) old_mode: &'a [u8],
    pub(super) new_mode: &'a [u8],
    pub(super) old_id: &'a [u8],
    pub(super) new_id: &'a [u8],
}

impl<'a> RawChange<'a> {
    pub(super) fn parse(header: &'a [u8]) -> Option<Self> {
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
    pub(crate) fn holds(&self, root: &Path, id: &str) -> Result<bool, Error> {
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

    pub(crate) fn incoming(&self, root: &Path, branch: &str) -> Result<Vec<String>, Error> {
        let tracking = tracking(branch);
        if self.commit_id(root, &tracking)?.is_none() {
            return Ok(Vec::new());
        }
        match self.head(root)? {
            Some(_) => self.drafts_changed_since_parting(root, &tracking, DraftChanges::All),
            None => self.tracked_paths(root, &tracking).map(|tracked| {
                drafts_among(tracked.iter().map(|path| path.as_os_str().as_bytes()))
            }),
        }
    }

    pub(crate) fn gone(&self, root: &Path, branch: &str) -> Result<Vec<String>, Error> {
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
            Ok(listed) => Ok(drafts_among(paths(&listed))),
            Err(_) if self.merge_base(root, "HEAD", tracking)?.is_none() => Ok(Vec::new()),
            Err(error) => Err(error),
        }
    }

    pub(crate) fn heard(&self, root: &Path, branch: &str) -> Result<Option<String>, Error> {
        self.commit_id(root, &tracking(branch))
    }

    pub(crate) fn head(&self, root: &Path) -> Result<Option<String>, Error> {
        self.commit_id(root, "HEAD")
    }

    pub(crate) fn merge_base(
        &self,
        root: &Path,
        a: &str,
        b: &str,
    ) -> Result<Option<String>, Error> {
        none_on_exit_one(self.text(root, &["merge-base", "--", a, b]))
    }

    fn count(&self, root: &Path, range: &str) -> Result<u32, Error> {
        let count = self.text(root, &["rev-list", "--count", range])?;
        count
            .parse()
            .map_err(|_| Error::Io(format!("git counted “{count}”")))
    }

    pub(crate) fn standing(&self, root: &Path, branch: &str) -> Result<Standing, Error> {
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

    pub(crate) fn changes_since(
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

    pub(crate) fn diff_changes(
        &self,
        root: &Path,
        from: &str,
        to: &str,
    ) -> Result<Vec<Change>, Error> {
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

    pub(crate) fn tree_changes(&self, root: &Path, to: &str) -> Result<Vec<Change>, Error> {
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

    pub(crate) fn entry(
        &self,
        root: &Path,
        commit: &str,
        path: &str,
    ) -> Result<Option<String>, Error> {
        self.entry_where(root, commit, path, |mode| mode == PLAIN_FILE)
    }

    pub(super) fn file_at(
        &self,
        root: &Path,
        commit: &str,
        path: &str,
    ) -> Result<Option<String>, Error> {
        self.entry_where(root, commit, path, is_file_mode)
    }

    fn entry_where(
        &self,
        root: &Path,
        commit: &str,
        path: &str,
        mode: impl Fn(&[u8]) -> bool,
    ) -> Result<Option<String>, Error> {
        let literal = literal_path(path);
        let listed = self.run(root, &["ls-tree", "-z", commit, "--", &literal])?;
        Ok(paths(&listed)
            .filter_map(TreeRecord::parse)
            .find(|record| record.path == path.as_bytes())
            .and_then(|record| record.blob_where(&mode)))
    }

    pub(super) fn files_at(
        &self,
        root: &Path,
        commit: &str,
    ) -> Result<HashMap<String, String>, Error> {
        let listed = self.run(root, &["ls-tree", "-r", "-z", "--full-tree", commit])?;
        let mut files = HashMap::new();
        for record in paths(&listed) {
            let record = TreeRecord::parse(record).ok_or_else(incomplete_file_list)?;
            if let (Ok(path), Some(blob)) = (
                std::str::from_utf8(record.path),
                record.blob_where(is_file_mode),
            ) {
                files.insert(path.to_owned(), blob);
            }
        }
        Ok(files)
    }

    pub(crate) fn top_names(&self, root: &Path, commit: &str) -> Result<Vec<String>, Error> {
        let listed = self.run(root, &["ls-tree", "-z", "--name-only", commit])?;
        Ok(entry_names(&listed))
    }

    pub(crate) fn tracked_paths(&self, root: &Path, commit: &str) -> Result<Vec<PathBuf>, Error> {
        let listed = self.run(root, &["ls-tree", "-r", "--name-only", "-z", commit])?;
        Ok(paths(&listed)
            .map(|path| PathBuf::from(OsStr::from_bytes(path)))
            .collect())
    }

    pub(crate) fn names_in(
        &self,
        root: &Path,
        commit: &str,
        folder: &str,
    ) -> Result<Vec<String>, Error> {
        let folder = literal_folder(folder);
        let listed = self.run(
            root,
            &["ls-tree", "-z", "--name-only", commit, "--", &folder],
        )?;
        Ok(entry_names(&listed))
    }

    pub(crate) fn is_ancestor(&self, root: &Path, a: &str, b: &str) -> Result<bool, Error> {
        none_on_exit_one(self.run(root, &["merge-base", "--is-ancestor", a, b]))
            .map(|ancestor| ancestor.is_some())
    }

    pub(crate) fn blob(&self, root: &Path, id: &str) -> Result<Vec<u8>, Error> {
        if !object_id(id) {
            return Err(Error::Io(format!("“{id}” is not a blob")));
        }
        self.run(root, &["cat-file", "blob", id])
    }

    pub(super) fn blobs<'a>(
        &self,
        root: &Path,
        ids: impl IntoIterator<Item = &'a str>,
    ) -> Result<HashMap<String, Vec<u8>>, Error> {
        let input = batch_input(ids)?;
        if input.is_empty() {
            return Ok(HashMap::new());
        }
        let read = self.run_with_input(root, &["cat-file", "--batch"], input)?;
        batch_blobs(&read).ok_or_else(|| Error::Io("Git returned incomplete files.".into()))
    }

    pub(super) fn present_blobs<'a>(
        &self,
        root: &Path,
        ids: impl IntoIterator<Item = &'a str>,
    ) -> Result<HashSet<String>, Error> {
        let input = batch_input(ids)?;
        if input.is_empty() {
            return Ok(HashSet::new());
        }
        let checked = self.run_with_input(root, &["cat-file", "--batch-check"], input)?;
        Ok(checked
            .split(|&byte| byte == b'\n')
            .filter_map(|line| {
                let line = std::str::from_utf8(line).ok()?;
                let mut fields = line.split(' ');
                let id = fields.next().filter(|id| object_id(id))?;
                (fields.next() == Some("blob")).then(|| id.to_owned())
            })
            .collect())
    }

    pub(crate) fn missing_drafts(
        &self,
        root: &Path,
        branch: &str,
    ) -> Result<Vec<MissingDraft>, Error> {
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

fn batch_input<'a>(ids: impl IntoIterator<Item = &'a str>) -> Result<Vec<u8>, Error> {
    let mut input = Vec::new();
    for id in ids {
        if !object_id(id) {
            return Err(Error::Io(format!("“{id}” is not a blob")));
        }
        input.extend_from_slice(id.as_bytes());
        input.push(b'\n');
    }
    Ok(input)
}

fn batch_blobs(mut read: &[u8]) -> Option<HashMap<String, Vec<u8>>> {
    let mut blobs = HashMap::new();
    while !read.is_empty() {
        let end = read.iter().position(|&byte| byte == b'\n')?;
        let header = std::str::from_utf8(&read[..end]).ok()?;
        read = &read[end + 1..];
        let mut fields = header.split(' ');
        let (Some(id), Some(kind)) = (fields.next(), fields.next()) else {
            return None;
        };
        if kind == "missing" {
            continue;
        }
        let size: usize = fields.next()?.parse().ok()?;
        let content = read.get(..size)?;
        if read.get(size) != Some(&b'\n') {
            return None;
        }
        if kind == "blob" {
            blobs.insert(id.to_owned(), content.to_vec());
        }
        read = &read[size + 1..];
    }
    Some(blobs)
}

fn drafts_among<'a>(listed: impl Iterator<Item = &'a [u8]>) -> Vec<String> {
    let mut drafts: Vec<String> = listed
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

pub(super) fn is_file_mode(mode: &[u8]) -> bool {
    mode == PLAIN_FILE || mode == EXECUTABLE_FILE
}

fn literal_path(path: &str) -> String {
    format!(":(literal){path}")
}

pub(super) fn literal_folder(folder: &str) -> String {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::BRANCH;
    use crate::git::fixtures::{connected_to_bare, within_a_minute_of_now};
    use crate::git::transfer::{NETWORK, Pushed};
    use crate::test_support::{
        JANUARY, JANUARY_DATE, TempDir, edit, elsewhere, elsewhere_with, initialised,
        initialised_in, recorded,
    };
    use std::fs;

    #[test]
    fn reads_a_batch_of_blobs_skipping_missing_ones_and_refuses_a_cut_short_answer() {
        let answered = b"aa missing\nbb blob 4\nx\ny\n\ncc tree 2\nzz\n";
        assert_eq!(
            batch_blobs(answered),
            Some(HashMap::from([("bb".to_owned(), b"x\ny\n".to_vec())]))
        );
        assert_eq!(batch_blobs(b"bb blob 4\nx\ny"), None);
        assert_eq!(batch_blobs(b"bb blob 4\nx\ny\nz"), None);
    }

    #[test]
    fn names_no_missing_draft_from_a_project_record_tir_cannot_read() {
        let dir = TempDir::new();
        let (git, root, _) = connected_to_bare(&dir);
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
        let (git, root, _) = connected_to_bare(&dir);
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
        let (git, root, _) = connected_to_bare(dir);
        edit(&root, "{\"old\":1}\n");
        let old = [
            ("GIT_AUTHOR_DATE", JANUARY_DATE),
            ("GIT_COMMITTER_DATE", JANUARY_DATE),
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
            Some(JANUARY)
        );
    }

    #[test]
    fn holds_no_commit_before_its_first_even_one_git_has() {
        let dir = TempDir::new();
        let (git, root) = initialised(&dir);
        let tree = elsewhere(&dir, &root, &["write-tree"]);
        let made = elsewhere(&dir, &root, &["commit-tree", &tree, "-m", "Elsewhere"]);
        assert_eq!(git.holds(&root, &made), Ok(false));
    }

    #[test]
    fn a_ref_naming_a_missing_commit_is_damaged_not_absent() {
        let dir = TempDir::new();
        let (git, root, _) = connected_to_bare(&dir);
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let head = git.head_id(&root);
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

    #[test]
    fn reads_a_path_containing_a_tab_whole() {
        let dir = TempDir::new();
        let (git, root, _) = connected_to_bare(&dir);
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
        let (git, root, _) = connected_to_bare(&dir);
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
    fn lists_a_tracked_path_that_is_not_utf8_byte_for_byte() {
        let dir = TempDir::new();
        let (git, root) = recorded(&dir);
        let folder = root.join(OsStr::from_bytes(b"Caf\xe9"));
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join("project.json"), "{}\n").unwrap();
        elsewhere(&dir, &root, &["add", "--all"]);
        elsewhere(&dir, &root, &["commit", "-qm", "Not UTF-8"]);
        let head = git.head(&root).unwrap().unwrap();
        let tracked: [&[u8]; 5] = [
            b".gitignore",
            b"Caf\xe9/project.json",
            b"Salt Line/drafts/First Draft.fountain",
            b"Salt Line/drafts/First Draft.tir",
            b"Salt Line/project.json",
        ];
        assert_eq!(
            git.tracked_paths(&root, &head),
            Ok(tracked
                .map(|path| PathBuf::from(OsStr::from_bytes(path)))
                .to_vec())
        );
    }

    #[test]
    fn with_no_commit_of_its_own_everything_github_holds_is_incoming() {
        let dir = TempDir::new();
        let (git, root, bare) = connected_to_bare(&dir);
        fs::write(root.join("Salt Line/drafts/Another.tir"), "{}\n").unwrap();
        git.commit(&root).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let (_, fresh) = initialised_in(&dir, &dir.0.join("fresh"));
        git.add_remote(&fresh, bare.to_str().unwrap());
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
