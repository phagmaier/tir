use super::{BRANCH, Error, Git, REMOTE};
use crate::test_support::{TempDir, github, milliseconds_now, recorded};
use std::path::{Path, PathBuf};

impl Git {
    pub(crate) fn with_program(&self, program: PathBuf) -> Self {
        Git {
            program,
            ..self.clone()
        }
    }

    pub(crate) fn subjects(&self, root: &Path) -> Vec<String> {
        let no_commit_yet = Vec::new;
        match self.run(root, &["log", "--format=%s"]) {
            Ok(log) => lines(&log),
            Err(Error::Failed { .. }) => no_commit_yet(),
            Err(error) => panic!("git log: {error}"),
        }
    }

    pub(crate) fn staged(&self, root: &Path) -> Vec<String> {
        let names = self.run(root, &["diff", "--cached", "--name-only"]);
        lines(&names.unwrap())
    }

    pub(crate) fn head_id(&self, root: &Path) -> String {
        self.text(root, &["rev-parse", "HEAD"]).unwrap()
    }

    pub(crate) fn committed(&self, root: &Path) -> Vec<String> {
        let tracked = self.tracked_paths(root, "HEAD").unwrap();
        tracked
            .iter()
            .map(|path| path.to_string_lossy().into_owned())
            .collect()
    }

    pub(crate) fn add_remote(&self, root: &Path, url: &str) {
        self.run(root, &["remote", "add", REMOTE, url]).unwrap();
    }

    pub(crate) fn set_push_url(&self, root: &Path, url: &str) {
        self.run(root, &["config", "remote.origin.pushurl", url])
            .unwrap();
    }

    pub(crate) fn unset_push_url(&self, root: &Path) {
        self.run(root, &["config", "--unset", "remote.origin.pushurl"])
            .unwrap();
    }

    pub(crate) fn detach_head(&self, root: &Path) {
        self.run(root, &["checkout", "-q", "--detach"]).unwrap();
    }

    pub(crate) fn check_out_branch(&self, root: &Path) {
        self.run(root, &["checkout", "-q", BRANCH]).unwrap();
    }
}

fn lines(output: &[u8]) -> Vec<String> {
    String::from_utf8_lossy(output)
        .trim_end()
        .lines()
        .map(str::to_owned)
        .collect()
}

pub(super) fn connected_to_bare(dir: &TempDir) -> (Git, PathBuf, PathBuf) {
    let bare = github(dir);
    let (git, root) = recorded(dir);
    git.add_remote(&root, bare.to_str().unwrap());
    (git, root, bare)
}

pub(super) fn within_a_minute_of_now(time: Option<f64>) -> bool {
    time.is_some_and(|time| (milliseconds_now() - time).abs() < 60_000.0)
}
