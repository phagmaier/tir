//! In-app sync with the writer's other computer (brief, "Saving and
//! backup"; architecture, "Backup"). The page decides when to bring in
//! what GitHub has, since only it knows whether the draft on screen has
//! edits in hand; this side decides whether it is safe. Tir never merges
//! a draft's text: when GitHub is simply ahead, its files are written into
//! the library by the library's own write rules and the branch moves on to
//! GitHub's commit, as a fast-forward would. When both machines changed
//! the library, this side describes how (`describe`), the page plans the
//! combination file by file (`src/core/combine.ts`), and this side applies
//! the plan and records one commit with both histories as parents
//! (`combine`). Anything that is not Tir's, or that this version of Tir
//! cannot read, is refused whole.

use crate::files;
use crate::git::{self, Change, Git};
use crate::library;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::error::Error;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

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
) -> Result<BroughtIn, Box<dyn Error>> {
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

/// Where an unfinished combination keeps its plan, inside the repository:
/// if Tir stops part way, the next run finishes the same plan, so the same
/// divergence never gives a second copy of a clash.
const JOURNAL: &str = "tir-combine.json";

fn journal(root: &Path) -> PathBuf {
    root.join(".git").join(JOURNAL)
}

/// Whether a combination stopped part way: backup records nothing until it
/// is finished, as its files are half this machine's and half combined.
pub fn combining(root: &Path) -> bool {
    fs::symlink_metadata(journal(root)).is_ok()
}

/// A path either side changed since they parted, with its blob at the base
/// and on each side.
#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Sides {
    pub path: String,
    pub base: Option<String>,
    pub ours: Option<String>,
    pub theirs: Option<String>,
}

/// A small file's text at the base and on each side.
#[derive(Serialize, Debug, PartialEq, Default)]
pub struct Texts {
    pub base: Option<String>,
    pub ours: Option<String>,
    pub theirs: Option<String>,
}

/// How the two sides differ, for the page to plan from (`src/core/combine.ts`).
#[derive(Serialize, Debug, PartialEq)]
pub struct Divergence {
    pub changes: Vec<Sides>,
    pub texts: BTreeMap<String, Texts>,
    pub files: BTreeMap<String, Vec<String>>,
    pub names: Vec<String>,
}

/// How the histories stand, for the page.
#[derive(Serialize, Debug)]
#[serde(tag = "result", rename_all = "camelCase")]
pub enum Described {
    UpToDate,
    /// GitHub is simply ahead: bring it in (`fast_forward`).
    Behind,
    Diverged {
        ours: String,
        theirs: String,
        host: String,
        divergence: Divergence,
    },
    /// A combination stopped part way: its plan, to apply again.
    Unfinished {
        plan: Plan,
    },
    Refused {
        reason: String,
    },
    Failed {
        reason: String,
    },
}

/// Where a combined file comes from.
#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
#[serde(untagged)]
pub enum Source {
    /// A side's file, which may be absent when `optional`.
    Side {
        side: Side,
        path: String,
        #[serde(default)]
        optional: bool,
    },
    /// Text the page made: a combined project file or dictionary.
    Text { text: String },
}

#[derive(Serialize, Deserialize, Debug, PartialEq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub enum Side {
    Ours,
    Theirs,
}

#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
pub struct PlannedWrite {
    pub path: String,
    /// `None` deletes the path.
    pub source: Option<Source>,
}

/// What the page planned: the writes that turn this machine's library, at
/// commit `ours`, into the combined one with GitHub's `theirs`.
#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
pub struct Plan {
    pub ours: String,
    pub theirs: String,
    pub writes: Vec<PlannedWrite>,
    /// What the page tells the writer once it is applied; kept unread.
    #[serde(default)]
    pub notes: serde_json::Value,
    /// Why the page will not combine, if it will not: backup pauses.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refused: Option<String>,
}

/// What came of applying a plan, for the page.
#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "result", rename_all = "camelCase")]
pub enum Combination {
    /// The library holds both machines' work, recorded with both histories
    /// as parents: what changed from this machine's.
    Combined {
        changes: Vec<Change>,
    },
    /// The library or GitHub's history moved on since it was described.
    Stale,
    Refused {
        reason: String,
    },
    Failed {
        reason: String,
    },
}

/// This machine's name, for the copies it keeps: the kernel's hostname.
fn host() -> String {
    fs::read_to_string("/proc/sys/kernel/hostname")
        .ok()
        .map(|name| name.trim().to_owned())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "this computer".into())
}

/// Describes how this branch and GitHub's `branch`, as Tir last heard it,
/// differ since they parted, for the page to plan the combination; or the
/// plan of one that stopped part way. The caller holds the library's lock
/// and has recorded the library's changes, unless one stopped part way.
pub fn describe(git: &Git, root: &Path, branch: &str) -> Described {
    match describe_here(git, root, branch) {
        Ok(described) => described,
        Err(error) => Described::Failed {
            reason: error.to_string(),
        },
    }
}

