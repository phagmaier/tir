pub(crate) mod combine;
pub(crate) mod describe;
pub(crate) mod format;
pub(crate) mod forward;
pub(crate) mod moves;
pub(crate) mod validate;

use crate::error::Error;
use crate::git::{self, Git};
use std::fs;
use std::io;
use std::path::Path;

#[derive(Debug)]
pub(crate) enum Halt<E = Error> {
    Refused(String),
    Failed(E),
}

impl<E> From<E> for Halt<E> {
    fn from(error: E) -> Self {
        Halt::Failed(error)
    }
}

impl From<Halt<git::Error>> for Halt {
    fn from(halt: Halt<git::Error>) -> Self {
        match halt {
            Halt::Refused(reason) => Halt::Refused(reason),
            Halt::Failed(error) => Halt::Failed(error.into()),
        }
    }
}

impl From<git::Error> for Halt {
    fn from(error: git::Error) -> Self {
        Halt::Failed(error.into())
    }
}

impl From<io::Error> for Halt {
    fn from(error: io::Error) -> Self {
        Halt::Failed(error.into())
    }
}

impl From<serde_json::Error> for Halt {
    fn from(error: serde_json::Error) -> Self {
        Halt::Failed(error.into())
    }
}

impl<E: Into<Error>> Halt<E> {
    fn failure(self) -> Error {
        match self {
            Halt::Refused(reason) => Error::Other(reason),
            Halt::Failed(error) => error.into(),
        }
    }
}

fn refusing(error: git::Error) -> Halt<git::Error> {
    match error {
        git::Error::Refused(reason) => Halt::Refused(reason),
        error => Halt::Failed(error),
    }
}

pub(crate) fn unfinished(root: &Path) -> bool {
    forward::forwarding(root) || combine::combining(root)
}

fn journal_kept(path: &Path) -> bool {
    !fs::symlink_metadata(path).is_err_and(|error| absent(&error))
}

fn absent(error: &io::Error) -> bool {
    matches!(
        error.kind(),
        io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
    )
}

fn committed_file(
    git: &Git,
    root: &Path,
    commit: &str,
    path: &str,
) -> Result<Option<Vec<u8>>, git::Error> {
    git.entry(root, commit, path)?
        .map(|id| git.blob(root, &id))
        .transpose()
}
