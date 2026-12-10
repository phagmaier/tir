use super::{Git, REMOTE};
use crate::test_support::{TempDir, library_in};
use std::fs;
use std::path::{Path, PathBuf};

impl Git {
    pub(crate) fn with_program(&self, program: PathBuf) -> Self {
        Git {
            program,
            ..self.clone()
        }
    }
}

pub(super) fn library(dir: &TempDir) -> PathBuf {
    library_in(&dir.0)
}

pub(super) fn connected(dir: &TempDir, git: &Git, remote: &Path) -> PathBuf {
    let root = library(dir);
    git.init(&root).unwrap();
    git.commit(&root).unwrap();
    git.run(&root, &["remote", "add", REMOTE, remote.to_str().unwrap()])
        .unwrap();
    root
}

pub(super) fn edit(root: &Path, text: &str) {
    fs::write(root.join("Salt Line/drafts/First Draft.tir"), text).unwrap();
}

pub(super) fn within_a_minute_of_now(time: Option<f64>) -> bool {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs_f64()
        * 1000.0;
    time.is_some_and(|time| (now - time).abs() < 60_000.0)
}
