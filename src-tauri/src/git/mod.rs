mod commit;
mod config;
pub(crate) mod coverage;
pub(crate) mod dates;
#[cfg(test)]
mod fixtures;
pub(crate) mod ignore;
mod runner;
pub(crate) mod transfer;
pub(crate) mod tree;
pub(crate) mod versions;

use runner::none_on_exit_one;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;
use std::{fmt, io};

pub(crate) const REMOTE: &str = "origin";

pub(crate) const BRANCH: &str = "main";

pub(crate) const INHERITED_OVERRIDES: &[&str] = &[
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_NAMESPACE",
    "GIT_CEILING_DIRECTORIES",
    "GIT_DISCOVERY_ACROSS_FILESYSTEM",
    "GIT_PREFIX",
    "GIT_CONFIG",
    "GIT_CONFIG_SYSTEM",
    "GIT_CONFIG_PARAMETERS",
    "GIT_CONFIG_COUNT",
    "GIT_ATTR_SOURCE",
    "GIT_EXEC_PATH",
    "GIT_TEMPLATE_DIR",
    "GIT_EXTERNAL_DIFF",
    "GIT_SSH",
    "GIT_SSH_COMMAND",
    "GIT_SSH_VARIANT",
    "GIT_SSL_NO_VERIFY",
    "GIT_LITERAL_PATHSPECS",
    "GIT_GLOB_PATHSPECS",
    "GIT_NOGLOB_PATHSPECS",
    "GIT_ICASE_PATHSPECS",
];

#[derive(Clone, Debug)]
pub(crate) struct Git {
    program: PathBuf,
    sandbox: Option<PathBuf>,
    folder_lock: Option<Arc<File>>,
    deadline: Option<Instant>,
}

#[derive(Debug, PartialEq)]
pub(crate) enum Error {
    Missing,
    Io(String),
    Refused(String),
    TimedOut,
    Failed { code: Option<i32>, message: String },
    Damaged(String),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Missing => write!(f, "Tir could not find git on this machine."),
            Error::Io(error) => write!(f, "Tir could not run git ({error})."),
            Error::Refused(reason) => write!(f, "{reason}"),
            Error::TimedOut => write!(f, "Git took too long to answer, so Tir stopped it."),
            Error::Failed { message, .. } if message.is_empty() => write!(f, "Git failed."),
            Error::Failed { message, .. } => write!(f, "{message}"),
            Error::Damaged(message) => write!(f, "{message}"),
        }
    }
}

impl std::error::Error for Error {}

impl Error {
    pub(crate) fn sentence(&self) -> String {
        let text = self.to_string();
        let mut chars = text.chars();
        let mut sentence: String = match chars.next() {
            Some(first) => first.to_uppercase().chain(chars).collect(),
            None => return text,
        };
        if !sentence.ends_with(['.', '!', '?', '…']) {
            sentence.push('.');
        }
        sentence
    }
}

#[derive(Debug, PartialEq)]
pub(crate) enum Repository {
    None,
    Branch(String),
    Detached,
    Busy(Operation),
    Conflicted,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Operation {
    Merge,
    SquashMerge,
    Rebase,
    CherryPick,
    Revert,
}

impl Git {
    pub(crate) fn system() -> Self {
        Git {
            program: "git".into(),
            sandbox: None,
            folder_lock: None,
            deadline: None,
        }
    }

    pub(crate) fn sandboxed(config: PathBuf) -> Self {
        Git {
            program: "git".into(),
            sandbox: Some(config),
            folder_lock: None,
            deadline: None,
        }
    }

    pub(crate) fn holding(&self, folder_lock: File) -> Self {
        Git {
            folder_lock: Some(Arc::new(folder_lock)),
            ..self.clone()
        }
    }

    pub(crate) fn until(&self, deadline: Instant) -> Self {
        Git {
            deadline: Some(deadline),
            ..self.clone()
        }
    }

    pub(crate) fn repository(&self, root: &Path) -> Result<Repository, Error> {
        if !git_dir(root)? {
            return Ok(Repository::None);
        }
        let Some(branch) =
            none_on_exit_one(self.text(root, &["symbolic-ref", "-q", "--short", "HEAD"]))?
        else {
            return Ok(Repository::Detached);
        };
        const UNDER_WAY: [(&str, Operation); 6] = [
            ("MERGE_HEAD", Operation::Merge),
            ("SQUASH_MSG", Operation::SquashMerge),
            ("rebase-merge", Operation::Rebase),
            ("rebase-apply", Operation::Rebase),
            ("CHERRY_PICK_HEAD", Operation::CherryPick),
            ("REVERT_HEAD", Operation::Revert),
        ];
        let mut args = vec!["rev-parse"];
        for (path, _) in UNDER_WAY {
            args.extend(["--git-path", path]);
        }
        let paths = self.text(root, &args)?;
        for (path, (_, operation)) in paths.lines().zip(UNDER_WAY) {
            if fs::symlink_metadata(root.join(path)).is_ok() {
                return Ok(Repository::Busy(operation));
            }
        }
        if !self.run(root, &["ls-files", "--unmerged"])?.is_empty() {
            return Ok(Repository::Conflicted);
        }
        Ok(Repository::Branch(branch))
    }

