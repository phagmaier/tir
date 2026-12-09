pub(crate) mod combine;
pub(crate) mod describe;
pub(crate) mod format;
pub(crate) mod forward;
pub(crate) mod moves;
pub(crate) mod validate;

use crate::git::{self, Git};
use std::fs;
use std::io;
use std::path::Path;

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
