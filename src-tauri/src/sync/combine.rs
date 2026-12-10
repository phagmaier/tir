use super::validate::{check_combination, incoming_changes};
use super::{Halt, absent, committed_file, journal_kept};
use crate::error::Error;
use crate::files;
use crate::git::tree::Change;
use crate::git::{self, Git};
use crate::library::apply::{Application, Write, apply_application, prepare_application};
use crate::library::dictionary::DICTIONARY;
use crate::library::names;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const JOURNAL: &str = "tir-combine.json";

fn journal(root: &Path) -> PathBuf {
    root.join(".git").join(JOURNAL)
}

pub fn combining(root: &Path) -> bool {
    journal_kept(&journal(root))
}

#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
#[serde(untagged)]
pub enum Source {
    Side {
        side: Side,
        path: String,
        #[serde(default)]
        optional: bool,
    },
    Text {
        text: String,
    },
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
    pub source: Option<Source>,
}

#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
pub struct Plan {
    pub ours: String,
    pub theirs: String,
    pub writes: Vec<PlannedWrite>,
    #[serde(default)]
    pub notes: serde_json::Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refused: Option<String>,
}

impl Plan {
    fn commit(&self, side: Side) -> &str {
        match side {
            Side::Ours => &self.ours,
            Side::Theirs => &self.theirs,
        }
    }
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "result", rename_all = "camelCase")]
pub enum Combination {
    Combined { changes: Vec<Change> },
    Stale,
    Refused { reason: String },
    Failed { reason: String },
}

impl From<Halt> for Combination {
    fn from(halt: Halt) -> Self {
        match halt {
            Halt::Refused(reason) => Self::Refused { reason },
            Halt::Failed(error) => Self::Failed {
                reason: error.to_string(),
            },
        }
    }
}

#[derive(Deserialize, Serialize)]
pub(super) struct StoppedCombination {
    pub(super) plan: Plan,
    application: Option<Application>,
    commit: Option<String>,
}

pub(super) fn cannot_finish_combination() -> Error {
    Error::Other(
        "Tir cannot safely finish the interrupted combination. It kept the recovery file and \
         left backup paused."
            .into(),
    )
}

impl StoppedCombination {
    fn from_plan_only(plan: Plan) -> Self {
        Self {
            plan,
            application: None,
            commit: None,
        }
    }

    pub(super) fn read(git: &Git, root: &Path) -> Result<Option<Self>, Error> {
        let path = journal(root);
        let bytes = match fs::read(&path) {
            Ok(bytes) => bytes,
            Err(error) if absent(&error) => return Ok(None),
            Err(error) => return Err(error.into()),
        };
        let stopped = serde_json::from_slice::<Self>(&bytes)
            .or_else(|_| serde_json::from_slice::<Plan>(&bytes).map(Self::from_plan_only))
            .map_err(|_| cannot_finish_combination())?;
        if let Some(commit) = &stopped.commit
            && git.head(root)?.as_ref() == Some(commit)
        {
            fs::remove_file(&path)?;
            return Ok(None);
        }
        Ok(Some(stopped))
    }

    fn begin(git: &Git, root: &Path, plan: &Plan, writes: &[Write]) -> Result<Self, Halt> {
        let application = prepare_application(root, writes)?;
        if let Some(path) = git.ignored_write(root, writes)? {
            return Err(Halt::Refused(format!(
                "Git ignores “{path}”, so Tir cannot record all the combined files. Change the \
                 ignore rules to keep syncing."
            )));
        }
        let stopped = Self {
            plan: plan.clone(),
            application: Some(application),
            commit: None,
        };
        files::replace(&journal(root), &serde_json::to_vec(&stopped)?)?;
        Ok(stopped)
    }
}

pub fn combine(git: &Git, root: &Path, branch: &str, plan: &Plan) -> Combination {
    combine_with(git, root, branch, plan, |_| Ok(()))
}

pub(crate) fn combine_with(
    git: &Git,
    root: &Path,
    branch: &str,
    plan: &Plan,
    after: impl FnMut(usize) -> io::Result<()>,
) -> Combination {
    combine_here(git, root, branch, plan, after).unwrap_or_else(Combination::from)
}