fn describe_here(git: &Git, root: &Path, branch: &str) -> Result<Described, Box<dyn Error>> {
    if let Some(plan) = unfinished(git, root)? {
        return Ok(Described::Unfinished { plan });
    }
    let Some(theirs) = git.heard(root, branch)? else {
        return Ok(Described::UpToDate);
    };
    let Some(ours) = git.head(root)? else {
        return Ok(Described::Behind);
    };
    if ours == theirs {
        return Ok(Described::UpToDate);
    }
    let Some(base) = git.merge_base(root, &ours, &theirs)? else {
        return Ok(Described::Refused {
            reason: "GitHub’s history and this library’s don’t share a beginning, so Tir brings \
                     nothing in. Connect an empty repository, or clone this one as the library."
                .into(),
        });
    };
    if base == theirs {
        return Ok(Described::UpToDate);
    }
    if base == ours {
        return Ok(Described::Behind);
    }
    let mine = match git.changes(root, Some(&base), &ours) {
        Ok(changes) => changes,
        Err(git::Error::Refused(reason)) => return Ok(Described::Refused { reason }),
        Err(error) => return Err(error.into()),
    };
    if let Some(change) = mine
        .iter()
        .find(|change| change.path != ".gitignore" && !library::is_backup_path(&change.path))
    {
        return Ok(Described::Refused {
            reason: format!(
                "This library’s history holds “{}”, which isn’t a Tir file, so Tir brings nothing \
                 in.",
                change.path
            ),
        });
    }
    let theirs_changes = match git.changes(root, Some(&base), &theirs) {
        Ok(changes) => changes,
        Err(git::Error::Refused(reason)) => return Ok(Described::Refused { reason }),
        Err(error) => return Err(error.into()),
    };
    if let Some(reason) = refusal(git, root, &theirs_changes) {
        return Ok(Described::Refused { reason });
    }
    let mut sides: BTreeMap<String, Sides> = BTreeMap::new();
    for change in mine {
        sides.insert(
            change.path.clone(),
            Sides {
                path: change.path,
                base: change.before.clone(),
                ours: change.after,
                theirs: change.before,
            },
        );
    }
    for change in theirs_changes {
        let entry = sides.entry(change.path.clone()).or_insert_with(|| Sides {
            path: change.path.clone(),
            base: change.before.clone(),
            ours: change.before.clone(),
            theirs: None,
        });
        entry.theirs = change.after;
    }
    let text = |commit: &str, path: &str| -> Result<Option<String>, Box<dyn Error>> {
        let Some(id) = git.entry(root, commit, path)? else {
            return Ok(None);
        };
        String::from_utf8(git.blob(root, &id)?)
            .map(Some)
            .map_err(|_| unreadable(path).into())
    };
    let texts_of = |path: &str| -> Result<Texts, Box<dyn Error>> {
        Ok(Texts {
            base: text(&base, path)?,
            ours: text(&ours, path)?,
            theirs: text(&theirs, path)?,
        })
    };
    let mut texts = BTreeMap::new();
    let mut files = BTreeMap::new();
    let folders: BTreeSet<&str> = sides
        .keys()
        .filter_map(|path| path.split_once('/').map(|(folder, _)| folder))
        .collect();
    for folder in folders {
        let project = format!("{folder}/project.json");
        texts.insert(project.clone(), texts_of(&project)?);
        let drafts = format!("{folder}/drafts");
        let mut names = git.names(root, &ours, Some(&drafts))?;
        names.extend(git.names(root, &theirs, Some(&drafts))?);
        names.extend(on_disk(&root.join(&drafts)));
        names.sort();
        names.dedup();
        files.insert(folder.to_owned(), names);
    }
    if let Some(dictionary) = sides.get("dictionary.txt")
        && dictionary.ours != dictionary.base
        && dictionary.theirs != dictionary.base
    {
        texts.insert("dictionary.txt".into(), texts_of("dictionary.txt")?);
    }
    // Hidden entries, such as `.gitignore`, are never a project's folder.
    let mut names = git.names(root, &ours, None)?;
    names.extend(git.names(root, &theirs, None)?);
    names.extend(on_disk(root));
    names.retain(|name| !name.starts_with('.'));
    names.sort();
    names.dedup();
    Ok(Described::Diverged {
        ours,
        theirs,
        host: host(),
        divergence: Divergence {
            changes: sides.into_values().collect(),
            texts,
            files,
            names,
        },
    })
}

/// The entries of the folder `dir` on disk, none when it is not there.
fn on_disk(dir: &Path) -> impl Iterator<Item = String> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
}

/// The plan of a combination that stopped part way, while this branch is
/// still where it started; a plan the branch has moved on from is dropped.
fn unfinished(git: &Git, root: &Path) -> Result<Option<Plan>, Box<dyn Error>> {
    let path = journal(root);
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    };
    match serde_json::from_slice::<Plan>(&bytes) {
        Ok(plan) if git.head(root)?.as_deref() == Some(plan.ours.as_str()) => Ok(Some(plan)),
        _ => {
            fs::remove_file(&path)?;
            Ok(None)
        }
    }
}

