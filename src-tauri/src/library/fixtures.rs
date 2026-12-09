use super::draft::{DraftCheckpoint, read_draft};
use super::listing::{Listed, entry_names, project_version};
use super::project::{create_project, delete_project};
use super::{DRAFT, PROJECT};
use crate::error::Error;
use crate::test_support::{TempDir, pull};
use std::fs;
use std::os::unix::ffi::OsStringExt;
use std::path::{Path, PathBuf};

pub(super) const SALT: &str = "{\"format\": \"tir-project\", \"name\": \"Salt Line\"}\n";
pub(super) const TIDE: &str = "{\"format\": \"tir-project\", \"name\": \"Tide Line\"}\n";
pub(super) const LOW: &str = "{\"format\": \"tir-project\", \"name\": \"Low Tide\"}\n";
pub(super) const FIRST: &str = "{\"format\": \"tir-draft\", \"elements\": [\"first\"]}\n";
pub(super) const REWRITE: &str = "{\"format\": \"tir-draft\", \"elements\": [\"rewrite\"]}\n";
pub(super) const FIRST_COPY: &str = "INT. FIRST - NIGHT\n";
pub(super) const REWRITE_COPY: &str = "INT. REWRITE - NIGHT\n";

pub(super) const PULLED: &str = "{\"format\": \"tir-draft\", \"elements\": [\"laptop\"]}\n";

pub(super) const CASE_OLD: &str = r#"{"format":"tir-project","version":1,"name":"Salt Line","activeDraft":"First Draft.tir","drafts":[{"name":"First Draft","file":"First Draft.tir"}]}"#;
pub(super) const CASE_PROJECT: &str = r#"{"format":"tir-project","version":1,"name":"salt line","activeDraft":"First Draft.tir","drafts":[{"name":"First Draft","file":"First Draft.tir"}]}"#;
pub(super) const CASE_STAGE: &str = r#"{"format":"tir-project","version":1,"name":"salt line","activeDraft":"Tir rename.tir","drafts":[{"name":"First Draft","file":"Tir rename.tir"}]}"#;
pub(super) const CASE_FINAL: &str = r#"{"format":"tir-project","version":1,"name":"salt line","activeDraft":"first draft.tir","drafts":[{"name":"first draft","file":"first draft.tir"}]}"#;

pub(super) struct Trial {
    pub(super) dir: TempDir,
    pub(super) root: PathBuf,
    pub(super) outside: PathBuf,
}

impl Trial {
    pub(super) fn new() -> Self {
        let dir = TempDir::new();
        let root = dir.0.join("Screenplays");
        let outside = dir.0.join("outside");
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join(PROJECT), SALT).unwrap();
        create_project(
            &root,
            "Salt Line",
            SALT,
            "First Draft.tir",
            FIRST,
            FIRST_COPY,
        )
        .unwrap();
        Trial { dir, root, outside }
    }

    pub(super) fn read(&self, path: &str) -> String {
        fs::read_to_string(self.root.join(path)).unwrap()
    }

    pub(super) fn names(&self, path: &str) -> Vec<String> {
        entry_names(&self.root.join(path)).unwrap()
    }

    pub(super) fn assert_salt_line_untouched(&self) {
        assert_eq!(self.names("Salt Line"), ["drafts", PROJECT]);
        assert_eq!(
            self.names("Salt Line/drafts"),
            ["First Draft.fountain", "First Draft.tir"]
        );
        assert_eq!(self.read("Salt Line/project.json"), SALT);
        assert_eq!(self.read("Salt Line/drafts/First Draft.tir"), FIRST);
        assert_eq!(
            self.read("Salt Line/drafts/First Draft.fountain"),
            FIRST_COPY
        );
    }

    pub(super) fn assert_outside_untouched(&self) {
        assert_eq!(self.dir.names(), ["Screenplays", "outside"]);
        assert_eq!(entry_names(&self.outside).unwrap(), [PROJECT]);
        assert_eq!(
            fs::read_to_string(self.outside.join(PROJECT)).unwrap(),
            SALT
        );
    }
}

pub(super) fn create_tide_line(root: &Path) {
    create_project(
        root,
        "Tide Line",
        TIDE,
        "First Draft.tir",
        REWRITE,
        REWRITE_COPY,
    )
    .unwrap();
}

pub(super) fn delete_as_listed(root: &Path, folder: &str) -> Result<(), Error> {
    let version = project_version(&root.join(folder)).unwrap_or_default();
    delete_project(root, folder, &version)
}

pub(super) fn pull_when_tir_commits(
    at: PathBuf,
    file: PathBuf,
    text: &'static str,
) -> impl FnMut(&Path) {
    let mut pulled = false;
    move |path| {
        if path == at && !pulled {
            pulled = true;
            pull(&file, text);
        }
    }
}

pub(super) fn case_checkpoint() -> DraftCheckpoint {
    DraftCheckpoint {
        file: "Tir rename.tir".into(),
        project: CASE_STAGE.into(),
    }
}

pub(super) fn reopen_listed_draft(root: &Path, project: &Listed) -> String {
    let manifest: serde_json::Value =
        serde_json::from_str(project.text.as_deref().unwrap()).unwrap();
    let file = manifest["activeDraft"].as_str().unwrap();
    assert!(project.files.iter().any(|entry| entry == file));
    read_draft(root, &project.folder, file).unwrap()
}

pub(super) fn snapshot(dir: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    let mut found = Vec::new();
    let mut pending = vec![dir.to_path_buf()];
    while let Some(next) = pending.pop() {
        for entry in fs::read_dir(&next).unwrap() {
            let path = entry.unwrap().path();
            let kind = fs::symlink_metadata(&path).unwrap().file_type();
            let held = if kind.is_symlink() {
                fs::read_link(&path).unwrap().into_os_string().into_vec()
            } else if kind.is_dir() {
                pending.push(path.clone());
                Vec::new()
            } else {
                fs::read(&path).unwrap()
            };
            found.push((path, held));
        }
    }
    found.sort();
    found
}

pub(super) fn name_whose_temporary_file_is_too_long() -> String {
    format!("{}{DRAFT}", "x".repeat(255 - DRAFT.len()))
}

pub(super) fn draft_whose_copys_temporary_file_is_too_long() -> String {
    let suffix = format!(".{}-0.tmp", std::process::id()).len();
    format!("{}{DRAFT}", "x".repeat(255 - DRAFT.len() - suffix))
}
