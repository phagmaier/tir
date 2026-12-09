use super::combine::combining;
use super::moves::{self, Move};
use super::validate::incoming_changes;
use super::{absent, journal_kept};
use crate::files;
use crate::git::tree::Change;
use crate::git::{self, Git};
use crate::library::apply::{Application, Write, apply_application, prepare_application};
use serde::{Deserialize, Serialize};
use std::error::Error;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "result", rename_all = "camelCase")]
pub enum BroughtIn {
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
    fn failed(error: Box<dyn Error>) -> Self {
        Self::Failed {
            reason: error.to_string(),
        }
    }
}

#[derive(Clone, Copy)]
pub enum Keep<'a> {
    Nothing,
    Draft(&'a str),
    DraftUnlessDeleted(&'a str),
}

impl Keep<'_> {
    fn holds_back(self, incoming: &Incoming) -> bool {
        let (draft, may_go) = match self {
            Keep::Nothing => return false,
            Keep::Draft(draft) => (draft, false),
            Keep::DraftUnlessDeleted(draft) => (draft, true),
        };
        incoming
            .changes
            .iter()
            .any(|change| change.path == draft && !(may_go && change.after.is_none()))
            || incoming
                .moves
                .iter()
                .any(|moved| moved.from == draft && moved.changed)
    }
}

pub fn fast_forward(git: &Git, root: &Path, branch: &str, keep: Keep<'_>) -> BroughtIn {
    fast_forward_with(git, root, branch, keep, |_| Ok(()))
}

pub(crate) fn fast_forward_with(
    git: &Git,
    root: &Path,
    branch: &str,
    keep: Keep<'_>,
    after: impl FnMut(usize) -> io::Result<()>,
) -> BroughtIn {
    if let Some(brought) = recover_forward(git, root) {
        return brought;
    }
    forward(git, root, branch, keep, after).unwrap_or_else(BroughtIn::failed)
}

fn forward(
    git: &Git,
    root: &Path,
    branch: &str,
    keep: Keep<'_>,
    after: impl FnMut(usize) -> io::Result<()>,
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
            Some(base) if base == theirs => return Ok(BroughtIn::UpToDate),
            Some(base) if base == *head => {}
            _ => return Ok(BroughtIn::Diverged),
        }
    }
    if git.changed(root)? {
        return Ok(BroughtIn::Diverged);
    }
    let incoming = match Incoming::read(git, root, head.as_deref(), &theirs)? {
        Ok(incoming) => incoming,
        Err(reason) => return Ok(BroughtIn::Refused { reason }),
    };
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
    plan.apply(git, root, incoming, &writes, after)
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
    ) -> Result<Result<Self, String>, git::Error> {
        let changes = match incoming_changes(git, root, from, to)? {
            Ok(changes) => changes,
            Err(reason) => return Ok(Err(reason)),
        };
        let moves = moves::of_fast_forward(git, root, from, to, &changes)?;
        Ok(Ok(Self { changes, moves }))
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

fn forward_journal(root: &Path) -> PathBuf {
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
        after: impl FnMut(usize) -> io::Result<()>,
    ) -> Result<BroughtIn, Box<dyn Error>> {
        apply_application(root, writes, &self.application, after)?;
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

fn unreadable_forward_journal() -> io::Error {
    io::Error::other(
        "Tir cannot read the unfinished incoming changes. \
        It has kept the plan and will not record a partly changed library.",
    )
}

fn recover_forward_here(git: &Git, root: &Path) -> Result<Option<BroughtIn>, Box<dyn Error>> {
    let path = forward_journal(root);
    match fs::symlink_metadata(&path) {
        Err(error) if absent(&error) => return Ok(None),
        Err(error) => return Err(error.into()),
        Ok(metadata) if !metadata.is_file() => return Err(unreadable_forward_journal().into()),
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
        return Err(unreadable_forward_journal().into());
    }
    if combining(root) || git.repository(root)? != git::Repository::Branch(plan.branch.clone()) {
        return Err(io::Error::other(
            "Tir cannot finish bringing in changes while another git operation or branch is active.",
        ).into());
    }
    git.forward_position(root, &plan.branch, plan.from.as_deref(), &plan.to)?;
    if let Some(from) = &plan.from
        && (from == &plan.to || !git.is_ancestor(root, from, &plan.to)?)
    {
        return Err(unreadable_forward_journal().into());
    }
    let incoming =
        Incoming::read(git, root, plan.from.as_deref(), &plan.to)?.map_err(io::Error::other)?;
    let writes = incoming.writes(git, root)?;
    plan.apply(git, root, incoming, &writes, |_| Ok(()))
        .map(Some)
}
