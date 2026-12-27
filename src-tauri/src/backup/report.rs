use super::{State, Status};
use crate::git::Git;
use std::path::Path;

pub(super) type Publish = dyn Fn(&Status) + Send + Sync;

#[derive(Default)]
pub(super) struct Report {
    pub(super) status: Status,
    pub(super) changes_heard: u64,
    pub(super) changes_recorded: u64,
    pub(super) refused: Option<Refusal>,
}

impl Report {
    pub(super) fn changed(&mut self, publish: &Publish) {
        self.changes_heard += 1;
        if self.status.remote.is_some() && !self.status.pending {
            self.status.pending = true;
            self.status.version += 1;
            publish(&self.status);
        }
    }

    pub(super) fn update(&mut self, publish: &Publish, change: impl FnOnce(&mut Self)) {
        let was = self.status.clone();
        change(self);
        let status = &mut self.status;
        status.pending = status.remote.is_some() && self.changes_heard != self.changes_recorded;
        if !matches!(
            status.state,
            State::Paused | State::Behind | State::Diverged
        ) {
            status.incoming.clear();
            status.deleted.clear();
        }
        if status.state != State::Paused {
            status.refused = None;
        }
        if status.state != State::BackedUp {
            status.checking = false;
        }
        if *status != was {
            status.version += 1;
            if status.problem != was.problem
                && let Some(problem) = &status.problem
            {
                eprintln!("Tir's backup: {problem}");
            }
            publish(status);
        }
    }

    pub(super) fn pause(&mut self, refusal: Refusal) {
        self.status.state = State::Paused;
        self.status.refused = Some(refusal.reason.clone());
        self.refused = Some(refusal);
    }
}

pub(super) struct Refusal {
    pub(super) ours: String,
    pub(super) theirs: String,
    pub(super) reason: String,
}

impl Refusal {
    pub(super) fn reason_at(&self, tips: &Tips) -> Option<String> {
        let same = tips.ours.as_deref() == Some(self.ours.as_str())
            && tips.theirs.as_deref() == Some(self.theirs.as_str());
        same.then(|| self.reason.clone())
    }
}

#[derive(PartialEq)]
pub(super) struct Tips {
    pub(super) ours: Option<String>,
    pub(super) theirs: Option<String>,
}

impl Tips {
    pub(super) fn as_far_as_known(git: &Git, root: &Path, branch: &str) -> Tips {
        Tips {
            ours: git.head(root).ok().flatten(),
            theirs: git.heard(root, branch).ok().flatten(),
        }
    }
}