fn combine_here(
    git: &Git,
    root: &Path,
    branch: &str,
    plan: &Plan,
    after: impl FnMut(usize) -> io::Result<()>,
) -> Result<Combination, Halt> {
    if let Some(reason) = &plan.refused {
        return Ok(Combination::Refused {
            reason: reason.clone(),
        });
    }
    let stopped = StoppedCombination::read(git, root)?;
    if !git::object_id(&plan.theirs)
        || stopped
            .as_ref()
            .is_some_and(|stopped| stopped.plan != *plan)
        || git.head(root)?.as_deref() != Some(plan.ours.as_str())
    {
        return Ok(Combination::Stale);
    }
    let Some(base) = parted_as_heard(git, root, branch, plan)? else {
        return Ok(Combination::Stale);
    };
    if stopped.is_none() && git.changed(root)? {
        return Ok(Combination::Stale);
    }
    incoming_changes(git, root, Some(&base), &plan.theirs)?;
    let writes = planned_writes(git, root, plan)?;
    check_combination(git, root, &plan.ours, &writes)?;
    let mut stopped = match stopped {
        Some(stopped) => stopped,
        None => StoppedCombination::begin(git, root, plan, &writes)?,
    };
    let application = stopped.application.get_or_insert_with(Application::default);
    apply_application(root, &writes, application, after)?;
    let combined = git.commit_both(root, &plan.ours, &plan.theirs, &writes)?;
    stopped.commit = Some(combined.commit.clone());
    files::replace(&journal(root), &serde_json::to_vec(&stopped)?)?;
    git.publish_combination(root, branch, &plan.ours, &combined.commit)?;
    let _ = fs::remove_file(journal(root));
    Ok(Combination::Combined {
        changes: combined.changes,
    })
}

fn parted_as_heard(
    git: &Git,
    root: &Path,
    branch: &str,
    plan: &Plan,
) -> Result<Option<String>, git::Error> {
    let heard = git.heard(root, branch)?;
    let heard_theirs = match &heard {
        Some(heard) => git.is_ancestor(root, &plan.theirs, heard)?,
        None => false,
    };
    let Some(base) = git.merge_base(root, &plan.ours, &plan.theirs)? else {
        return Ok(None);
    };
    Ok((heard_theirs && base != plan.ours && base != plan.theirs).then_some(base))
}

fn planned_writes(git: &Git, root: &Path, plan: &Plan) -> Result<Vec<Write>, Halt> {
    let mut writes = Vec::new();
    let mut destinations = BTreeSet::new();
    for write in &plan.writes {
        let path = write.path.as_str();
        if !names::is_recorded_path(path) {
            return Err(refused_path(path));
        }
        if !destinations.insert(path) {
            return Err(Halt::Refused(format!(
                "Tir’s plan writes “{path}” more than once, so it combined nothing."
            )));
        }
        let bytes = match &write.source {
            None => None,
            Some(Source::Text { text }) => {
                if !names::is_manifest(path) && path != DICTIONARY {
                    return Err(refused_path(path));
                }
                Some(text.clone().into_bytes())
            }
            Some(Source::Side {
                side,
                path: from,
                optional,
            }) => {
                if !names::is_recorded_path(from) {
                    return Err(refused_path(from));
                }
                match committed_file(git, root, plan.commit(*side), from)? {
                    Some(bytes) => Some(bytes),
                    None if *optional => continue,
                    None => {
                        return Err(Halt::Failed(Error::Other(format!(
                            "“{from}” is not in the history Tir planned from."
                        ))));
                    }
                }
            }
        };
        let ours = committed_file(git, root, &plan.ours, path)?;
        writes.extend(Write::changing(path.to_owned(), ours, bytes));
    }
    Ok(writes)
}

fn refused_path(path: &str) -> Halt {
    Halt::Refused(format!(
        "“{path}” is not a Tir file, so Tir combined nothing."
    ))
}