    pub(crate) fn init(&self, root: &Path) -> Result<(), Error> {
        self.ignore(root)?;
        self.init_repository(root)
    }

    fn init_repository(&self, root: &Path) -> Result<(), Error> {
        self.run(
            root,
            &["init", "-q", "--template=", "--initial-branch", BRANCH],
        )
        .map(drop)
    }
}

pub(crate) fn object_id(id: &str) -> bool {
    matches!(id.len(), 40 | 64) && id.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn io_failure(error: io::Error) -> Error {
    Error::Io(error.to_string())
}

fn git_dir(root: &Path) -> Result<bool, Error> {
    let dir = root.join(".git");
    match fs::symlink_metadata(&dir) {
        Ok(metadata) if metadata.is_dir() => {}
        Ok(_) => {
            return Err(Error::Refused(
                "The library's .git must be a directory, not a file or link.".into(),
            ));
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(io_failure(error)),
    }
    match fs::symlink_metadata(dir.join("commondir")) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(true),
        Err(error) => Err(io_failure(error)),
        Ok(_) => Err(Error::Refused(
            "The library's .git must not share another repository's storage.".into(),
        )),
    }
}

fn paths(bytes: &[u8]) -> impl Iterator<Item = &[u8]> {
    bytes
        .split(|&byte| byte == 0)
        .filter(|path| !path.is_empty())
}

fn not_a_library_file(path: &str) -> Error {
    Error::Refused(format!(
        "“{path}” is not a Tir file. Tir backs up only its own files."
    ))
}

fn library_path(path: &[u8]) -> Result<&str, Error> {
    let Ok(path) = std::str::from_utf8(path) else {
        return Err(not_a_library_file(&String::from_utf8_lossy(path)));
    };
    if crate::library::names::is_recorded_path(path) {
        Ok(path)
    } else {
        Err(not_a_library_file(path))
    }
}

fn tracking(branch: &str) -> String {
    format!("refs/remotes/{REMOTE}/{branch}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{TempDir, initialised, recorded};

    #[test]
    fn reports_a_damaged_repository() {
        let dir = TempDir::new();
        let (git, root) = recorded(&dir);
        fs::remove_file(root.join(".git/HEAD")).unwrap();
        let Err(Error::Failed { message, .. }) = git.repository(&root) else {
            panic!("a repository without HEAD read as whole");
        };
        assert!(message.starts_with("not a git repository"), "{message}");
    }

    #[test]
    fn refuses_a_git_that_leads_outside_the_library() {
        let dir = TempDir::new();
        let (git, root) = initialised(&dir);
        let other = dir.0.join("other");
        fs::create_dir(&other).unwrap();
        fs::write(
            other.join(".git"),
            format!("gitdir: {}\n", root.join(".git").display()),
        )
        .unwrap();
        assert!(matches!(git.repository(&other), Err(Error::Refused(_))));
        fs::remove_file(other.join(".git")).unwrap();
        std::os::unix::fs::symlink(root.join(".git"), other.join(".git")).unwrap();
        assert!(matches!(
            git.run(&other, &["status"]),
            Err(Error::Refused(_))
        ));
        fs::remove_file(other.join(".git")).unwrap();
        fs::create_dir(other.join(".git")).unwrap();
        fs::write(
            other.join(".git/commondir"),
            format!("{}\n", root.join(".git").display()),
        )
        .unwrap();
        assert!(matches!(git.repository(&other), Err(Error::Refused(_))));
    }

    #[test]
    fn finds_a_detached_head_and_an_operation_under_way() {
        let dir = TempDir::new();
        let (git, root) = recorded(&dir);
        git.detach_head(&root);
        assert_eq!(git.repository(&root), Ok(Repository::Detached));
        git.check_out_branch(&root);
        let head = git.head_id(&root);
        fs::write(root.join(".git/MERGE_HEAD"), format!("{head}\n")).unwrap();
        assert_eq!(
            git.repository(&root),
            Ok(Repository::Busy(Operation::Merge))
        );
        fs::remove_file(root.join(".git/MERGE_HEAD")).unwrap();
        fs::create_dir(root.join(".git/rebase-merge")).unwrap();
        assert_eq!(
            git.repository(&root),
            Ok(Repository::Busy(Operation::Rebase))
        );
        fs::remove_dir(root.join(".git/rebase-merge")).unwrap();
        fs::write(root.join(".git/SQUASH_MSG"), "Squashed\n").unwrap();
        assert_eq!(
            git.repository(&root),
            Ok(Repository::Busy(Operation::SquashMerge))
        );
        fs::remove_file(root.join(".git/SQUASH_MSG")).unwrap();
    }

    #[test]
    fn finds_a_conflict_that_no_operation_marks() {
        let dir = TempDir::new();
        let (git, root) = recorded(&dir);
        let draft = root.join("Salt Line/drafts/First Draft.tir");
        fs::write(&draft, "{\"stashed\":1}\n").unwrap();
        git.run(&root, &["stash", "-q"]).unwrap();
        fs::write(&draft, "{\"committed\":1}\n").unwrap();
        git.commit(&root).unwrap();
        assert!(git.run(&root, &["stash", "pop", "-q"]).is_err());
        assert_eq!(git.repository(&root), Ok(Repository::Conflicted));
    }
}
