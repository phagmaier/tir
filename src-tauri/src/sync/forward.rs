use super::combine::combining;
use super::moves::{self, Move};
use super::validate::incoming_changes;
use super::{Halt, absent, journal_kept};
use crate::error::Error;
use crate::files;
use crate::git::tree::Change;
use crate::git::{self, Git};
use crate::library::apply::{Application, Write, apply_application, prepare_application};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "result", rename_all = "camelCase")]
pub(crate) enum BroughtIn {
    UpToDate,
    Updated {
        changes: Vec<Change>,
        moves: Vec<Move>,
    },
    Held,
    Diverged,
    Refused {
        reason: String,
    },
    Failed {
        reason: String,
    },
}

impl BroughtIn {
    fn failed(error: Error) -> Self {
        Self::Failed {
            reason: error.to_string(),
        }
    }
}

impl From<Halt> for BroughtIn {
    fn from(halt: Halt) -> Self {
        match halt {
            Halt::Refused(reason) => Self::Refused { reason },
            Halt::Failed(error) => Self::failed(error),
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum Keep {
    Nothing,
    Draft { path: String },
    DraftUnlessDeleted { path: String },
}

impl Keep {
    fn holds_back(&self, incoming: &Incoming) -> bool {
        let (draft, may_go) = match self {
            Keep::Nothing => return false,
            Keep::Draft { path } => (path, false),
            Keep::DraftUnlessDeleted { path } => (path, true),
        };
        incoming
            .changes
            .iter()
            .any(|change| change.path == *draft && !(may_go && change.after.is_none()))
            || incoming
                .moves
                .iter()
                .any(|moved| moved.from == *draft && moved.changed)
    }
}

pub(crate) fn fast_forward(git: &Git, root: &Path, branch: &str, keep: &Keep) -> BroughtIn {
    forward(git, root, branch, keep).unwrap_or_else(BroughtIn::from)
}

fn forward(git: &Git, root: &Path, branch: &str, keep: &Keep) -> Result<BroughtIn, Halt> {
    let Some(theirs) = git.heard(root, branch)? else {
        return Ok(BroughtIn::UpToDate);
    };
    let head = git.head(root)?;
    if let Some(head) = &head {
        if *head == theirs {
            return Ok(BroughtIn::UpToDate);
        }
        match git.merge_base(root, head, &theirs)? {
            Some(base) if base == theirs => return Ok(BroughtIn::UpToDate),
            Some(base) if base == *head => {}
            _ => return Ok(BroughtIn::Diverged),
        }
    }
    if git.changed(root)? {
        return Ok(BroughtIn::Diverged);
    }
    let incoming = Incoming::read(git, root, head.as_deref(), &theirs)?;
    if keep.holds_back(&incoming) {
        return Ok(BroughtIn::Held);
    }
    let writes = incoming.writes(git, root)?;
    let application = prepare_application(root, &writes)?;
    git.forward_position(root, branch, head.as_deref(), &theirs)?;
    let plan = ForwardPlan {
        branch: branch.to_owned(),
        from: head,
        to: theirs,
        application,
    };
    files::create_new(&forward_journal(root), &serde_json::to_vec(&plan)?)?;
    Ok(plan.apply(git, root, incoming, &writes)?)
}

struct Incoming {
    changes: Vec<Change>,
    moves: Vec<Move>,
}

impl Incoming {
    fn read(
        git: &Git,
        root: &Path,
        from: Option<&str>,
        to: &str,
    ) -> Result<Self, Halt<git::Error>> {
        let changes = incoming_changes(git, root, from, to)?;
        let moves = moves::of_fast_forward(git, root, from, to, &changes)?;
        Ok(Self { changes, moves })
    }

    fn writes(&self, git: &Git, root: &Path) -> Result<Vec<Write>, git::Error> {
        let blob = |id: &Option<String>| id.as_deref().map(|id| git.blob(root, id)).transpose();
        let mut writes = Vec::with_capacity(self.changes.len());
        for change in &self.changes {
            let was = blob(&change.before)?;
            let bytes = blob(&change.after)?;
            writes.extend(Write::changing(change.path.clone(), was, bytes));
        }
        Ok(writes)
    }
}

const FORWARD_JOURNAL: &str = "tir-forward.json";

pub(super) fn forward_journal(root: &Path) -> PathBuf {
    root.join(".git").join(FORWARD_JOURNAL)
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ForwardPlan {
    branch: String,
    from: Option<String>,
    to: String,
    application: Application,
}

impl ForwardPlan {
    fn apply(
        &self,
        git: &Git,
        root: &Path,
        incoming: Incoming,
        writes: &[Write],
    ) -> Result<BroughtIn, Error> {
        apply_application(root, writes, &self.application)?;
        git.move_branch(root, &self.branch, self.from.as_deref(), &self.to)?;
        fs::remove_file(forward_journal(root))?;
        let _ = files::sync_dir(&root.join(".git"));
        Ok(BroughtIn::Updated {
            changes: incoming.changes,
            moves: incoming.moves,
        })
    }
}

pub(crate) fn forwarding(root: &Path) -> bool {
    journal_kept(&forward_journal(root))
}

pub(crate) fn recover_forward(git: &Git, root: &Path) -> Option<BroughtIn> {
    recover_forward_here(git, root).unwrap_or_else(|error| Some(BroughtIn::failed(error)))
}

fn unreadable_forward_journal() -> Error {
    Error::Other(
        "Tir cannot read the unfinished incoming changes. \
        It has kept the plan and will not record a partly changed library."
            .into(),
    )
}

fn recover_forward_here(git: &Git, root: &Path) -> Result<Option<BroughtIn>, Error> {
    let path = forward_journal(root);
    match fs::symlink_metadata(&path) {
        Err(error) if absent(&error) => return Ok(None),
        Err(error) => return Err(error.into()),
        Ok(metadata) if !metadata.is_file() => return Err(unreadable_forward_journal()),
        Ok(_) => {}
    }
    let plan: ForwardPlan =
        serde_json::from_slice(&fs::read(&path)?).map_err(|_| unreadable_forward_journal())?;
    if !git::object_id(&plan.to)
        || plan
            .from
            .as_deref()
            .is_some_and(|from| !git::object_id(from))
    {
        return Err(unreadable_forward_journal());
    }
    if combining(root) || git.repository(root)? != git::Repository::Branch(plan.branch.clone()) {
        return Err(Error::Other(
            "Tir cannot finish bringing in changes while another git operation or branch is active."
                .into(),
        ));
    }
    git.forward_position(root, &plan.branch, plan.from.as_deref(), &plan.to)?;
    if let Some(from) = &plan.from
        && (from == &plan.to || !git.is_ancestor(root, from, &plan.to)?)
    {
        return Err(unreadable_forward_journal());
    }
    let incoming =
        Incoming::read(git, root, plan.from.as_deref(), &plan.to).map_err(Halt::failure)?;
    let writes = incoming.writes(git, root)?;
    plan.apply(git, root, incoming, &writes).map(Some)
}

#[cfg(test)]
mod tests {
    use super::Keep;

    const ON_SCREEN: &str = "Salt Line/drafts/First Draft.tir";

    fn read(json: &str) -> Keep {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn reads_what_to_keep_as_the_page_names_it() {
        assert!(matches!(read(r#"{"kind":"nothing"}"#), Keep::Nothing));
        assert!(matches!(
            read(r#"{"kind":"draft","path":"Salt Line/drafts/First Draft.tir"}"#),
            Keep::Draft { path } if path == ON_SCREEN
        ));
        assert!(matches!(
            read(r#"{"kind":"draftUnlessDeleted","path":"Salt Line/drafts/First Draft.tir"}"#),
            Keep::DraftUnlessDeleted { path } if path == ON_SCREEN
        ));
    }
}
