use super::{Git, REMOTE};
use crate::test_support::{TempDir, github, milliseconds_now, recorded};
use std::path::PathBuf;

impl Git {
    pub(crate) fn with_program(&self, program: PathBuf) -> Self {
        Git {
            program,
            ..self.clone()
        }
    }
}

pub(super) fn connected_to_bare(dir: &TempDir) -> (Git, PathBuf, PathBuf) {
    let bare = github(dir);
    let (git, root) = recorded(dir);
    git.run(&root, &["remote", "add", REMOTE, bare.to_str().unwrap()])
        .unwrap();
    (git, root, bare)
}

pub(super) fn within_a_minute_of_now(time: Option<f64>) -> bool {
    time.is_some_and(|time| (milliseconds_now() - time).abs() < 60_000.0)
}

pub(super) const JANUARY: f64 = 1_577_836_800_000.0;

pub(super) const JANUARY_DATE: &str = "2020-01-01T00:00:00Z";