/// Applies the page's `plan` (`src/core/combine.ts`) to the library while
/// it is as described: each file Tir's own, from a side's commit or a text
/// the page made, written by the library's rules, then one commit with
/// this branch's and GitHub's histories as parents, which pushes as a
/// fast-forward. The plan is kept until the commit is made, so a run that
/// stopped part way is finished by the next as it was planned. The caller
/// holds the library's lock.
pub fn combine(git: &Git, root: &Path, branch: &str, plan: &Plan) -> Combination {
    combine_with(git, root, branch, plan, |_| Ok(()))
}

/// `combine`, calling `after` once each file is written: a test stops it
/// part way there, as a crash would.
pub(crate) fn combine_with(
    git: &Git,
    root: &Path,
    branch: &str,
    plan: &Plan,
    after: impl FnMut(usize) -> io::Result<()>,
) -> Combination {
    match combine_here(git, root, branch, plan, after) {
        Ok(combined) => combined,
        Err(error) => Combination::Failed {
            reason: error.to_string(),
        },
    }
}

fn combine_here(
    git: &Git,
    root: &Path,
    branch: &str,
    plan: &Plan,
    after: impl FnMut(usize) -> io::Result<()>,
) -> Result<Combination, Box<dyn Error>> {
    if let Some(reason) = &plan.refused {
        return Ok(Combination::Refused {
            reason: reason.clone(),
        });
    }
    let resuming = match unfinished(git, root)? {
        Some(journaled) if journaled == *plan => true,
        Some(_) => return Ok(Combination::Stale),
        None => false,
    };
    if git.head(root)?.as_deref() != Some(plan.ours.as_str()) {
        return Ok(Combination::Stale);
    }
    // GitHub's commit as Tir heard it, or one before, with something this
    // branch lacks. A stopped plan that no longer is cannot be finished:
    // it is dropped, so backup records again, and planned afresh.
    let heard = git.heard(root, branch)?;
    let current = match &heard {
        Some(heard) => {
            git.is_ancestor(root, &plan.theirs, heard)?
                && !git.is_ancestor(root, &plan.theirs, &plan.ours)?
        }
        None => false,
    };
    if !current {
        if resuming {
            fs::remove_file(journal(root))?;
        }
        return Ok(Combination::Stale);
    }
    if !resuming && git.changed(root)? {
        return Ok(Combination::Stale);
    }
    let blob = |commit: &str, path: &str| -> Result<Option<Vec<u8>>, git::Error> {
        git.entry(root, commit, path)?
            .map(|id| git.blob(root, &id))
            .transpose()
    };
    let mut writes = Vec::new();
    for write in &plan.writes {
        let path = write.path.as_str();
        let ours_file = || path != ".gitignore" && !library::is_backup_path(path);
        if ours_file() {
            return Ok(refused_path(path));
        }
        let bytes = match &write.source {
            None => None,
            Some(Source::Text { text }) => {
                let format = if path.ends_with("/project.json") {
                    ("tir-project", PROJECT_VERSION)
                } else if path == "dictionary.txt" {
                    ("", 0)
                } else {
                    return Ok(refused_path(path));
                };
                if !format.0.is_empty()
                    && !matches!(readable(text.as_bytes(), format), Readable::Yes)
                {
                    return Ok(Combination::Refused {
                        reason: unreadable(path),
                    });
                }
                Some(text.clone().into_bytes())
            }
            Some(Source::Side {
                side,
                path: from,
                optional,
            }) => {
                if from != ".gitignore" && !library::is_backup_path(from) {
                    return Ok(refused_path(from));
                }
                let commit = match side {
                    Side::Ours => &plan.ours,
                    Side::Theirs => &plan.theirs,
                };
                match blob(commit, from)? {
                    Some(bytes) => Some(bytes),
                    None if *optional => continue,
                    None => {
                        return Ok(Combination::Failed {
                            reason: format!("“{from}” is not in the history Tir planned from."),
                        });
                    }
                }
            }
        };
        let ours = blob(&plan.ours, path)?;
        if bytes == ours {
            continue;
        }
        let was = if resuming {
            // Written before Tir stopped, or not yet.
            let disk = library::read_backup_file(root, path)?;
            if disk == bytes {
                continue;
            }
            if disk != ours {
                // Changed since: plan afresh from what is there now.
                fs::remove_file(journal(root))?;
                return Ok(Combination::Stale);
            }
            ours
        } else {
            ours
        };
        writes.push(library::Write {
            path: path.to_owned(),
            was,
            bytes,
        });
    }
    if !resuming {
        files::replace(&journal(root), &serde_json::to_vec(plan)?)?;
    }
    library::apply_with(root, &writes, after)?;
    let combined = git.commit_both(root, branch, &plan.ours, &plan.theirs)?;
    let _ = fs::remove_file(journal(root));
    Ok(Combination::Combined {
        changes: git.changes(root, Some(&plan.ours), &combined)?,
    })
}

fn refused_path(path: &str) -> Combination {
    Combination::Refused {
        reason: format!("“{path}” is not a Tir file, so Tir combined nothing."),
    }
}
