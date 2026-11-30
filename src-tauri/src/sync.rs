//! In-app sync with the writer's other computer (brief, "Saving and
//! backup"; architecture, "Backup"). The page decides when to bring in
//! what GitHub has, since only it knows whether the draft on screen has
//! edits in hand; this side decides whether it is safe. Tir never merges
//! a draft's text: when GitHub is simply ahead, its files are written into
//! the library by the library's own write rules and the branch moves on to
//! GitHub's commit, as a fast-forward would. Anything that is not Tir's,
//! or that this version of Tir cannot read, is refused whole.

use crate::git::{self, Change, Git};
use crate::library;
use serde::Serialize;
use std::path::Path;

/// The newest draft and project formats this version reads: the readers'
/// `DRAFT_VERSION` in `src/core/draft-file.ts` and `PROJECT_VERSION` in
/// `src/core/project-file.ts` (`sync.test.ts` checks they agree).
pub const DRAFT_VERSION: u64 = 1;
pub const PROJECT_VERSION: u64 = 1;

/// The pause when the other computer has a newer Tir.
pub const NEWER: &str = "Your other computer saved this library with a newer Tir. Update Tir on \
     this computer to keep syncing.";

/// What came of bringing GitHub's changes in, for the page.
#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "result", rename_all = "camelCase")]
pub enum BroughtIn {
    /// This machine has everything GitHub has, as Tir last heard it.
    UpToDate,
    /// The library now holds GitHub's work: what changed, path by path.
    Updated { changes: Vec<Change> },
    /// GitHub changed the draft the page asked Tir to keep as it is, the
    /// one on screen, so nothing changed.
    Held,
    /// This machine has work GitHub lacks too, so nothing was brought in.
    Diverged,
    /// Tir will not bring this in, and why: backup pauses.
    Refused { reason: String },
    /// Bringing it in failed, and why; Tir tries again later.
    Failed { reason: String },
}

/// Why Tir will not bring in `changes`, made on GitHub, if it will not:
/// a path that is not Tir's, or a draft or project file this version
/// cannot read. Reads each changed file's blob through `git`.
pub fn refusal(git: &Git, root: &Path, changes: &[Change]) -> Option<String> {
    for change in changes {
        let path = change.path.as_str();
        if path != ".gitignore" && !library::is_backup_path(path) {
            return Some(format!(
                "GitHub’s copy of the library holds “{path}”, which isn’t a Tir file, so Tir \
                 brings nothing in. Remove it from the repository to keep syncing."
            ));
        }
        let Some(after) = &change.after else { continue };
        let format = if path.ends_with(".tir") {
            ("tir-draft", DRAFT_VERSION)
        } else if path.ends_with("/project.json") {
            ("tir-project", PROJECT_VERSION)
        } else if path == "dictionary.txt" {
            match git.blob(root, after) {
                Ok(bytes) if std::str::from_utf8(&bytes).is_ok() => continue,
                Ok(_) => return Some(unreadable(path)),
                Err(error) => return Some(error.to_string()),
            }
        } else {
            continue;
        };
        match git.blob(root, after) {
            Ok(bytes) => match readable(&bytes, format) {
                Readable::Yes => {}
                Readable::Newer => return Some(NEWER.into()),
                Readable::No => return Some(unreadable(path)),
            },
            Err(error) => return Some(error.to_string()),
        }
    }
    None
}

fn unreadable(path: &str) -> String {
    format!(
        "GitHub’s copy of “{path}” is damaged, so Tir brings nothing in. Open the library on your \
         other computer and save it again."
    )
}

enum Readable {
    Yes,
    Newer,
    No,
}

/// Whether `bytes` are a file of `format` this version reads: only its
/// format and version are checked here; the page's reader checks the rest
/// when it opens the file.
fn readable(bytes: &[u8], (format, newest): (&str, u64)) -> Readable {
    #[derive(serde::Deserialize)]
    struct Head {
        format: Option<String>,
        version: Option<serde_json::Number>,
    }
    let Ok(head) = serde_json::from_slice::<Head>(bytes) else {
        return Readable::No;
    };
    if head.format.as_deref() != Some(format) {
        return Readable::No;
    }
    match head.version.and_then(|version| version.as_u64()) {
        Some(0) | None => Readable::No,
        Some(version) if version > newest => Readable::Newer,
        Some(_) => Readable::Yes,
    }
}

/// Brings in what GitHub's `branch` has, as Tir last heard it, when this
/// branch is behind it and nothing more: the caller holds the library's
/// lock and has recorded the library's changes. `keep` names a draft that
/// must not change, as `folder/drafts/file.tir`, unless GitHub deleted it
/// and the page lets it go (`may_delete`).
pub fn fast_forward(
    git: &Git,
    root: &Path,
    branch: &str,
    keep: Option<&str>,
    may_delete: bool,
) -> BroughtIn {
    match forward(git, root, branch, keep, may_delete) {
        Ok(brought) => brought,
        Err(error) => BroughtIn::Failed {
            reason: error.to_string(),
        },
    }
}

fn forward(
    git: &Git,
    root: &Path,
    branch: &str,
    keep: Option<&str>,
    may_delete: bool,
) -> Result<BroughtIn, Box<dyn std::error::Error>> {
    let Some(theirs) = git.heard(root, branch)? else {
        return Ok(BroughtIn::UpToDate);
    };
    let head = git.head(root)?;
    if let Some(head) = &head {
        if *head == theirs {
            return Ok(BroughtIn::UpToDate);
        }
        match git.merge_base(root, head, &theirs)? {
            // GitHub has nothing this branch lacks.
            Some(base) if base == theirs => return Ok(BroughtIn::UpToDate),
            Some(base) if base == *head => {}
            _ => return Ok(BroughtIn::Diverged),
        }
    }
    if git.changed(root)? {
        return Ok(BroughtIn::Diverged);
    }
    let changes = match git.changes(root, head.as_deref(), &theirs) {
        Ok(changes) => changes,
        Err(git::Error::Refused(reason)) => return Ok(BroughtIn::Refused { reason }),
        Err(error) => return Err(error.into()),
    };
    if let Some(reason) = refusal(git, root, &changes) {
        return Ok(BroughtIn::Refused { reason });
    }
    let kept = |change: &Change| change.after.is_some() || !may_delete;
    if keep.is_some_and(|keep| {
        changes
            .iter()
            .any(|change| change.path == keep && kept(change))
    }) {
        return Ok(BroughtIn::Held);
    }
    let blob = |id: &Option<String>| -> Result<Option<Vec<u8>>, git::Error> {
        id.as_deref().map(|id| git.blob(root, id)).transpose()
    };
    let writes = changes
        .iter()
        .map(|change| {
            Ok(library::Write {
                path: change.path.clone(),
                was: blob(&change.before)?,
                bytes: blob(&change.after)?,
            })
        })
        .collect::<Result<Vec<_>, git::Error>>()?;
    library::apply(root, &writes)?;
    git.move_branch(root, branch, head.as_deref(), &theirs)?;
    Ok(BroughtIn::Updated { changes })
}
