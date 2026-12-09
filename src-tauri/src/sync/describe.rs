use super::combine::{Plan, StoppedCombination, cannot_finish_combination};
use super::committed_file;
use super::moves::{self, Move};
use super::validate::{backup_path, incoming_changes, unreadable};
use crate::git::tree::Change;
use crate::git::{self, Git};
use crate::library::dictionary::DICTIONARY;
use crate::library::names;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use std::error::Error;
use std::fs;
use std::path::Path;

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Sides {
    pub path: String,
    pub base: Option<String>,
    pub ours: Option<String>,
    pub theirs: Option<String>,
}

#[derive(Serialize, Debug, PartialEq, Default)]
pub struct Texts {
    pub base: Option<String>,
    pub ours: Option<String>,
    pub theirs: Option<String>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Divergence {
    pub changes: Vec<Sides>,
    pub texts: BTreeMap<String, Texts>,
    pub files: BTreeMap<String, Vec<String>>,
    pub names: Vec<String>,
    pub moves: Vec<Move>,
}

#[derive(Serialize, Debug)]
#[serde(tag = "result", rename_all = "camelCase")]
pub enum Described {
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

const NO_SHARED_BEGINNING: &str = "GitHub’s history and this library’s don’t share a beginning, \
     so Tir brings nothing in. Connect an empty repository, or clone this one as the library.";

fn host() -> String {
    fs::read_to_string("/proc/sys/kernel/hostname")
        .ok()
        .map(|name| name.trim().to_owned())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "this computer".into())
}

pub fn describe(git: &Git, root: &Path, branch: &str) -> Described {
    describe_here(git, root, branch).unwrap_or_else(|error| Described::Failed {
        reason: error.to_string(),
    })
}

fn describe_here(git: &Git, root: &Path, branch: &str) -> Result<Described, Box<dyn Error>> {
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
    fn describe(self, git: &Git, root: &Path) -> Result<Described, Box<dyn Error>> {
        let mine = match git.diff_changes(root, &self.base, &self.ours) {
            Ok(changes) => changes,
            Err(git::Error::Refused(reason)) => return Ok(Described::Refused { reason }),
            Err(error) => return Err(error.into()),
        };
        if let Some(change) = mine.iter().find(|change| !backup_path(&change.path)) {
            return Ok(Described::Refused {
                reason: format!(
                    "This library’s history holds “{}”, which isn’t a Tir file, so Tir brings \
                     nothing in.",
                    change.path
                ),
            });
        }
        let theirs = match incoming_changes(git, root, Some(&self.base), &self.theirs)? {
            Ok(changes) => changes,
            Err(reason) => return Ok(Described::Refused { reason }),
        };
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

    fn texts(&self, git: &Git, root: &Path, path: &str) -> Result<Texts, Box<dyn Error>> {
        Ok(Texts {
            base: committed_text(git, root, &self.base, path)?,
            ours: committed_text(git, root, &self.ours, path)?,
            theirs: committed_text(git, root, &self.theirs, path)?,
        })
    }

    fn draft_names(&self, git: &Git, root: &Path, folder: &str) -> Result<Vec<String>, git::Error> {
        let drafts = names::drafts_path(folder);
        let mut names = git.names(root, &self.ours, Some(&drafts))?;
        names.extend(git.names(root, &self.theirs, Some(&drafts))?);
        names.extend(names_on_disk(&root.join(&drafts)));
        names.sort();
        names.dedup();
        Ok(names)
    }

    fn top_names(&self, git: &Git, root: &Path) -> Result<Vec<String>, git::Error> {
        let mut names = git.names(root, &self.ours, None)?;
        names.extend(git.names(root, &self.theirs, None)?);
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
) -> Result<Option<String>, Box<dyn Error>> {
    committed_file(git, root, commit, path)?
        .map(|bytes| String::from_utf8(bytes).map_err(|_| unreadable(path).into()))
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
