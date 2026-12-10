use super::combine::{Plan, StoppedCombination, cannot_finish_combination};
use super::moves::{self, Move};
use super::validate::{incoming_changes, unreadable};
use super::{Halt, committed_file, refusing};
use crate::error::Error;
use crate::git::tree::Change;
use crate::git::{self, Git};
use crate::library::dictionary::DICTIONARY;
use crate::library::names;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;

#[derive(Serialize, Debug, PartialEq, Clone)]
pub(crate) struct Sides {
    pub(crate) path: String,
    pub(crate) base: Option<String>,
    pub(crate) ours: Option<String>,
    pub(crate) theirs: Option<String>,
}

#[derive(Serialize, Debug, PartialEq, Default)]
pub(crate) struct Texts {
    pub(crate) base: Option<String>,
    pub(crate) ours: Option<String>,
    pub(crate) theirs: Option<String>,
}

#[derive(Serialize, Debug, PartialEq)]
pub(crate) struct Divergence {
    pub(crate) changes: Vec<Sides>,
    pub(crate) texts: BTreeMap<String, Texts>,
    pub(crate) files: BTreeMap<String, Vec<String>>,
    pub(crate) names: Vec<String>,
    pub(crate) moves: Vec<Move>,
}

#[derive(Serialize, Debug)]
#[serde(tag = "result", rename_all = "camelCase")]
pub(crate) enum Described {
    UpToDate,
    Behind,
    Diverged {
        ours: String,
        theirs: String,
        host: String,
        divergence: Divergence,
    },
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

impl From<Halt> for Described {
    fn from(halt: Halt) -> Self {
        match halt {
            Halt::Refused(reason) => Self::Refused { reason },
            Halt::Failed(error) => Self::Failed {
                reason: error.to_string(),
            },
        }
    }
}

const NO_SHARED_BEGINNING: &str = "GitHub’s history and this library’s don’t share a beginning, \
     so Tir brings nothing in. Connect an empty repository, or clone this one as the library.";

fn host() -> String {
    fs::read_to_string("/proc/sys/kernel/hostname")
        .ok()
        .map(|name| name.trim().to_owned())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "this computer".into())
}

pub(crate) fn describe(git: &Git, root: &Path, branch: &str) -> Described {
    describe_here(git, root, branch).unwrap_or_else(Described::from)
}

fn describe_here(git: &Git, root: &Path, branch: &str) -> Result<Described, Halt> {
    if let Some(stopped) = StoppedCombination::read(git, root)? {
        if git.head(root)?.as_deref() != Some(stopped.plan.ours.as_str()) {
            return Err(cannot_finish_combination().into());
        }
        return Ok(Described::Unfinished { plan: stopped.plan });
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
            reason: NO_SHARED_BEGINNING.into(),
        });
    };
    if base == theirs {
        return Ok(Described::UpToDate);
    }
    if base == ours {
        return Ok(Described::Behind);
    }
    Parted { base, ours, theirs }.describe(git, root)
}

struct Parted {
    base: String,
    ours: String,
    theirs: String,
}

impl Parted {
    fn describe(self, git: &Git, root: &Path) -> Result<Described, Halt> {
        let mine = git
            .diff_changes(root, &self.base, &self.ours)
            .map_err(refusing)?;
        if let Some(change) = mine
            .iter()
            .find(|change| !names::is_recorded_path(&change.path))
        {
            return Ok(Described::Refused {
                reason: format!(
                    "This library’s history holds “{}”, which isn’t a Tir file, so Tir brings \
                     nothing in.",
                    change.path
                ),
            });
        }
        let theirs = incoming_changes(git, root, Some(&self.base), &self.theirs)?;
        let sides = sides(mine, theirs);
        let mut texts = BTreeMap::new();
        let mut files = BTreeMap::new();
        for folder in folders(&sides) {
            let project = names::manifest_path(folder);
            texts.insert(project.clone(), self.texts(git, root, &project)?);
            files.insert(folder.to_owned(), self.draft_names(git, root, folder)?);
        }
        if sides.get(DICTIONARY).is_some_and(changed_on_both) {
            texts.insert(DICTIONARY.into(), self.texts(git, root, DICTIONARY)?);
        }
        let names = self.top_names(git, root)?;
        let changes: Vec<_> = sides.into_values().collect();
        let moves = moves::of_divergence(&texts, &changes);
        Ok(Described::Diverged {
            ours: self.ours,
            theirs: self.theirs,
            host: host(),
            divergence: Divergence {
                changes,
                texts,
                files,
                names,
                moves,
            },
        })
    }

    fn texts(&self, git: &Git, root: &Path, path: &str) -> Result<Texts, Error> {
        Ok(Texts {
            base: committed_text(git, root, &self.base, path)?,
            ours: committed_text(git, root, &self.ours, path)?,
            theirs: committed_text(git, root, &self.theirs, path)?,
        })
    }

    fn draft_names(&self, git: &Git, root: &Path, folder: &str) -> Result<Vec<String>, git::Error> {
        let drafts = names::drafts_path(folder);
        let mut names = git.names_in(root, &self.ours, &drafts)?;
        names.extend(git.names_in(root, &self.theirs, &drafts)?);
        names.extend(names_on_disk(&root.join(&drafts)));
        names.sort();
        names.dedup();
        Ok(names)
    }

    fn top_names(&self, git: &Git, root: &Path) -> Result<Vec<String>, git::Error> {
        let mut names = git.top_names(root, &self.ours)?;
        names.extend(git.top_names(root, &self.theirs)?);
        names.extend(names_on_disk(root));
        names.retain(|name| !is_hidden(name));
        names.sort();
        names.dedup();
        Ok(names)
    }
}

fn sides(mine: Vec<Change>, theirs: Vec<Change>) -> BTreeMap<String, Sides> {
    let mut sides = BTreeMap::new();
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
    for change in theirs {
        let entry = sides.entry(change.path.clone()).or_insert_with(|| Sides {
            path: change.path.clone(),
            base: change.before.clone(),
            ours: change.before.clone(),
            theirs: None,
        });
        entry.theirs = change.after;
    }
    sides
}

fn folders(sides: &BTreeMap<String, Sides>) -> BTreeSet<&str> {
    sides
        .keys()
        .filter_map(|path| path.split_once('/').map(|(folder, _)| folder))
        .collect()
}

fn changed_on_both(side: &Sides) -> bool {
    side.ours != side.base && side.theirs != side.base
}

fn committed_text(
    git: &Git,
    root: &Path,
    commit: &str,
    path: &str,
) -> Result<Option<String>, Error> {
    committed_file(git, root, commit, path)?
        .map(|bytes| String::from_utf8(bytes).map_err(|_| Error::Other(unreadable(path))))
        .transpose()
}

fn names_on_disk(dir: &Path) -> impl Iterator<Item = String> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
}

fn is_hidden(name: &str) -> bool {
    name.starts_with('.')
}
