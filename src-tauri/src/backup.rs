//! Backup (brief, "Saving and backup"; architecture, "Backup"). The library
//! is a git repository, made one if it is not, and Tir records its changes
//! there as a commit once it has been quiet for a few minutes, and when Tir
//! closes, then pushes them to the connected repository on GitHub. Offline
//! is normal: commits wait, and Tir tries again by itself, waiting longer
//! each time. When GitHub is simply ahead, backup says so (`Behind`) and the
//! page brings the changes in when nothing on screen is at risk
//! (`Backup::bring_in`, `sync.rs`). When both have commits the other lacks
//! (`Diverged`), the page combines them file by file (`Backup::describe`,
//! `Backup::combine`). When GitHub holds what Tir will not bring in, Tir
//! pauses: it keeps recording here but pushes nothing until that is
//! mended, and it never merges a draft's text, rebases or forces. All of it runs on a thread of its own,
//! so neither git nor GitHub ever holds up the interface; the page hears
//! how backup stands as `tir://backup`. A missing git or a repository Tir
//! cannot use is reported there, never crashed on.

use crate::backup_open::{Destination, Staged};
use crate::git::transfer::Pushed;
use crate::git::tree::{Coverage, MissingDraft};
use crate::git::{self, Git, Operation, Repository};
use crate::github::{self, Anonymous, Seen};
use crate::sync::{self, BroughtIn};
use crate::{instance, library, settings};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock, Weak};
use std::thread;
use std::time::{Duration, Instant};

/// When backup acts.
#[derive(Clone, Copy, Debug)]
pub struct Timing {
    /// How long the library stays unchanged before Tir records its changes.
    pub quiet: Duration,
    /// How often Tir asks GitHub whether the other machine has pushed,
    /// while all is well.
    pub check: Duration,
    /// The first pause before trying again when a push or a check failed;
    /// each failure after doubles it, up to `most`.
    pub retry: Duration,
    pub most: Duration,
    /// How long a push or a check may take.
    pub network: Duration,
    /// The least time between checks the window's regaining focus asks for.
    pub glance: Duration,
    /// Time from the request to finish backup, not a fresh network budget
    /// after an earlier check. A check already under way can finish.
    pub closing: Duration,
}

pub const TIMING: Timing = Timing {
    quiet: Duration::from_secs(3 * 60),
    check: Duration::from_secs(5 * 60),
    retry: Duration::from_secs(30),
    most: Duration::from_secs(5 * 60),
    network: git::transfer::NETWORK,
    glance: Duration::from_secs(30),
    closing: Duration::from_secs(60),
};

/// Where backup stands with GitHub.
#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum State {
    /// No repository is connected: the library is recorded on this machine
    /// only.
    #[default]
    Off,
    /// GitHub has every commit, as Tir last heard, and its snapshot every
    /// draft its project records name.
    BackedUp,
    /// A push is under way.
    Pushing,
    /// GitHub could not be reached; Tir tries again by itself.
    Offline,
    /// GitHub refused or failed the push (`reason`); Tir tries again by
    /// itself.
    Failing,
    /// GitHub has commits this machine lacks, and this machine none GitHub
    /// lacks: the page brings them in (`Backup::bring_in`).
    Behind,
    /// Both GitHub and this machine have commits the other lacks: the page
    /// combines them (`Backup::describe`, `Backup::combine`).
    Diverged,
    /// GitHub has commits this machine lacks that Tir will not bring in, as
    /// `refused` says: Tir pushes nothing until that is mended.
    Paused,
}

/// How backup stands, for the page.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub state: State,
    /// The connected repository's address.
    pub remote: Option<String>,
    /// Commits GitHub does not have yet.
    pub waiting: u32,
    /// Saved changes awaiting their local commit.
    pub pending: bool,
    /// When Tir last saw GitHub's branch move, by its own push or a fetch,
    /// in milliseconds since 1970; when the newest commit GitHub has was
    /// made, if Tir has no record of that.
    pub backed_up: Option<f64>,
    /// Why the last push or check failed, while Tir tries again.
    pub reason: Option<String>,
    /// Why Tir cannot record the library's changes in git, if it cannot.
    pub problem: Option<String>,
    /// This destination last passed a privacy check.
    pub private: bool,
    /// While behind or paused, the drafts GitHub changed that this machine
    /// lacks, as `folder/drafts/file.tir`: the page keeps the one on screen
    /// while the writer is in it.
    pub incoming: Vec<String>,
    /// Of `incoming`, the drafts GitHub deleted.
    pub deleted: Vec<String>,
    /// While paused, why Tir will not bring GitHub's changes in, such as a
    /// file that is not Tir's.
    pub refused: Option<String>,
    /// Counts the statuses published, so the page can tell a status that
    /// reached it late from a newer one.
    pub version: u64,
}

/// What came of connecting a repository, for the connect dialog.
#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "result", rename_all = "camelCase")]
pub enum Checked {
    /// Backups go to the repository from now on.
    Connected,
    /// The address is no GitHub repository's.
    NotGitHub,
    /// GitHub could not be reached at all.
    Offline { reason: String },
    /// This machine's git login could not reach the repository.
    Unreachable { reason: String },
    /// Anyone can read the repository.
    Public,
    /// Whether anyone can read it could not be told.
    Unknown { reason: String },
    /// The repository holds commits the library lacks.
    Holds,
    /// The library cannot be backed up, and why.
    Problem { reason: String },
}

/// What backup needs.
pub struct Setup {
    pub git: Git,
    /// The library's folder, or why there is none.
    pub root: Result<PathBuf, String>,
    /// The folder Tir locked at launch as the library (`instance.rs`):
    /// backup records, pushes and connects nothing in another put at `root`
    /// while Tir runs.
    pub held: Option<library::Folder>,
    /// The library's command lock (`Library::busy`): a commit waits for a
    /// change under way, and a change for the commit.
    pub busy: Arc<Mutex<()>>,
    pub timing: Timing,
}

enum Event {
    /// The library may have changed.
    Changed,
    /// Back up now: record what changed, push, and answer how it stands.
    Now(Sender<Status>),
    /// Ask GitHub again after a pause, push if it has nothing this machine
    /// lacks, and answer how it stands.
    Resume(Sender<Status>),
    /// Connect the repository at the address: then record, ask it, and
    /// push. On backup's thread, so no push to the one it replaces is under
    /// way; the answer is why it could not, if it could not.
    Connect(String, Sender<Result<(), String>>),
    /// The window has regained focus: ask GitHub, unless Tir did a moment
    /// ago (`Timing::glance`).
    Glance,
    /// The library's branch moved by Tir's own hand, as bringing changes in
    /// moves it: record, and ask GitHub again.
    Check,
    /// Tir is closing: record what is left, push, and stop.
    Close(Sender<()>),
}

/// Whether backup's first check with GitHub since launch has finished, or
/// will never come, for the page to wait on before it opens a draft.
#[derive(Default)]
struct Latch {
    done: Mutex<bool>,
    ready: Condvar,
}

impl Latch {
    fn open(&self) {
        *lock(&self.done) = true;
        self.ready.notify_all();
    }

    fn wait(&self, within: Duration) {
        let done = lock(&self.done);
        let _ = self
            .ready
            .wait_timeout_while(done, within, |done| !*done)
            .unwrap_or_else(|poisoned| poisoned.into_inner());
    }
}

type Publish = dyn Fn(&Status) + Send + Sync;

struct Shutdown {
    requested: Instant,
    switching: bool,
}

/// Backup's thread, and how it stands.
pub struct Backup {
    events: Sender<Event>,
    report: Arc<Mutex<Report>>,
    // The worker owns the publisher, which can hold the app handle that
    // in turn owns Backup.
    publish: Weak<Publish>,
    closing: Arc<OnceLock<Shutdown>>,
    git: Git,
    root: Result<PathBuf, String>,
    held: Option<library::Folder>,
    busy: Arc<Mutex<()>>,
    anonymous: Arc<Anonymous>,
    /// One connect at a time: two checked side by side would each connect
    /// their repository, and push to it, in turn.
    connecting: Mutex<()>,
    switching: Mutex<Option<instance::Lock>>,
    launched: Arc<Latch>,
    #[cfg(test)]
    close_waiting: Option<Sender<()>>,
}

impl Backup {
    /// Starts backup's thread; `publish` hears each new status. `anonymous`
    /// asks what anyone without a login sees of a repository.
    pub fn start(
        setup: Setup,
        anonymous: Anonymous,
        publish: impl Fn(&Status) + Send + Sync + 'static,
    ) -> Self {
        let (events, received) = mpsc::channel();
        let report = Arc::new(Mutex::new(Report {
            status: Status::default(),
            changes: 0,
            recorded: 0,
            refused: None,
        }));
        let closing = Arc::new(OnceLock::new());
        let publish: Arc<Publish> = Arc::new(publish);
        let notify = Arc::downgrade(&publish);
        let (git, root, held, busy) = (
            setup.git.clone(),
            setup.root.clone(),
            setup.held,
            setup.busy.clone(),
        );
        let anonymous = Arc::new(anonymous);
        let launched = Arc::new(Latch::default());
        let worker = Worker {
            setup,
            launched: launched.clone(),
            asked: None,
            anonymous: anonymous.clone(),
            report: report.clone(),
            publish,
            closing: closing.clone(),
            due: None,
            next: None,
            failures: 0,
            failed_at: None,
        };
        thread::Builder::new()
            .name("backup".into())
            .spawn(move || worker.run(received))
            .expect("Tir could not start its backup thread");
        Backup {
            events,
            report,
            publish: notify,
            closing,
            git,
            root,
            held,
            busy,
            anonymous,
            connecting: Mutex::default(),
            switching: Mutex::default(),
            launched,
            #[cfg(test)]
            close_waiting: None,
        }
    }

    /// The library may have changed: its changes are recorded once it has
    /// been quiet for a while.
    pub fn changed(&self) {
        let mut report = lock(&self.report);
        if let Some(publish) = self.publish.upgrade()
            && self.events.send(Event::Changed).is_ok()
        {
            report.changed(&*publish);
        }
    }

    /// Records what changed and pushes it, without waiting for quiet; how
    /// backup stands then, or `None` once backup has stopped.
    pub fn now(&self) -> Option<Status> {
        self.ask(Event::Now)
    }

    /// Asks GitHub again after a pause, and pushes if it may; how backup
    /// stands then.
    pub fn resume(&self) -> Option<Status> {
        self.ask(Event::Resume)
    }

    /// The window has regained focus: Tir asks GitHub, unless it did a
    /// moment ago.
    pub fn glance(&self) {
        let _ = self.events.send(Event::Glance);
    }

    /// How backup stands once its first check with GitHub since launch has
    /// finished, or `within` has passed: the page brings in what GitHub has
    /// before it opens a draft, but never waits long on the network.
    pub fn launched(&self, within: Duration) -> Status {
        self.launched.wait(within);
        self.status()
    }

    /// Brings in what GitHub has when it is simply ahead (`sync.rs`), once
    /// the library's changes are recorded, while no library command runs.
    /// `keep` is the draft on screen, as `folder/drafts/file.tir`, when
    /// the page may not have it change: GitHub changing it holds all back,
    /// and so does GitHub deleting it unless `may_delete`.
    pub fn bring_in(&self, keep: Option<&str>, may_delete: bool) -> BroughtIn {
        let root = match here(&self.root, self.held) {
            Ok(root) => root,
            Err(reason) => return BroughtIn::Failed { reason },
        };
        let _library = lock(&self.busy);
        let brought = self.bring_in_here(&root, keep, may_delete);
        self.report_brought_in(&root, &brought);
        brought
    }

    /// Completes a prior inbound transaction at launch without waiting
    /// on the network. The page needs its original changes to reopen.
    pub fn recover_inbound(&self) -> Option<BroughtIn> {
        let root = self.root.as_ref().ok()?;
        let _library = lock(&self.busy);
        if !sync::forwarding(root) {
            return None;
        }
        let brought = match here(&self.root, self.held) {
            Ok(root) => sync::recover_forward(&self.git, &root)?,
            Err(reason) => BroughtIn::Failed { reason },
        };
        self.report_brought_in(root, &brought);
        Some(brought)
    }

    fn report_brought_in(&self, root: &Path, brought: &BroughtIn) {
        let Some(publish) = self.publish.upgrade() else {
            return;
        };
        let pending = sync::forwarding(root);
        let standing = if matches!(brought, BroughtIn::Updated { .. } | BroughtIn::UpToDate)
            && let Ok(Repository::Branch(branch)) = usable(&self.git, root)
        {
            self.git.standing(root, &branch).ok()
        } else {
            None
        };
        lock(&self.report).update(&*publish, |report| {
            let status = &mut report.status;
            match brought {
                BroughtIn::Refused { reason } => {
                    status.state = State::Paused;
                    status.refused = Some(reason.clone());
                }
                // Commits of its own now: the page combines them.
                BroughtIn::Diverged => status.state = State::Diverged,
                BroughtIn::Failed { reason } => {
                    if pending {
                        status.state = State::Behind;
                        status.waiting = 0;
                        status.backed_up = None;
                    }
                    status.reason = Some(reason.clone());
                }
                // GitHub's branch as Tir last heard it, which it has just
                // checked: the next check confirms the backup.
                _ if status.state == State::Behind
                    && standing
                        .as_ref()
                        .is_some_and(|standing| standing.behind == 0) =>
                {
                    let standing = standing.as_ref().expect("checked above");
                    status.state = State::BackedUp;
                    status.waiting = standing.waiting;
                    status.backed_up = standing.backed_up;
                    status.reason = None;
                }
                // Only `pending` may have changed, by recording.
                _ => {}
            }
        });
        if matches!(brought, BroughtIn::Updated { .. } | BroughtIn::UpToDate) {
            let _ = self.events.send(Event::Check);
        }
    }

    fn bring_in_here(&self, root: &Path, keep: Option<&str>, may_delete: bool) -> BroughtIn {
        if let Some(brought) = sync::recover_forward(&self.git, root) {
            return brought;
        }
        // What the library holds first, so nothing saved here is written over.
        let branch = match self.ready(root) {
            Ok(Some(branch)) => branch,
            Ok(None) => return BroughtIn::UpToDate,
            Err(reason) => return BroughtIn::Failed { reason },
        };
        // A combination stopped part way: it is finished first.
        if sync::combining(root) {
            return BroughtIn::Diverged;
        }
        sync::fast_forward(&self.git, root, &branch, keep, may_delete)
    }

    /// Describes how this machine's history and GitHub's differ, once the
    /// library's changes are recorded, for the page to plan their
    /// combination (`sync::describe`); or the plan of one that stopped
    /// part way, which is finished before anything is recorded.
    pub fn describe(&self) -> sync::Described {
        let root = match here(&self.root, self.held) {
            Ok(root) => root,
            Err(reason) => return sync::Described::Failed { reason },
        };
        let (described, ids) = {
            let _library = lock(&self.busy);
            if sync::forwarding(&root) {
                return sync::Described::Failed {
                    reason: INBOUND_UNFINISHED.into(),
                };
            }
            let branch = match self.ready(&root) {
                Ok(Some(branch)) => branch,
                Ok(None) => return sync::Described::UpToDate,
                Err(reason) => return sync::Described::Failed { reason },
            };
            let described = sync::describe(&self.git, &root, &branch);
            let ids = (
                self.git.head(&root).ok().flatten(),
                self.git.heard(&root, &branch).ok().flatten(),
            );
            (described, ids)
        };
        // Tir will not combine these: backup pauses with why, until either
        // history moves on.
        if let (sync::Described::Refused { reason }, (Some(ours), Some(theirs))) = (&described, ids)
            && let Some(publish) = self.publish.upgrade()
        {
            lock(&self.report).update(&*publish, |report| {
                report.status.state = State::Paused;
                report.status.refused = Some(reason.clone());
                report.refused = Some((ours, theirs, reason.clone()));
            });
        }
        described
    }

    /// Applies the page's `plan` for combining both machines' changes
    /// (`sync::combine`), then backs the result up. A plan the page refused
    /// pauses backup with its reason until either history moves on.
    pub fn combine(&self, plan: sync::Plan) -> sync::Combination {
        let root = match here(&self.root, self.held) {
            Ok(root) => root,
            Err(reason) => return sync::Combination::Failed { reason },
        };
        let combined = {
            let _library = lock(&self.busy);
            if sync::forwarding(&root) {
                return sync::Combination::Failed {
                    reason: INBOUND_UNFINISHED.into(),
                };
            }
            match usable(&self.git, &root) {
                Ok(Repository::Branch(branch)) => sync::combine(&self.git, &root, &branch, &plan),
                Ok(_) => sync::Combination::Stale,
                Err(reason) => sync::Combination::Failed { reason },
            }
        };
        let Some(publish) = self.publish.upgrade() else {
            return combined;
        };
        lock(&self.report).update(&*publish, |report| match &combined {
            sync::Combination::Refused { reason } => {
                report.status.state = State::Paused;
                report.status.refused = Some(reason.clone());
                report.refused = Some((plan.ours.clone(), plan.theirs.clone(), reason.clone()));
            }
            sync::Combination::Combined { .. } if report.status.state == State::Diverged => {
                // Nothing GitHub has is missing now: the next check pushes.
                report.status.state = State::BackedUp;
                report.status.incoming.clear();
            }
            _ => {}
        });
        if matches!(combined, sync::Combination::Combined { .. }) {
            let _ = self.events.send(Event::Check);
        }
        combined
    }

    /// The library's branch, once its changes are recorded, while it is
    /// connected to GitHub; `None` when it is not. Unless a combination
    /// stopped part way: its files stay as they are until it is finished.
    fn ready(&self, root: &Path) -> Result<Option<String>, String> {
        let branch = match usable(&self.git, root)? {
            Repository::Branch(branch) => branch,
            _ => return Ok(None),
        };
        match self.git.remote(root) {
            Ok(Some(url)) if github::parse(&url).is_some() => {}
            Ok(_) => return Ok(None),
            Err(error) => return Err(unreadable(&error)),
        }
        if sync::forwarding(root) || sync::combining(root) || untouched(root) {
            return Ok(Some(branch));
        }
        let seen = lock(&self.report).changes;
        prepare(&self.git, root)?;
        self.git.commit(root).map_err(|error| {
            failure("Tir could not record the library's changes in git.", &error)
        })?;
        let mut report = lock(&self.report);
        report.recorded = report.recorded.max(seen);
        Ok(Some(branch))
    }

    fn ask(&self, event: impl FnOnce(Sender<Status>) -> Event) -> Option<Status> {
        let (reply, answer) = mpsc::channel();
        self.events.send(event(reply)).ok()?;
        answer.recv().ok()
    }

    pub fn status(&self) -> Status {
        lock(&self.report).status.clone()
    }

    /// How much of the project `folder`, or of its draft `draft`, GitHub
    /// holds as Tir last heard: for the warning before it is deleted.
    pub fn coverage(&self, folder: &str, draft: Option<&str>) -> Coverage {
        let named = |name: &str| !name.is_empty() && !name.contains('/') && !name.starts_with('.');
        if !named(folder) || !draft.is_none_or(named) {
            return Coverage::Unknown;
        }
        let Ok(root) = here(&self.root, self.held) else {
            return Coverage::Unknown;
        };
        let branch = match usable(&self.git, &root) {
            Ok(Repository::Branch(branch)) => branch,
            Ok(Repository::None) => return Coverage::None,
            _ => return Coverage::Unknown,
        };
        match self.git.remote(&root) {
            Ok(Some(url)) if github::parse(&url).is_some() => {}
            Ok(None) => return Coverage::None,
            _ => return Coverage::Unknown,
        }
        let path = match draft {
            Some(draft) => format!("{folder}/drafts/{draft}"),
            None => format!("{folder}/"),
        };
        self.git
            .coverage(&root, &branch, &path)
            .unwrap_or(Coverage::Unknown)
    }

    /// Connects the repository at the address the writer `pasted`, if this
    /// machine's git login reaches it, only a login can read it, and it
    /// holds nothing the library lacks; backup then records and pushes.
    pub fn connect(&self, pasted: &str) -> Checked {
        let _one_at_a_time = lock(&self.connecting);
        let Some(address) = github::parse(pasted) else {
            return Checked::NotGitHub;
        };
        let root = match here(&self.root, self.held) {
            Ok(root) => root,
            Err(problem) => return Checked::Problem { reason: problem },
        };
        let url = address.url();
        let tips = match self.git.branch_tips(&root, &url, git::transfer::NETWORK) {
            Ok(tips) => tips,
            Err(error) if git::transfer::unreachable(&error) => {
                return Checked::Offline {
                    reason: sentence(&error),
                };
            }
            Err(git::Error::Missing) => {
                return Checked::Problem {
                    reason: failure("", &git::Error::Missing),
                };
            }
            Err(error) => {
                return Checked::Unreachable {
                    reason: sentence(&error),
                };
            }
        };
        match self.anonymous.sees(&root, &address, git::transfer::NETWORK) {
            Seen::Public => return Checked::Public,
            Seen::Unknown(reason) => return Checked::Unknown { reason },
            Seen::Nothing => {}
        }
        if !tips.is_empty() {
            let _library = lock(&self.busy);
            for tip in &tips {
                match self.git.holds(&root, tip) {
                    Ok(true) => {}
                    Ok(false) => return Checked::Holds,
                    Err(error) => {
                        return Checked::Problem {
                            reason: unreadable(&error),
                        };
                    }
                }
            }
            if let Err(reason) = usable(&self.git, &root).and_then(|_| owned(&root)) {
                return Checked::Problem { reason };
            }
        }
        let (reply, answer) = mpsc::channel();
        if self.events.send(Event::Connect(url, reply)).is_err() {
            return Checked::Problem {
                reason: "Tir is closing.".into(),
            };
        }
        match answer.recv() {
            Ok(Ok(())) => Checked::Connected,
            Ok(Err(reason)) => Checked::Problem { reason },
            Err(_) => Checked::Problem {
                reason: "Tir is closing.".into(),
            },
        }
    }

    pub fn open_existing(
        &self,
        config: &Path,
        pasted: &str,
        pick: impl FnOnce() -> Result<Option<PathBuf>, String>,
        confirm: impl FnOnce(&Path, &str) -> bool,
    ) -> Result<bool, String> {
        let _one_at_a_time = lock(&self.connecting);
        let address = github::parse(pasted).ok_or("Paste the address of a GitHub repository.")?;
        let current = here(&self.root, self.held)?;
        let Some(destination) = Destination::choose(&current, config, pick)? else {
            return Ok(false);
        };
        let mut stage = Staged::new(&destination)?;
        let root = stage.library()?;
        self.require_private(&root, &address)?;
        let git = stage.git(&self.git)?;
        let url = address.url();
        let could_not_open = |error| failure("Tir could not open the backup.", &error);
        git.prepare_backup(&root, &url).map_err(could_not_open)?;
        stage.checkpoint(None, None);
        let default = git.download_backup(&root).map_err(could_not_open)?;
        stage.checkpoint(Some(&default.name), None);
        if let Some(reason) =
            sync::validate_tree(&git, &root, &default.tip).map_err(could_not_open)?
        {
            return Err(reason);
        }
        let tracked = git.run(&root, &["ls-tree", "-r", "--name-only", "-z", &default.tip]);
        git.checkout_backup(&root, &default)
            .map_err(could_not_open)?;
        if let Ok(tracked) = tracked {
            stage.checkpoint(Some(&default.name), Some(&tracked));
        }
        owned(&root)?;
        crate::backup_open::check_project_folders(&root)?;
        if git.changed(&root).map_err(could_not_open)? {
            return Err("The destination cannot store the files in this backup as named.".into());
        }
        if !confirm(&destination.path, &url) {
            return Ok(false);
        }
        self.require_private(&stage.library()?, &address)?;
        let mut switching = lock(&self.switching);
        if self.closing.get().is_some() {
            return Err("Tir is closing.".into());
        }
        let _library = lock(&self.busy);
        here(&self.root, self.held)?;
        *switching = Some(stage.install(&destination, config)?);
        self.closing.get_or_init(|| Shutdown {
            requested: Instant::now(),
            switching: true,
        });
        Ok(true)
    }

    fn require_private(&self, root: &Path, address: &github::Address) -> Result<(), String> {
        match self.anonymous.sees(root, address, git::transfer::NETWORK) {
            Seen::Nothing => Ok(()),
            Seen::Public => {
                Err("This repository is public. Only private backups can be opened.".into())
            }
            Seen::Unknown(reason) => Err(format!(
                "Tir could not check that the repository is private: {reason}"
            )),
        }
    }

    pub fn write_settings(&self, dir: &Path, text: &str) -> Result<(), String> {
        let _switching = lock(&self.switching);
        if self.closing.get().is_some() {
            return Err("Tir is opening another library.".into());
        }
        settings::write(dir, text).map_err(|error| error.to_string())
    }

    /// Records what is left, pushes if it can, then stops backup and calls `done`.
    pub fn finish(&self, done: impl FnOnce()) {
        {
            let _switching = lock(&self.switching);
            self.closing.get_or_init(|| Shutdown {
                requested: Instant::now(),
                switching: false,
            });
        }
        let (finished, wait) = mpsc::channel();
        if self.events.send(Event::Close(finished)).is_ok() {
            #[cfg(test)]
            if let Some(waiting) = &self.close_waiting {
                let _ = waiting.send(());
            }
            let _ = wait.recv();
        }
        lock(&self.switching).take();
        done();
    }
}

const INBOUND_UNFINISHED: &str =
    "Tir must finish bringing in changes before recording the library again.";

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Change notifications do not wait for the network thread. Publish them
/// in the same order as sync results, so an older push cannot clear a save
/// made during it.
struct Report {
    status: Status,
    changes: u64,
    recorded: u64,
    /// The page would not combine this machine's commit with GitHub's, the
    /// first two, for the reason given: backup stays paused for it until
    /// either moves on.
    refused: Option<(String, String, String)>,
}

impl Report {
    fn changed(&mut self, publish: &Publish) {
        self.changes += 1;
        if self.status.remote.is_some() && !self.status.pending {
            self.status.pending = true;
            self.status.version += 1;
            publish(&self.status);
        }
    }

    fn update(&mut self, publish: &Publish, change: impl FnOnce(&mut Self)) {
        let was = self.status.clone();
        change(self);
        let status = &mut self.status;
        status.pending = status.remote.is_some() && self.changes != self.recorded;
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
}

struct Worker {
    setup: Setup,
    /// Opened once the first check since launch has finished.
    launched: Arc<Latch>,
    /// When Tir last asked GitHub.
    asked: Option<Instant>,
    anonymous: Arc<Anonymous>,
    report: Arc<Mutex<Report>>,
    publish: Arc<Publish>,
    closing: Arc<OnceLock<Shutdown>>,
    /// When to record the library's changes, if it may have changed.
    due: Option<Instant>,
    /// When to ask GitHub again, and push what waits.
    next: Option<Instant>,
    /// Pushes and checks that failed since the last that worked.
    failures: u32,
    /// When the latest sync failed, if it failed.
    failed_at: Option<Instant>,
}

impl Worker {
    fn run(mut self, events: Receiver<Event>) {
        self.look();
        if self.next.is_none() {
            self.launched.open();
        }
        loop {
            let wake = if self.closing.get().is_some() {
                None
            } else {
                [self.due, self.next].into_iter().flatten().min()
            };
            let event = match wake {
                Some(at) => events.recv_timeout(at.saturating_duration_since(Instant::now())),
                None => events.recv().map_err(|_| RecvTimeoutError::Disconnected),
            };
            match event {
                Ok(Event::Close(done)) => {
                    let shutdown = self.closing.get().expect("backup close requested");
                    if shutdown.switching {
                        self.launched.open();
                        let _ = done.send(());
                        return;
                    }
                    let requested = shutdown.requested;
                    let deadline = requested + self.setup.timing.closing;
                    self.record();
                    // An in-flight sync that failed during closing was the
                    // attempt. Keep any later commits for the next launch.
                    if self.failed_at.is_none_or(|failed| failed < requested)
                        && Instant::now() < deadline
                        && self.status().waiting > 0
                    {
                        self.check(false, Some(deadline));
                    }
                    self.launched.open();
                    let _ = done.send(());
                    return;
                }
                Err(RecvTimeoutError::Disconnected) => return,
                // The window is gone. Wait for Close, not queued requests
                // for more network work.
                _ if self.closing.get().is_some() => {}
                Ok(Event::Changed) => {
                    self.due = Some(Instant::now() + self.setup.timing.quiet);
                }
                Ok(Event::Now(reply)) => {
                    self.record();
                    self.check(false, None);
                    let _ = reply.send(self.status());
                }
                Ok(Event::Resume(reply)) => {
                    self.record();
                    self.check(true, None);
                    let _ = reply.send(self.status());
                }
                Ok(Event::Glance) => {
                    let recent = self
                        .asked
                        .is_some_and(|asked| asked.elapsed() < self.setup.timing.glance);
                    if !recent {
                        self.check(false, None);
                    }
                }
                Ok(Event::Check) => {
                    self.record();
                    self.check(false, None);
                }
                Ok(Event::Connect(url, reply)) => {
                    let connected = self.connect(&url);
                    let done = connected.is_ok();
                    let _ = reply.send(connected);
                    if done {
                        self.record();
                        self.check(true, None);
                    }
                }
                Err(RecvTimeoutError::Timeout) => {
                    let now = Instant::now();
                    if self.due.is_some_and(|due| due <= now) && self.record() {
                        self.check(false, None);
                    }
                    if self.next.is_some_and(|next| next <= now) {
                        self.check(false, None);
                    }
                }
            }
        }
    }

    fn status(&self) -> Status {
        lock(&self.report).status.clone()
    }

    /// The library's folder, while its path still reaches the folder Tir
    /// holds (`here`), or why not.
    fn library(&self) -> Result<PathBuf, String> {
        here(&self.setup.root, self.setup.held)
    }

    /// At launch: whether the library holds changes to record, made while
    /// Tir was closed or left by one that stopped, and whether Tir can; and
    /// a first check with GitHub, which pushes what waits.
    fn look(&mut self) {
        let root = match self.library() {
            Ok(root) if !untouched(&root) => root,
            // Nothing in the library yet: its first project or word is a
            // change.
            Ok(_) => return,
            Err(problem) => return self.update(|status| status.problem = Some(problem)),
        };
        let busy = self.setup.busy.clone();
        let _library = lock(&busy);
        if sync::forwarding(&root) || sync::combining(&root) {
            self.refresh_here(&root);
            return;
        }
        let looked = match self.repository(&root) {
            // Making the repository is the first change to record.
            Ok(Repository::None) => Ok(true),
            Ok(_) => owned(&root).and_then(|()| {
                self.setup
                    .git
                    .changed(&root)
                    .map_err(|error| unreadable(&error))
            }),
            Err(problem) => Err(problem),
        };
        // Changes to record, or a problem the writer may mend meanwhile:
        // either way, record after the quiet spell.
        let may_have_changed = !matches!(looked, Ok(false));
        if may_have_changed {
            self.due = Some(Instant::now() + self.setup.timing.quiet);
        }
        let problem = looked.err();
        lock(&self.report).update(&*self.publish, |report| {
            report.status.problem = problem;
            if may_have_changed {
                report.changes += 1;
            }
        });
        self.refresh_here(&root);
        if self.status().remote.is_some() {
            self.next = Some(Instant::now());
        }
    }

    /// Records the library's changes as a commit, making the library a
    /// repository first if need be, while no library command runs; whether
    /// a commit was made.
    fn record(&mut self) -> bool {
        self.due = None;
        let root = match &self.setup.root {
            Ok(root) => root.clone(),
            Err(problem) => {
                let problem = problem.clone();
                self.update(|status| status.problem = Some(problem));
                return false;
            }
        };
        let busy = self.setup.busy.clone();
        // Clear only notifications received before staging. A command
        // can save again as soon as the commit releases the library lock.
        let seen = lock(&self.report).changes;
        let recorded = {
            let _library = lock(&busy);
            match self.setup.held.map(|held| library::still_held(&root, held)) {
                Some(Err(error)) => Err(error.to_string()),
                _ if untouched(&root) || sync::combining(&root) || sync::forwarding(&root) => {
                    return false;
                }
                _ => self.commit(&root),
            }
        };
        if recorded.is_err() {
            // Whatever stopped it, such as a lock a git of the writer's
            // held, may be gone by then.
            self.due = Some(Instant::now() + self.setup.timing.quiet);
        }
        let made = recorded == Ok(true);
        let was = self.status().problem.is_some();
        let problem = recorded.err();
        let mended = was && problem.is_none();
        self.refresh(&root);
        lock(&self.report).update(&*self.publish, |report| {
            report.status.problem = problem;
            if report.status.problem.is_none() {
                report.recorded = seen;
            }
        });
        // Commits may have waited while Tir could not record: ask GitHub.
        if mended && self.status().state != State::Paused {
            self.next = Some(Instant::now());
        }
        made
    }

    /// Commits the library's changes; whether there were any.
    fn commit(&self, root: &Path) -> Result<bool, String> {
        let git = &self.setup.git;
        prepare(git, root)?;
        git.commit(root)
            .map(|message| message.is_some())
            .map_err(|error| failure("Tir could not record the library's changes in git.", &error))
    }

    /// What the library is to git, or why Tir cannot record its changes.
    fn repository(&self, root: &Path) -> Result<Repository, String> {
        usable(&self.setup.git, root)
    }

    /// Pushes to `url` from now on, a repository only a login can read, and
    /// asks it afresh: a pause or failure was the old one's.
    fn connect(&mut self, url: &str) -> Result<(), String> {
        let root = self.library()?;
        if !root.is_dir() {
            return Err("The library is not there.".into());
        }
        {
            let _library = lock(&self.setup.busy);
            if sync::forwarding(&root) || sync::combining(&root) {
                return Err(INBOUND_UNFINISHED.into());
            }
            prepare(&self.setup.git, &root)?;
            self.setup
                .git
                .connect(&root, url)
                .map_err(|error| failure("Tir could not connect the repository.", &error))?;
        }
        self.failures = 0;
        self.update(|status| {
            status.state = State::BackedUp;
            status.reason = None;
            status.private = false;
        });
        self.refresh(&root);
        Ok(())
    }

    /// Confirms the destination and its visibility before sending commits.
    /// The first since launch lets a page waiting on it go on.
    fn check(&mut self, resuming: bool, closing: Option<Instant>) {
        self.ask_github(resuming, closing);
        self.launched.open();
    }

    fn ask_github(&mut self, resuming: bool, closing: Option<Instant>) {
        self.next = None;
        let status = self.status();
        let paused = status.state == State::Paused;
        // A refusal may be mended on the other computer: Tir keeps asking.
        // Commits of this machine's own wait for the writer.
        if paused && !resuming && status.refused.is_none() {
            return;
        }
        let root = match self.library() {
            Ok(root) if root.is_dir() => root,
            Ok(_) => return,
            Err(problem) => return self.update(|status| status.problem = Some(problem)),
        };
        if sync::forwarding(&root) || sync::combining(&root) {
            self.refresh(&root);
            return;
        }
        let branch = match self.repository(&root) {
            Ok(Repository::Branch(branch)) => branch,
            Ok(_) => return,
            Err(problem) => {
                self.update(|status| status.problem = Some(problem));
                self.due
                    .get_or_insert(Instant::now() + self.setup.timing.retry);
                return;
            }
        };
        self.refresh(&root);
        let status = self.status();
        if status.remote.is_none() || status.problem.is_some() {
            return;
        }
        let deadline = match closing {
            Some(deadline) if Instant::now() < deadline => deadline,
            None if self.closing.get().is_none() => Instant::now() + self.setup.timing.network,
            _ => return,
        };
        self.asked = Some(Instant::now());
        let answer = self.sync(&root, &branch, deadline);
        self.failed_at = answer.is_err().then(Instant::now);
        // A failure before GitHub was heard keeps the pause; one after, such
        // as a push that failed once Tir found nothing new there, is backup's
        // like any other, and tried again.
        if let Err(error) = &answer
            && paused
            && self.status().state == State::Paused
        {
            let pause = retry_pause(&self.setup.timing, self.failures);
            self.failures = self.failures.saturating_add(1);
            self.next = Some(Instant::now() + pause);
            self.update(|status| status.reason = Some(sentence(error)));
            return;
        }
        self.heard(&root, answer);
    }

    fn sync(&mut self, root: &Path, branch: &str, deadline: Instant) -> Result<Pushed, git::Error> {
        let git = &self.setup.git;
        let url = git
            .remote(root)?
            .ok_or_else(|| git::Error::Refused("No repository is connected.".into()))?;
        let address = github::parse(&url).ok_or_else(|| {
            git::Error::Refused(
                "This address is not a GitHub repository. Use Change repository… to connect a private one."
                    .into(),
            )
        })?;
        git.verify_destination(root, &url)?;
        git.fetch(root, branch, remaining(deadline)?)?;
        let reason = match self.anonymous.sees(root, &address, remaining(deadline)?) {
            Seen::Nothing => None,
            Seen::Public => Some(
                "This repository is public. Make it private or connect a different repository."
                    .into(),
            ),
            Seen::Unknown(reason) => Some(format!(
                "Tir could not verify that the repository is private: {reason}"
            )),
        };
        self.update(|status| status.private = reason.is_none());
        if let Some(reason) = reason {
            return Err(git::Error::Refused(reason));
        }
        let standing = {
            let _library = lock(&self.setup.busy);
            if sync::forwarding(root) || sync::combining(root) {
                return Ok(Pushed::Behind);
            }
            git.standing(root, branch)?
        };
        if standing.behind > 0 {
            return Ok(Pushed::Behind);
        }
        if standing.waiting > 0 {
            self.setup.git.verify_destination(root, &url)?;
            {
                let _library = lock(&self.setup.busy);
                if self
                    .closing
                    .get()
                    .is_some_and(|shutdown| shutdown.switching)
                {
                    return Ok(Pushed::Done);
                }
                if sync::forwarding(root) || sync::combining(root) {
                    return Ok(Pushed::Behind);
                }
                self.update(|status| status.state = State::Pushing);
            }
            if self.setup.git.push(root, branch, remaining(deadline)?)? == Pushed::Behind {
                return Ok(Pushed::Behind);
            }
        }
        // GitHub taking the commits does not make them a whole backup:
        // check that its snapshot holds every draft its projects name.
        let missing = self.setup.git.missing_drafts(root, branch)?;
        if let Some(reason) = incomplete(&missing) {
            // Record again in a while, as the writer may let the drafts in.
            self.due
                .get_or_insert(Instant::now() + self.setup.timing.quiet);
            return Err(git::Error::Failed {
                code: None,
                message: reason,
            });
        }
        Ok(Pushed::Done)
    }

    /// Takes in what GitHub answered, and when to ask it next.
    fn heard(&mut self, root: &Path, answer: Result<Pushed, git::Error>) {
        self.refresh(root);
        if sync::forwarding(root) || sync::combining(root) {
            return;
        }
        let now = Instant::now();
        match answer {
            Ok(Pushed::Done) => {
                self.failures = 0;
                self.next = Some(now + self.setup.timing.check);
                self.update_if_settled(root, |status| {
                    status.state = State::BackedUp;
                    status.reason = None;
                });
            }
            Ok(Pushed::Behind) => {
                self.failures = 0;
                let git = &self.setup.git;
                let Ok(Repository::Branch(branch)) = self.repository(root) else {
                    self.next = Some(now + self.setup.timing.check);
                    return;
                };
                let standing = git.standing(root, &branch).ok();
                let ids = (
                    git.head(root).ok().flatten(),
                    git.heard(root, &branch).ok().flatten(),
                );
                // The push found GitHub moved on since Tir last heard it:
                // the next check hears how.
                if standing
                    .as_ref()
                    .is_some_and(|standing| standing.behind == 0)
                {
                    self.next = Some(now + self.setup.timing.retry);
                    return;
                }
                let only_behind = standing.is_some_and(|standing| standing.waiting == 0);
                let refused = refusal(git, root, &branch).or_else(|| {
                    let report = lock(&self.report);
                    match (&report.refused, &ids) {
                        (Some((ours, theirs, reason)), (Some(head), Some(heard)))
                            if ours == head && theirs == heard =>
                        {
                            Some(reason.clone())
                        }
                        _ => None,
                    }
                });
                let incoming = git.incoming(root, &branch).unwrap_or_default();
                let deleted = git.gone(root, &branch).unwrap_or_default();
                // Tir keeps asking: the other computer may push more, or
                // mend what Tir refused.
                self.next = Some(now + self.setup.timing.check);
                // Full-tree checks are read-only but may take a while.
                // Don't block saves for them or publish an older result.
                let _library = lock(&self.setup.busy);
                if sync::forwarding(root)
                    || sync::combining(root)
                    || ids
                        != (
                            git.head(root).ok().flatten(),
                            git.heard(root, &branch).ok().flatten(),
                        )
                {
                    self.next = Some(now + self.setup.timing.retry);
                    return;
                }
                self.update(|status| {
                    status.state = match (&refused, only_behind) {
                        (Some(_), _) => State::Paused,
                        (None, true) => State::Behind,
                        (None, false) => State::Diverged,
                    };
                    status.reason = None;
                    status.incoming = incoming;
                    status.deleted = deleted;
                    status.refused = refused;
                });
            }
            Err(error) => {
                let pause = retry_pause(&self.setup.timing, self.failures);
                self.failures = self.failures.saturating_add(1);
                self.next = Some(now + pause);
                let offline = git::transfer::unreachable(&error);
                let reason = sentence(&error);
                self.update_if_settled(root, |status| {
                    status.state = if offline {
                        State::Offline
                    } else {
                        State::Failing
                    };
                    status.reason = Some(reason);
                });
            }
        }
    }

    /// Reads the repository's display address and its last-known branch state.
    fn refresh(&mut self, root: &Path) {
        let busy = self.setup.busy.clone();
        let _library = lock(&busy);
        self.refresh_here(root);
    }

    fn refresh_here(&self, root: &Path) {
        let git = &self.setup.git;
        let remote = git.remote(root).ok().flatten().map(|url| {
            github::parse(&url)
                .map_or_else(|| "Unverified repository".into(), |address| address.url())
        });
        let forwarding = sync::forwarding(root);
        let combining = sync::combining(root);
        let standing = if remote.is_some()
            && !forwarding
            && !combining
            && let Ok(Repository::Branch(branch)) = self.repository(root)
        {
            git.standing(root, &branch).ok()
        } else {
            None
        };
        let waiting = standing.as_ref().map_or(0, |standing| standing.waiting);
        self.update(|status| {
            if forwarding {
                status.state = State::Behind;
            } else if combining {
                status.state = State::Diverged;
            } else if remote.is_none() {
                status.state = State::Off;
                status.reason = None;
            } else if status.state == State::Off {
                status.state = State::BackedUp;
            }
            if status.remote != remote {
                status.private = false;
            }
            status.remote = remote;
            status.waiting = waiting;
            status.backed_up = standing.and_then(|standing| standing.backed_up);
        });
    }

    fn update_if_settled(&self, root: &Path, change: impl FnOnce(&mut Status)) {
        let _library = lock(&self.setup.busy);
        if !sync::forwarding(root) && !sync::combining(root) {
            self.update(change);
        }
    }

    /// Changes the status, and publishes it if it changed.
    fn update(&self, change: impl FnOnce(&mut Status)) {
        lock(&self.report).update(&*self.publish, |report| change(&mut report.status));
    }
}

/// Why Tir will not bring in what GitHub's `branch` changed since it and
/// this branch parted, as Tir last heard it (`sync::refusal`), if it will
/// not. A question git cannot answer refuses nothing here: bringing the
/// changes in asks again.
fn refusal(git: &Git, root: &Path, branch: &str) -> Option<String> {
    let theirs = git.heard(root, branch).ok()??;
    let base = match git.head(root).ok()? {
        Some(head) => {
            let base = git.merge_base(root, &head, &theirs).ok()??;
            if base == theirs {
                return None;
            }
            Some(base)
        }
        None => None,
    };
    match git.changes_since(root, base.as_deref(), &theirs) {
        Ok(changes) => sync::refusal(&changes)
            .or_else(|| sync::validate_tree(git, root, &theirs).ok().flatten()),
        Err(git::Error::Refused(reason)) => Some(reason),
        Err(_) => None,
    }
}

/// How long to wait before trying again after `failures` failures in a row
/// before this one: `retry`, doubled for each, up to `most`.
fn retry_pause(timing: &Timing, failures: u32) -> Duration {
    timing
        .retry
        .saturating_mul(2u32.saturating_pow(failures))
        .min(timing.most)
}

fn remaining(deadline: Instant) -> Result<Duration, git::Error> {
    deadline
        .checked_duration_since(Instant::now())
        .ok_or(git::Error::TimedOut)
}

/// Why GitHub's snapshot is no whole backup, when it lacks the `missing`
/// drafts its project records name.
fn incomplete(missing: &[MissingDraft]) -> Option<String> {
    let (first, rest) = missing.split_first()?;
    let path = &first.path;
    Some(if rest.is_empty() {
        format!(
            "GitHub's copy of “{}” lacks its draft “{}” ({path}), so that draft could not be \
             restored from GitHub. Make sure the library's .gitignore does not leave it out.",
            first.project, first.draft
        )
    } else {
        format!(
            "GitHub's copy lacks {} drafts their projects name, among them “{}” of “{}” \
             ({path}), so they could not be restored from GitHub. Make sure the library's \
             .gitignore does not leave them out.",
            missing.len(),
            first.draft,
            first.project
        )
    })
}

/// The library's folder `root`, while its path still reaches `held`, the
/// folder Tir locked at launch (`library::still_held`), or why not.
fn here(root: &Result<PathBuf, String>, held: Option<library::Folder>) -> Result<PathBuf, String> {
    let root = root.clone()?;
    if let Some(held) = held {
        library::still_held(&root, held).map_err(|error| error.to_string())?;
    }
    Ok(root)
}

/// What the library is to git, or why Tir cannot record its changes.
fn usable(git: &Git, root: &Path) -> Result<Repository, String> {
    match git.repository(root) {
        Ok(Repository::Detached) => Err(
            "The library's git repository is not on a branch (its HEAD is detached), so Tir \
             records nothing. Check out its branch in a terminal."
                .into(),
        ),
        Ok(Repository::Busy(operation)) => Err(format!(
            "A git {} is under way in the library, so Tir records nothing until it \
             is finished in a terminal.",
            operation_name(operation)
        )),
        Ok(Repository::Conflicted) => Err(
            "The library's git repository holds unresolved conflicts, so Tir records nothing \
             until they are resolved in a terminal."
                .into(),
        ),
        Ok(repository) => Ok(repository),
        Err(error) => Err(unreadable(&error)),
    }
}

fn operation_name(operation: Operation) -> &'static str {
    match operation {
        Operation::Merge => "merge",
        Operation::SquashMerge => "squash merge",
        Operation::Rebase => "rebase",
        Operation::CherryPick => "cherry-pick",
        Operation::Revert => "revert",
    }
}

/// Whether the library holds nothing yet, or is not there: Tir makes its
/// folder at launch to lock it (`instance.rs`) but makes it a repository
/// only with its first project or word, so a backup can still be cloned
/// into it. Hidden entries, such as a project's making left part way, do
/// not count; a repository does.
fn untouched(root: &Path) -> bool {
    let Ok(mut entries) = fs::read_dir(root) else {
        return !root.is_dir();
    };
    entries.all(|entry| {
        entry.is_ok_and(|entry| {
            let name = entry.file_name();
            name != ".git" && name.as_encoded_bytes().starts_with(b".")
        })
    })
}

/// Whether the library holds nothing but Tir's projects and files, or why
/// Tir will not record it: never a folder such as the home folder, even
/// one already a repository of the writer's.
fn owned(root: &Path) -> Result<(), String> {
    match library::listing::foreign_entry(root) {
        Ok(None) => Ok(()),
        Ok(Some(name)) => Err(format!(
            "Tir backs up only a library of its own, and “{name}” in {} is none of Tir's \
             projects. Move it out of the library and Tir will start backing up.",
            root.display()
        )),
        Err(error) => Err(format!("Tir could not read the library ({error}).")),
    }
}

/// Makes the library a repository if it is none yet, with Tir's
/// `.gitignore` unless it has one; or why Tir cannot record its changes.
fn prepare(git: &Git, root: &Path) -> Result<(), String> {
    let repository = usable(git, root)?;
    owned(root)?;
    match repository {
        Repository::None => git.init(root),
        _ => git.ignore(root),
    }
    .map_err(|error| failure("Tir could not make the library a git repository.", &error))
}

/// Why the library's repository could not be read.
fn unreadable(error: &crate::git::Error) -> String {
    failure("Tir could not read the library's git repository.", error)
}

/// What failed, `what`, and why, `error`; no git at all is a reason of its
/// own, and so is a refusal, which says itself what Tir would not do.
fn failure(what: &str, error: &crate::git::Error) -> String {
    match error {
        crate::git::Error::Missing => {
            "Tir could not find git on this machine, so it cannot back up the library.".into()
        }
        crate::git::Error::Refused(_) => sentence(error),
        _ => format!("{what} {}", sentence(error)),
    }
}

/// `error` as a sentence of a message: from a capital, with a full stop.
fn sentence(error: &crate::git::Error) -> String {
    let text = error.to_string();
    let mut chars = text.chars();
    let mut sentence: String = match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => return text,
    };
    if !sentence.ends_with(['.', '!', '?', '…']) {
        sentence.push('.');
    }
    sentence
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::ignore::IGNORE;
    use crate::git::transfer::NETWORK;
    use crate::git::{BRANCH, REMOTE};
    use crate::test_support::{
        TempDir, committed, draft_fixture as draft_text, elsewhere, library_in, missing,
        project_fixture as project_text, sandboxed, subjects, wrapped,
    };
    use std::fs;

    const BACKUP_URL: &str = "https://github.com/mara/screenplays.git";

    /// Timing for tests: `quiet` as given, quick retries, and no check
    /// with GitHub but the one at launch.
    fn timing(quiet: Duration) -> Timing {
        Timing {
            quiet,
            check: Duration::from_secs(3600),
            retry: Duration::from_millis(100),
            most: Duration::from_millis(200),
            network: Duration::from_secs(20),
            glance: Duration::from_millis(300),
            closing: Duration::from_secs(20),
        }
    }

    /// What anyone sees, in the sandbox of `dir`: the repositories its
    /// `gitconfig-anonymous` points GitHub's HTTPS addresses at.
    fn anonymous(dir: &TempDir) -> Anonymous {
        Anonymous::Sandboxed(Git::sandboxed(dir.0.join("gitconfig-anonymous")))
    }

    /// A sandbox standing for GitHub: this machine's login reaches the
    /// repositories in `dir/remotes`, anyone those in `dir/public`. Makes
    /// `mara/NAME.git` for each of `names`, empty, and public when `public`
    /// says so.
    fn github_with(dir: &TempDir, names: &[(&str, bool)]) {
        let remotes = dir.0.join("remotes/mara");
        let public = dir.0.join("public/mara");
        fs::create_dir_all(&remotes).unwrap();
        fs::create_dir_all(&public).unwrap();
        for (name, open) in names {
            let bare = format!("{name}.git");
            elsewhere(
                dir,
                &remotes,
                &["init", "-q", "--bare", "--initial-branch", BRANCH, &bare],
            );
            if *open {
                std::os::unix::fs::symlink(remotes.join(&bare), public.join(&bare)).unwrap();
            }
        }
        fs::write(
            dir.0.join("gitconfig"),
            format!(
                "[url \"{}/\"]\n\tinsteadOf = git@github.com:\n\tinsteadOf = https://github.com/\n",
                dir.0.join("remotes").display()
            ),
        )
        .unwrap();
        fs::write(
            dir.0.join("gitconfig-anonymous"),
            format!(
                "[url \"{}/\"]\n\tinsteadOf = https://github.com/\n",
                dir.0.join("public").display()
            ),
        )
        .unwrap();
    }

    /// Install a transport fixture in the trial's trusted config, never
    /// in the library's repository.
    fn receive_pack(dir: &TempDir, command: Option<&str>) {
        transport(dir, "remote.origin.receivepack", command);
    }

    fn upload_pack(dir: &TempDir, command: &str) {
        transport(dir, "remote.origin.uploadpack", Some(command));
    }

    fn transport(dir: &TempDir, key: &str, command: Option<&str>) {
        let file = dir.0.join("gitconfig");
        let mut args = vec!["config", "--file", file.to_str().unwrap()];
        if command.is_none() {
            args.push("--unset");
        }
        args.push(key);
        args.extend(command);
        elsewhere(dir, &dir.0, &args);
    }

    #[test]
    fn connects_a_private_empty_repository_and_backs_up_to_it() {
        let dir = TempDir::new();
        github_with(&dir, &[("screenplays", false)]);
        let (git, root) = recorded(&dir);
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        assert_eq!(backup.status().state, State::Off);
        assert_eq!(
            backup.connect("  https://github.com/mara/screenplays\n"),
            Checked::Connected
        );
        assert_eq!(
            git.remote(&root).unwrap().as_deref(),
            Some("https://github.com/mara/screenplays.git")
        );
        let bare = dir.0.join("remotes/mara/screenplays.git");
        wait_until("the first backup", || on_github(&dir, &bare) == 1);
        wait_until("the status", || backup.status().state == State::BackedUp);
        assert!(backup.status().private);
        backup.finish(|| {});
    }

    #[test]
    fn connects_a_library_not_yet_a_repository() {
        let dir = TempDir::new();
        github_with(&dir, &[("screenplays", false)]);
        // Its first project, made before its first quiet spell has passed.
        let (root, backup, _) = start(&dir, sandboxed(&dir), TIMING);
        assert!(!root.join(".git").exists());
        assert_eq!(
            backup.connect("git@github.com:mara/screenplays.git"),
            Checked::Connected
        );
        assert_eq!(
            fs::read_to_string(root.join(".gitignore")).unwrap(),
            git::ignore::IGNORE
        );
        let bare = dir.0.join("remotes/mara/screenplays.git");
        wait_until("the first backup", || on_github(&dir, &bare) == 1);
        wait_until("the status", || backup.status().state == State::BackedUp);
        backup.finish(|| {});
    }

    #[test]
    fn warns_of_a_public_repository_and_connects_nothing() {
        let dir = TempDir::new();
        github_with(&dir, &[("screenplays", true)]);
        let (git, root) = recorded(&dir);
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        assert_eq!(
            backup.connect("git@github.com:mara/screenplays.git"),
            Checked::Public
        );
        assert_eq!(git.remote(&root).unwrap(), None);
        assert_eq!(backup.status().state, State::Off);
        backup.finish(|| {});
    }

    #[test]
    fn never_pushes_to_a_public_or_redirected_origin() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        let public = dir.0.join("public/mara/screenplays.git");
        std::os::unix::fs::symlink(&bare, &public).unwrap();
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        wait_until("the private repository warning", || {
            backup.status().state == State::Failing
        });
        let status = backup.now().unwrap();
        assert!(status.reason.unwrap().contains("public"));
        assert_eq!(on_github(&dir, &bare), 0);
        fs::remove_file(public).unwrap();

        let other = crate::test_support::github(&dir);
        git.run(
            &root,
            &["config", "remote.origin.pushurl", other.to_str().unwrap()],
        )
        .unwrap();
        assert_eq!(backup.now().unwrap().state, State::Failing);
        assert_eq!(on_github(&dir, &other), 0);
        git.run(&root, &["config", "--unset", "remote.origin.pushurl"])
            .unwrap();
        assert_eq!(backup.now().unwrap().state, State::BackedUp);
        assert_eq!(on_github(&dir, &bare), 1);
        backup.finish(|| {});
    }

    #[test]
    fn refuses_a_missing_repository_and_no_github_address() {
        let dir = TempDir::new();
        github_with(&dir, &[]);
        let (git, root) = recorded(&dir);
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        let Checked::Unreachable { reason } = backup.connect("git@github.com:mara/missing.git")
        else {
            panic!("a missing repository was reached");
        };
        assert!(
            reason.contains("does not appear to be a git repository"),
            "{reason}"
        );
        assert_eq!(
            backup.connect("/home/mara/screenplays.git"),
            Checked::NotGitHub
        );
        assert_eq!(backup.connect(""), Checked::NotGitHub);
        assert_eq!(git.remote(&root).unwrap(), None);
        backup.finish(|| {});
    }

    #[test]
    fn refuses_a_repository_holding_work_the_library_lacks() {
        let dir = TempDir::new();
        github_with(&dir, &[("screenplays", false)]);
        let bare = dir.0.join("remotes/mara/screenplays.git");
        add_a_readme(&dir, &bare);
        let (git, root) = recorded(&dir);
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        assert_eq!(
            backup.connect("git@github.com:mara/screenplays.git"),
            Checked::Holds
        );
        assert_eq!(git.remote(&root).unwrap(), None);
        backup.finish(|| {});
    }

    /// GitHub's "Add a README" makes a first commit of its own in `bare`.
    fn add_a_readme(dir: &TempDir, bare: &Path) {
        let web = dir.0.join("web");
        elsewhere(dir, &dir.0, &["clone", "-q", bare.to_str().unwrap(), "web"]);
        fs::write(web.join("README.md"), "# screenplays\n").unwrap();
        elsewhere(dir, &web, &["add", "README.md"]);
        elsewhere(dir, &web, &["commit", "-q", "-m", "Initial commit"]);
        elsewhere(dir, &web, &["push", "-q", REMOTE, BRANCH]);
        fs::remove_dir_all(web).unwrap();
    }

    #[test]
    fn a_history_git_cannot_read_is_a_problem_not_work_the_library_lacks() {
        let dir = TempDir::new();
        github_with(&dir, &[("screenplays", false)]);
        let (_, root) = recorded(&dir);
        let bare = dir.0.join("remotes/mara/screenplays.git");
        elsewhere(&dir, &root, &["push", "-q", bare.to_str().unwrap(), BRANCH]);
        let git = wrapped(
            &dir,
            "for arg; do\n\
             \tif [ \"$arg\" = merge-base ]; then echo 'fatal: unreadable history' >&2; exit 128; fi\n\
             done",
        );
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        assert_eq!(
            backup.connect("git@github.com:mara/screenplays.git"),
            Checked::Problem {
                reason: "Tir could not read the library's git repository. Unreadable history."
                    .into()
            }
        );
        assert_eq!(git.remote(&root).unwrap(), None);
        backup.finish(|| {});
    }

    #[test]
    fn a_refused_connect_leaves_an_empty_library_to_clone_into() {
        let dir = TempDir::new();
        github_with(&dir, &[("screenplays", false), ("open", true)]);
        let bare = dir.0.join("remotes/mara/screenplays.git");
        add_a_readme(&dir, &bare);
        // Made at launch, so it can be locked, and nothing in it yet.
        let root = dir.0.join("Screenplays");
        fs::create_dir(&root).unwrap();
        let (_, backup, _) = start(&dir, sandboxed(&dir), TIMING);
        assert_eq!(
            backup.connect("git@github.com:mara/screenplays.git"),
            Checked::Holds
        );
        assert_eq!(
            backup.connect("git@github.com:mara/open.git"),
            Checked::Public
        );
        backup.finish(|| {});
        // Neither a repository nor a `.gitignore`: a clone can go there.
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        elsewhere(
            &dir,
            &dir.0,
            &["clone", "-q", bare.to_str().unwrap(), "Screenplays"],
        );
        assert!(root.join("README.md").exists());
    }

    #[test]
    fn opening_backup_reuses_unused_library_without_uploading() {
        let dir = TempDir::new();
        let (git, bare, tip) = populated_backup(&dir, false);
        elsewhere(&dir, &bare, &["branch", "-m", BRANCH, "feature"]);
        let root = dir.0.join("Screenplays");
        fs::create_dir(&root).unwrap();
        fs::write(root.join(".gitignore"), IGNORE).unwrap();
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        assert_eq!(backup.connect(BACKUP_URL), Checked::Holds);
        assert!(
            !backup
                .open_existing(
                    &dir.0,
                    BACKUP_URL,
                    || panic!("picker"),
                    |path, url| {
                        assert_eq!(path, root);
                        assert_eq!(url, BACKUP_URL);
                        false
                    }
                )
                .unwrap()
        );
        assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
        assert!(!staging_left(&dir));
        assert!(
            backup
                .open_existing(&dir.0, BACKUP_URL, || panic!("picker"), |_, _| true)
                .unwrap()
        );
        backup.finish(|| {});
        assert_eq!(git.head(&root).unwrap().as_deref(), Some(tip.as_str()));
        assert_eq!(
            git.repository(&root).unwrap(),
            Repository::Branch("feature".into())
        );
        assert_eq!(git.remote(&root).unwrap().as_deref(), Some(BACKUP_URL));
        assert_eq!(on_github(&dir, &bare), 1);
        assert!(root.join("Salt Line/drafts/First Draft.tir").is_file());
        assert!(!staging_left(&dir));

        fs::write(root.join("dictionary.txt"), "estuary\n").unwrap();
        let (_, reopened, _) = start(&dir, git, TIMING);
        assert_eq!(reopened.now().unwrap().state, State::BackedUp);
        assert_eq!(on_github(&dir, &bare), 2);
        assert_eq!(
            elsewhere(&dir, &bare, &["rev-list", "--count", "feature"]),
            "2"
        );
        reopened.finish(|| {});
    }

    #[test]
    fn the_published_clone_stays_locked_through_close() {
        let dir = TempDir::new();
        let (git, _, tip) = populated_backup(&dir, false);
        let current = dir.0.join("source/Screenplays");
        git.run(&current, &["remote", "add", REMOTE, BACKUP_URL])
            .unwrap();
        let settings = dir.0.join("settings");
        let first = instance::claim(&settings, Some(&current)).unwrap();
        let destination = dir.0.join("opened");
        fs::create_dir(&destination).unwrap();

        let Stopped {
            mut backup,
            release,
            ..
        } = stopped_in_first_check(&dir, git.clone(), current, first.library());
        assert!(
            backup
                .open_existing(
                    &settings,
                    BACKUP_URL,
                    || Ok(Some(destination.clone())),
                    |_, _| true,
                )
                .unwrap()
        );
        assert_eq!(head(&git, &destination), tip);

        let next_settings = dir.0.join("next-settings");
        let claim = || instance::claim(&next_settings, Some(&destination));
        assert!(
            matches!(claim(), Err(instance::Refused::LibraryOpen)),
            "the published clone must be locked after handover"
        );

        let (waiting, close_waiting) = mpsc::channel();
        backup.close_waiting = Some(waiting);
        thread::scope(|threads| {
            let closing = threads.spawn(|| backup.finish(|| first.release()));
            close_waiting
                .recv_timeout(Duration::from_secs(10))
                .expect("close waiting for the backup worker");
            assert!(
                matches!(claim(), Err(instance::Refused::LibraryOpen)),
                "the published clone must be locked while close waits"
            );
            drop(release);
            closing.join().unwrap();
        });

        let _second = claim().expect("shutdown released the published clone");
    }

    #[test]
    fn a_push_skipped_for_the_opened_backup_is_never_reported_backed_up() {
        let dir = TempDir::new();
        let (git, bare, _) = populated_backup(&dir, false);
        let current = dir.0.join("source/Screenplays");
        git.run(&current, &["remote", "add", REMOTE, BACKUP_URL])
            .unwrap();
        edit(&current, &draft_text("Not on GitHub yet", 1));
        git.commit(&current).unwrap();
        let settings = dir.0.join("settings");
        fs::create_dir(&settings).unwrap();
        let destination = dir.0.join("opened");
        fs::create_dir(&destination).unwrap();

        let Stopped {
            backup,
            heard,
            release,
        } = stopped_in_first_check(&dir, git, current, None);
        assert!(
            backup
                .open_existing(
                    &settings,
                    BACKUP_URL,
                    || Ok(Some(destination.clone())),
                    |_, _| true,
                )
                .unwrap()
        );
        let switched = lock(&heard).len();
        drop(release);
        backup.finish(|| {});

        assert_eq!(on_github(&dir, &bare), 1);
        let after = lock(&heard)[switched..].to_vec();
        assert!(!after.iter().any(fully_backed_up), "{after:?}");
        assert_eq!(backup.status().waiting, 1, "{:?}", backup.status());
    }

    struct Stopped {
        backup: Backup,
        heard: Arc<Mutex<Vec<Status>>>,
        release: Sender<()>,
    }

    fn stopped_in_first_check(
        dir: &TempDir,
        git: Git,
        root: PathBuf,
        held: Option<library::Folder>,
    ) -> Stopped {
        let (worker_stopped, stopped) = mpsc::channel();
        let (release, worker_release) = mpsc::channel::<()>();
        let worker_release = Mutex::new(Some(worker_release));
        let heard = Arc::new(Mutex::new(Vec::new()));
        let published = heard.clone();
        let backup = Backup::start(
            Setup {
                git,
                root: Ok(root),
                held,
                busy: Arc::default(),
                timing: TIMING,
            },
            anonymous(dir),
            move |status| {
                lock(&published).push(status.clone());
                if status.private
                    && let Some(release) = lock(&worker_release).take()
                    && worker_stopped.send(()).is_ok()
                {
                    let _ = release.recv();
                }
            },
        );
        stopped
            .recv_timeout(Duration::from_secs(10))
            .expect("backup worker stopped");
        Stopped {
            backup,
            heard,
            release,
        }
    }

    #[test]
    fn opening_backup_preserves_local_work_and_refuses_unsafe_folders() {
        let dir = TempDir::new();
        let (git, bare, _) = populated_backup(&dir, false);
        let root = library_in(&dir.0);
        let unrelated = root.join(".notes");
        fs::write(&unrelated, "keep this").unwrap();
        git.init(&root).unwrap();
        let destination = dir.0.join("From GitHub");
        fs::create_dir(&destination).unwrap();
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        assert_eq!(backup.connect(BACKUP_URL), Checked::Holds);
        let draft = root.join("Salt Line/drafts/First Draft.tir");
        let original = fs::read(&draft).unwrap();
        let inside = root.join("Salt Line");
        let occupied = dir.0.join("Occupied");
        fs::create_dir(&occupied).unwrap();
        fs::write(occupied.join("notes.txt"), "keep this").unwrap();
        let link = dir.0.join("Link");
        std::os::unix::fs::symlink(&destination, &link).unwrap();
        for refused in [&root, &inside, &dir.0, &occupied, &link] {
            assert!(
                backup
                    .open_existing(
                        &dir.0,
                        BACKUP_URL,
                        || Ok(Some(refused.clone())),
                        |_, _| { panic!("confirmed an unsafe location") }
                    )
                    .is_err()
            );
        }
        assert!(
            !backup
                .open_existing(
                    &dir.0,
                    BACKUP_URL,
                    || Ok(None),
                    |_, _| panic!("confirmed after cancel")
                )
                .unwrap()
        );
        let came_late = destination.join(".notes");
        assert!(
            backup
                .open_existing(
                    &dir.0,
                    BACKUP_URL,
                    || Ok(Some(destination.clone())),
                    |_, _| {
                        fs::write(&came_late, "also keep this").unwrap();
                        true
                    }
                )
                .is_err()
        );
        assert_eq!(fs::read_to_string(&came_late).unwrap(), "also keep this");
        fs::remove_file(came_late).unwrap();
        let settings_file = dir.0.join("settings.json");
        fs::create_dir(&settings_file).unwrap();
        assert!(
            backup
                .open_existing(
                    &dir.0,
                    BACKUP_URL,
                    || Ok(Some(destination.clone())),
                    |_, _| true
                )
                .is_err()
        );
        assert_eq!(fs::read_dir(&destination).unwrap().count(), 0);
        fs::remove_dir(&settings_file).unwrap();
        crate::settings::write(
            &dir.0,
            "{\"format\": \"tir-settings\", \"version\": 1, \"zoom\": 2, \"project\": \"Salt Line\"}\n",
        )
        .unwrap();
        assert!(
            backup
                .open_existing(
                    &dir.0,
                    BACKUP_URL,
                    || Ok(Some(destination.clone())),
                    |path, _| {
                        assert_eq!(path, destination);
                        true
                    }
                )
                .unwrap()
        );
        assert!(
            backup
                .write_settings(&dir.0, "{\"format\": \"tir-settings\", \"version\": 1}\n")
                .is_err()
        );
        backup.finish(|| {});
        assert_eq!(fs::read_to_string(unrelated).unwrap(), "keep this");
        assert_eq!(fs::read(draft).unwrap(), original);
        assert_eq!(git.remote(&root).unwrap(), None);
        assert_eq!(
            git.remote(&destination).unwrap().as_deref(),
            Some(BACKUP_URL)
        );
        let text = crate::settings::read(&dir.0).unwrap().unwrap();
        assert_eq!(
            crate::settings::library(&text).as_deref(),
            destination.to_str()
        );
        let settings: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(settings["zoom"], 2);
        assert_eq!(settings.get("project"), None);
        assert_eq!(on_github(&dir, &bare), 1);
        assert_eq!(
            fs::read_to_string(occupied.join("notes.txt")).unwrap(),
            "keep this"
        );
        assert!(!staging_left(&dir));
    }

    #[test]
    fn opening_backup_rejects_public_unreadable_and_failed_downloads() {
        let dir = TempDir::new();
        let (git, bare, _) = populated_backup(&dir, true);
        let root = dir.0.join("Screenplays");
        fs::create_dir(&root).unwrap();
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        let attempt = || {
            backup.open_existing(
                &dir.0,
                BACKUP_URL,
                || panic!("picker"),
                |_, _| panic!("confirmed a backup that cannot be opened"),
            )
        };
        assert!(attempt().unwrap_err().contains("public"));
        fs::remove_file(dir.0.join("public/mara/screenplays.git")).unwrap();
        let config = dir.0.join("gitconfig");
        let original = fs::read_to_string(&config).unwrap();
        fs::write(
            &config,
            format!("{original}\n[remote \"origin\"]\n    uploadpack = false\n"),
        )
        .unwrap();
        assert!(attempt().is_err());
        fs::write(config, original).unwrap();
        let other = dir.0.join("other");
        elsewhere(
            &dir,
            &dir.0,
            &["clone", "-q", bare.to_str().unwrap(), "other"],
        );
        fs::write(
            other.join("Salt Line/drafts/First Draft.tir"),
            "not a draft",
        )
        .unwrap();
        elsewhere(&dir, &other, &["commit", "-qam", "Damaged draft"]);
        elsewhere(&dir, &other, &["push", "-q", REMOTE, BRANCH]);
        assert!(attempt().unwrap_err().contains("damaged"));
        fs::write(
            other.join("Salt Line/drafts/First Draft.tir"),
            draft_text("INT.", 1),
        )
        .unwrap();
        fs::remove_file(other.join("Salt Line/project.json")).unwrap();
        elsewhere(&dir, &other, &["commit", "-qam", "Missing project record"]);
        elsewhere(&dir, &other, &["push", "-q", REMOTE, BRANCH]);
        assert!(
            attempt()
                .unwrap_err()
                .contains("missing the project record")
        );
        assert_eq!(fs::read_dir(root).unwrap().count(), 0);
        assert_eq!(on_github(&dir, &bare), 3);
        assert!(!staging_left(&dir));
        backup.finish(|| {});
    }

    const QUITTING: &str = "TIR_TEST_QUITTING";
    const QUIT_AT: &str = "TIR_TEST_QUIT_AT";

    #[test]
    fn the_next_open_keeps_foreign_content_inside_an_abandoned_checkout() {
        if let Some(dir) = std::env::var_os(QUITTING) {
            quit_while_opening(PathBuf::from(dir));
        }
        for during_download in [false, true] {
            let dir = TempDir::new();
            populated_backup(&dir, false);
            let root = dir.0.join("Screenplays");
            fs::create_dir(&root).unwrap();
            if during_download {
                let config = dir.0.join("gitconfig");
                let mut text = fs::read_to_string(&config).unwrap();
                text.push_str(&format!(
                    "[remote \"origin\"]\n\tuploadpack = \"for notes in '{}'/.tir-open-backup-*/library/.git; do if [ -d \\\"$notes\\\" ]; then echo keep this > \\\"$notes/notes.txt\\\"; fi; done; git-upload-pack\"\n",
                    dir.0.display()
                ));
                fs::write(config, text).unwrap();
            }
            quit_at(
                &dir,
                "confirmation",
                "the_next_open_keeps_foreign_content_inside_an_abandoned_checkout",
            );
            let stages = staged_folders(&dir);
            assert_eq!(stages.len(), 1);
            let checkout = stages[0].join("library");
            let notes = checkout.join(".git/notes.txt");
            let draft = checkout.join("Salt Line/drafts/First Draft.tir");
            let original = fs::read(&draft).unwrap();
            if !during_download {
                fs::write(&notes, "keep this\n").unwrap();
            }
            assert_eq!(fs::read_to_string(&notes).unwrap(), "keep this\n");

            let destination = Destination::choose(&root, &dir.0, || panic!("picker"))
                .unwrap()
                .unwrap();
            drop(Staged::new(&destination).unwrap());

            assert_eq!(fs::read_to_string(notes).unwrap(), "keep this\n");
            assert_eq!(fs::read(draft).unwrap(), original);
        }
    }

    #[test]
    fn the_next_open_removes_what_an_open_left_when_tir_quit() {
        if let Some(dir) = std::env::var_os(QUITTING) {
            quit_while_opening(PathBuf::from(dir));
        }
        for held in ["ls-remote", "fetch"] {
            let dir = TempDir::new();
            populated_backup(&dir, false);
            let root = dir.0.join("Screenplays");
            fs::create_dir(&root).unwrap();
            let (started, release) = (dir.0.join("started"), dir.0.join("release"));
            let (git_process, helper) = (dir.0.join("git-process"), dir.0.join("helper"));
            let config = dir.0.join("gitconfig");
            let mut slow_github = fs::read_to_string(&config).unwrap();
            slow_github.push_str(&format!(
                "[remote \"origin\"]\n\tuploadpack = \"if grep -qxzF {held} /proc/$PPID/cmdline; then echo $$ > '{helper}'; echo $PPID > '{git_process}'; touch '{started}'; until [ -e '{release}' ] || [ ! -d '{dir}' ]; do sleep 0.05; done; fi; git-upload-pack\"\n",
                helper = helper.display(),
                git_process = git_process.display(),
                started = started.display(),
                release = release.display(),
                dir = dir.0.display()
            ));
            fs::write(&config, slow_github).unwrap();
            fs::write(&release, "").unwrap();
            let test = "the_next_open_removes_what_an_open_left_when_tir_quit";
            quit_at(&dir, "confirmation", test);
            let confirming = staged_folders(&dir);
            fs::remove_file(&release).unwrap();
            fs::remove_file(&started).unwrap();
            quit_at(&dir, "download", test);
            let downloading: Vec<_> = staged_folders(&dir)
                .into_iter()
                .filter(|folder| !confirming.contains(folder))
                .collect();
            assert_eq!((confirming.len(), downloading.len()), (1, 1));
            let git_process = fs::read_to_string(&git_process).unwrap();
            let deadline = Instant::now() + Duration::from_secs(5);
            while running(git_process.trim()) {
                assert!(
                    Instant::now() < deadline,
                    "Git outlived the Tir that started it"
                );
                thread::sleep(Duration::from_millis(20));
            }
            let helper = fs::read_to_string(&helper).unwrap();
            assert!(
                running(helper.trim()),
                "the {held} helper left the barrier before its release"
            );

            let destination = Destination::choose(&root, &dir.0, || panic!("picker"))
                .unwrap()
                .unwrap();
            drop(Staged::new(&destination).unwrap());
            assert_eq!(staged_folders(&dir), downloading);
            fs::write(&release, "").unwrap();
            let deadline = Instant::now() + Duration::from_secs(10);
            while running(helper.trim()) {
                assert!(
                    Instant::now() < deadline,
                    "the {held} helper outlived its release"
                );
                thread::sleep(Duration::from_millis(20));
            }
            drop(Staged::new(&destination).unwrap());
            assert!(
                !staging_left(&dir),
                "the next open kept the download Tir left during {held}"
            );
            assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        }
    }

    fn quit_at(dir: &TempDir, at: &str, test: &str) {
        let quitting = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", &format!("backup::tests::{test}"), "--quiet"])
            .env(QUITTING, &dir.0)
            .env(QUIT_AT, at)
            .output()
            .unwrap();
        assert!(
            quitting.status.success(),
            "the Tir quitting at the {at} failed: {}",
            String::from_utf8_lossy(&quitting.stdout)
        );
    }

    fn running(process: &str) -> bool {
        fs::read_to_string(format!("/proc/{process}/stat")).is_ok_and(|stat| {
            stat.rsplit_once(") ")
                .is_some_and(|(_, state)| !state.starts_with(['Z', 'X']))
        })
    }

    fn quit_while_opening(dir: PathBuf) -> ! {
        let dir = std::mem::ManuallyDrop::new(TempDir(dir));
        let at = std::env::var(QUIT_AT).unwrap();
        let (_, backup, _) = start(&dir, sandboxed(&dir), TIMING);
        if at == "download" {
            let started = dir.0.join("started");
            thread::spawn(move || {
                while !started.exists() {
                    thread::sleep(Duration::from_millis(10));
                }
                std::process::exit(0)
            });
        }
        let opened = backup.open_existing(
            &dir.0,
            BACKUP_URL,
            || panic!("picker"),
            |_, _| {
                assert_eq!(at, "confirmation");
                std::process::exit(0)
            },
        );
        panic!("the open ended before Tir quit: {opened:?}")
    }

    fn staging_left(dir: &TempDir) -> bool {
        !staged_folders(dir).is_empty()
    }

    fn staged_folders(dir: &TempDir) -> Vec<PathBuf> {
        let mut folders: Vec<_> = fs::read_dir(&dir.0)
            .unwrap()
            .map(|entry| entry.unwrap())
            .filter(|entry| {
                entry
                    .file_name()
                    .as_encoded_bytes()
                    .starts_with(b".tir-open-backup-")
            })
            .map(|entry| entry.path())
            .collect();
        folders.sort();
        folders
    }

    fn populated_backup(dir: &TempDir, public: bool) -> (Git, PathBuf, String) {
        github_with(dir, &[("screenplays", public)]);
        let git = sandboxed(dir);
        let source = dir.0.join("source");
        fs::create_dir(&source).unwrap();
        let source = library_in(&source);
        git.init(&source).unwrap();
        git.commit(&source).unwrap();
        let bare = dir.0.join("remotes/mara/screenplays.git");
        elsewhere(
            dir,
            &source,
            &["push", "-q", bare.to_str().unwrap(), BRANCH],
        );
        let tip = git.head(&source).unwrap().unwrap();
        (git, bare, tip)
    }

    #[test]
    fn connects_the_repository_a_library_was_cloned_from() {
        let dir = TempDir::new();
        github_with(&dir, &[("screenplays", false)]);
        let (git, root) = recorded(&dir);
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        assert_eq!(
            backup.connect("git@github.com:mara/screenplays.git"),
            Checked::Connected
        );
        let bare = dir.0.join("remotes/mara/screenplays.git");
        wait_until("the first backup", || on_github(&dir, &bare) == 1);
        // Connected again, as from a clone of it: GitHub holds nothing the
        // library lacks.
        assert_eq!(
            backup.connect("git@github.com:mara/screenplays.git"),
            Checked::Connected
        );
        assert_eq!(
            git.remote(&root).unwrap().as_deref(),
            Some("git@github.com:mara/screenplays.git")
        );
        backup.finish(|| {});
    }

    #[test]
    fn tells_why_a_library_cannot_reconnect_its_own_backup() {
        let dir = TempDir::new();
        github_with(&dir, &[("screenplays", false)]);
        let (git, root) = recorded(&dir);
        let (_, backup, _) = start(&dir, git, TIMING);
        assert_eq!(backup.connect(BACKUP_URL), Checked::Connected);
        let bare = dir.0.join("remotes/mara/screenplays.git");
        wait_until("the first backup", || on_github(&dir, &bare) == 1);
        fs::write(root.join("notes.txt"), "keep this").unwrap();
        assert!(matches!(
            backup.connect(BACKUP_URL),
            Checked::Problem { reason } if reason.contains("“notes.txt”")
        ));
        backup.finish(|| {});
    }

    #[test]
    fn moves_backup_to_another_repository() {
        let dir = TempDir::new();
        github_with(&dir, &[("old", false), ("new", false)]);
        let (git, _) = recorded(&dir);
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        assert_eq!(
            backup.connect("git@github.com:mara/old.git"),
            Checked::Connected
        );
        let old = dir.0.join("remotes/mara/old.git");
        wait_until("the first backup", || on_github(&dir, &old) == 1);
        assert_eq!(
            backup.connect("git@github.com:mara/new.git"),
            Checked::Connected
        );
        let new = dir.0.join("remotes/mara/new.git");
        wait_until("the backup to the new one", || on_github(&dir, &new) == 1);
        wait_until("the status", || {
            backup.status().state == State::BackedUp && backup.status().waiting == 0
        });
        assert_eq!(
            backup.status().remote.as_deref(),
            Some("git@github.com:mara/new.git")
        );
        backup.finish(|| {});
    }

    #[test]
    fn connects_nothing_without_git() {
        let dir = TempDir::new();
        github_with(&dir, &[("screenplays", false)]);
        let (_, backup, _) = start(&dir, missing(&dir), TIMING);
        assert_eq!(
            backup.connect("git@github.com:mara/screenplays.git"),
            Checked::Problem {
                reason: "Tir could not find git on this machine, so it cannot back up the library."
                    .into()
            }
        );
        backup.finish(|| {});
    }

    /// Backup of the library in `dir`, made holding "Salt Line" unless it
    /// is there, and every status it published.
    fn start(
        dir: &TempDir,
        git: Git,
        timing: Timing,
    ) -> (PathBuf, Backup, Arc<Mutex<Vec<Status>>>) {
        let root = dir.0.join("Screenplays");
        if !root.exists() {
            library_in(&dir.0);
        }
        let heard = Arc::new(Mutex::new(Vec::new()));
        let published = heard.clone();
        let backup = Backup::start(
            Setup {
                git,
                root: Ok(root.clone()),
                held: None,
                busy: Arc::default(),
                timing,
            },
            anonymous(dir),
            move |status| lock(&published).push(status.clone()),
        );
        (root, backup, heard)
    }

    /// A library that is a repository with one commit, and nothing since.
    fn recorded(dir: &TempDir) -> (Git, PathBuf) {
        let git = sandboxed(dir);
        let root = library_in(&dir.0);
        git.init(&root).unwrap();
        git.commit(&root).unwrap();
        (git, root)
    }

    #[test]
    fn names_the_git_operation_under_way() {
        let dir = TempDir::new();
        let (git, root) = recorded(&dir);
        for (marker, sentence) in [
            ("SQUASH_MSG", "A git squash merge is under way"),
            ("rebase-apply", "A git rebase is under way"),
            ("CHERRY_PICK_HEAD", "A git cherry-pick is under way"),
            ("REVERT_HEAD", "A git revert is under way"),
        ] {
            let marker = root.join(".git").join(marker);
            fs::write(&marker, "").unwrap();
            let problem = usable(&git, &root).unwrap_err();
            assert!(problem.starts_with(sentence), "{problem}");
            fs::remove_file(&marker).unwrap();
        }
    }

    /// `recorded`, with an empty bare repository standing for GitHub.
    fn connected(dir: &TempDir) -> (Git, PathBuf, PathBuf) {
        github_with(dir, &[("screenplays", false)]);
        let (git, root) = recorded(dir);
        let bare = dir.0.join("remotes/mara/screenplays.git");
        git.run(&root, &["remote", "add", REMOTE, BACKUP_URL])
            .unwrap();
        (git, root, bare)
    }

    fn edit(root: &Path, text: &str) {
        fs::write(root.join("Salt Line/drafts/First Draft.tir"), text).unwrap();
    }

    /// How many commits GitHub's repository holds.
    fn on_github(dir: &TempDir, bare: &Path) -> usize {
        elsewhere(dir, bare, &["rev-list", "--count", "--all"])
            .parse()
            .unwrap()
    }

    fn fully_backed_up(status: &Status) -> bool {
        status.state == State::BackedUp && !status.pending && status.waiting == 0
    }

    /// Waits up to ten seconds for `ready`; when it came.
    fn wait_until(what: &str, mut ready: impl FnMut() -> bool) -> Instant {
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            if ready() {
                return Instant::now();
            }
            assert!(Instant::now() < deadline, "{what} never came");
            thread::sleep(Duration::from_millis(20));
        }
    }

    #[test]
    fn records_changes_once_the_library_has_been_quiet() {
        let dir = TempDir::new();
        let (git, _) = recorded(&dir);
        let quiet = Duration::from_millis(1500);
        let (root, backup, _) = start(&dir, git.clone(), timing(quiet));
        edit(&root, "{\"one\":1}\n");
        backup.changed();
        thread::sleep(Duration::from_millis(500));
        edit(&root, "{\"two\":2}\n");
        backup.changed();
        let last = Instant::now();
        // Less than the quiet spell after the last change, nothing yet.
        thread::sleep(Duration::from_millis(500));
        assert_eq!(subjects(&git, &root).len(), 1);
        let came = wait_until("the commit", || subjects(&git, &root).len() == 2);
        assert!(came - last >= quiet);
        assert!(!git.changed(&root).unwrap());
        // No repository is connected: recorded here only.
        assert_eq!(backup.status().state, State::Off);
        assert_eq!(backup.status().remote, None);
        backup.finish(|| {});
    }

    #[test]
    fn records_what_is_left_on_closing() {
        let dir = TempDir::new();
        let (git, _) = recorded(&dir);
        let (root, backup, heard) = start(&dir, git.clone(), TIMING);
        edit(&root, "{\"closing\":1}\n");
        backup.changed();
        backup.finish(|| {});
        assert_eq!(subjects(&git, &root).len(), 2);
        assert!(!git.changed(&root).unwrap());
        // Nothing went wrong, so nothing was published.
        assert!(lock(&heard).is_empty());
        // Backup has stopped; the library may still be told of a change.
        backup.changed();
        let mut called = false;
        backup.finish(|| called = true);
        assert!(called);
    }

    #[test]
    fn records_at_launch_what_changed_while_tir_was_closed() {
        let dir = TempDir::new();
        let (git, root) = recorded(&dir);
        edit(&root, "{\"while closed\":1}\n");
        let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_millis(100)));
        wait_until("the commit", || subjects(&git, &root).len() == 2);
        backup.finish(|| {});
    }

    #[test]
    fn makes_the_library_a_repository() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let (root, backup, _) = start(&dir, git.clone(), TIMING);
        assert!(!root.join(".git").exists());
        backup.finish(|| {});
        assert_eq!(subjects(&git, &root), ["Back up Salt Line"]);
        assert!(committed(&git, &root).contains(&".gitignore".to_string()));
    }

    #[test]
    fn makes_no_repository_of_a_folder_holding_more_than_tirs_files() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library_in(&dir.0);
        fs::write(root.join("taxes.ods"), "").unwrap();
        let (_, backup, heard) = start(&dir, git, TIMING);
        backup.finish(|| {});
        assert!(!root.join(".git").exists());
        let problem = backup.status().problem.unwrap();
        assert!(problem.starts_with("Tir backs up only a library of its own, and “taxes.ods”"));
        assert_eq!(lock(&heard).len(), 1);
    }

    #[test]
    fn makes_no_repository_of_a_library_with_nothing_in_it_yet() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        // Made at launch so it can be locked, and left with a hidden folder
        // by a project whose making stopped part way.
        let root = dir.0.join("Screenplays");
        fs::create_dir_all(root.join(".creating.7-0.tmp")).unwrap();
        let (_, backup, heard) = start(&dir, git.clone(), timing(Duration::from_millis(50)));
        backup.changed();
        thread::sleep(Duration::from_millis(300));
        backup.now();
        backup.finish(|| {});
        // No repository and no `.gitignore`: nothing was added.
        let names: Vec<_> = fs::read_dir(&root)
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(names, [".creating.7-0.tmp"]);
        assert_eq!(backup.status(), Status::default());
        assert!(lock(&heard).is_empty());
        // Its first project is the first change to record.
        library_in(&dir.0);
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        backup.finish(|| {});
        assert_eq!(subjects(&git, &root), ["Back up Salt Line"]);
    }

    #[test]
    fn reports_a_missing_git_and_carries_on() {
        let dir = TempDir::new();
        let (_, backup, heard) = start(&dir, missing(&dir), TIMING);
        backup.changed();
        backup.now();
        backup.resume();
        backup.finish(|| {});
        assert_eq!(
            backup.status().problem.as_deref(),
            Some("Tir could not find git on this machine, so it cannot back up the library.")
        );
        assert_eq!(lock(&heard).len(), 1);
    }

    #[test]
    fn reports_a_damaged_repository() {
        let dir = TempDir::new();
        let (git, root, _) = connected(&dir);
        assert_eq!(
            git.push(&root, BRANCH, git::transfer::NETWORK),
            Ok(Pushed::Done)
        );
        fs::remove_file(root.join(".git/HEAD")).unwrap();
        let (_, backup, heard) = start(&dir, git, TIMING);
        backup.finish(|| {});
        let problem = backup.status().problem.unwrap();
        assert!(
            problem.starts_with(
                "Tir could not read the library's git repository. Not a git repository"
            ),
            "{problem}"
        );
        assert_eq!(
            backup.coverage("Salt Line", Some("First Draft.tir")),
            Coverage::Unknown
        );
        assert_eq!(lock(&heard).len(), 1);
    }

    #[test]
    fn records_nothing_on_a_detached_head_or_during_a_merge_until_it_is_over() {
        let dir = TempDir::new();
        let (git, root) = recorded(&dir);
        git.run(&root, &["checkout", "-q", "--detach"]).unwrap();
        edit(&root, "{\"detached\":1}\n");
        let (_, backup, heard) = start(&dir, git.clone(), timing(Duration::from_millis(100)));
        let problem = |part: &'static str| {
            let backup = &backup;
            move || {
                backup
                    .status()
                    .problem
                    .is_some_and(|problem| problem.contains(part))
            }
        };
        wait_until("the detached HEAD", problem("not on a branch"));
        git.run(&root, &["checkout", "-q", BRANCH]).unwrap();
        let head = String::from_utf8(git.run(&root, &["rev-parse", "HEAD"]).unwrap()).unwrap();
        fs::write(root.join(".git/MERGE_HEAD"), head).unwrap();
        backup.changed();
        wait_until("the merge", problem("A git merge is under way"));
        assert_eq!(subjects(&git, &root).len(), 1);
        fs::remove_file(root.join(".git/MERGE_HEAD")).unwrap();
        backup.changed();
        wait_until("the commit", || subjects(&git, &root).len() == 2);
        backup.finish(|| {});
        let cleared = Status {
            version: backup.status().version,
            ..Status::default()
        };
        assert_eq!(backup.status(), cleared);
        assert_eq!(lock(&heard).last(), Some(&cleared));
    }

    #[test]
    fn pushes_what_waited_once_a_problem_is_mended_with_no_change_after() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        git.run(&root, &["checkout", "-q", "--detach"]).unwrap();
        let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_millis(100)));
        wait_until("the detached HEAD", || backup.status().problem.is_some());
        assert_eq!(on_github(&dir, &bare), 0);
        // Mended in a terminal: Tir sees it by itself, and pushes.
        git.run(&root, &["checkout", "-q", BRANCH]).unwrap();
        wait_until("the push", || on_github(&dir, &bare) == 1);
        wait_until("the status", || backup.status().state == State::BackedUp);
        assert_eq!(backup.status().problem, None);
        backup.finish(|| {});
    }

    #[test]
    fn names_a_refused_git_setting_and_backs_up_with_the_one_early_builds_left() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        elsewhere(&dir, &root, &["config", "core.hooksPath", "/nonexistent"]);
        let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_millis(100)));
        wait_until("the refusal", || backup.status().problem.is_some());
        assert_eq!(
            backup.status().problem,
            Some(format!(
                "The library's Git configuration has a setting Tir does not allow, \
                 core.hookspath. Remove it from {} to resume backup.",
                root.join(".git/config").display()
            ))
        );
        assert_eq!(on_github(&dir, &bare), 0);
        // Mended in a terminal, leaving what a development build wrote.
        elsewhere(&dir, &root, &["config", "--unset", "core.hooksPath"]);
        elsewhere(&dir, &root, &["config", "tir.private", "true"]);
        wait_until("the push", || on_github(&dir, &bare) == 1);
        wait_until("the status", || backup.status().state == State::BackedUp);
        assert_eq!(backup.status().problem, None);
        backup.finish(|| {});
    }

    #[test]
    fn records_nothing_of_a_repository_holding_more_than_tirs_files() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library_in(&dir.0);
        // A repository of the writer's own, as a home folder might be.
        fs::write(root.join("taxes.ods"), "").unwrap();
        elsewhere(&dir, &root, &["init", "-q"]);
        let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_millis(100)));
        wait_until("the problem", || backup.status().problem.is_some());
        backup.changed();
        backup.finish(|| {});
        assert!(subjects(&git, &root).is_empty());
        assert!(!root.join(".gitignore").exists());
        assert!(
            backup
                .status()
                .problem
                .unwrap()
                .starts_with("Tir backs up only a library of its own, and “taxes.ods”")
        );
    }

    #[test]
    fn gives_a_repository_without_one_tirs_gitignore() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library_in(&dir.0);
        elsewhere(&dir, &root, &["init", "-q", "--initial-branch", BRANCH]);
        fs::write(root.join("Salt Line/drafts/First Draft.tir.9-0.tmp"), "{").unwrap();
        fs::write(root.join("Salt Line/research.pdf"), "%PDF").unwrap();
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        backup.finish(|| {});
        assert_eq!(
            committed(&git, &root),
            [
                ".gitignore",
                "Salt Line/drafts/First Draft.fountain",
                "Salt Line/drafts/First Draft.tir",
                "Salt Line/project.json",
            ]
        );
    }

    #[test]
    fn reports_a_library_it_cannot_find() {
        let dir = TempDir::new();
        let backup = Backup::start(
            Setup {
                git: sandboxed(&dir),
                root: Err("Tir could not find the home folder, where the library is.".into()),
                held: None,
                busy: Arc::default(),
                timing: TIMING,
            },
            anonymous(&dir),
            |_| {},
        );
        backup.now();
        backup.finish(|| {});
        assert_eq!(
            backup.status().problem.as_deref(),
            Some("Tir could not find the home folder, where the library is.")
        );
    }

    #[test]
    fn waits_for_the_library_command_under_way() {
        let dir = TempDir::new();
        let (git, root) = recorded(&dir);
        let busy: Arc<Mutex<()>> = Arc::default();
        let backup = Backup::start(
            Setup {
                git: git.clone(),
                root: Ok(root.clone()),
                held: None,
                busy: busy.clone(),
                timing: TIMING,
            },
            anonymous(&dir),
            |_| {},
        );
        let command = lock(&busy);
        edit(&root, "{\"saving\":1}\n");
        let closing = thread::spawn(move || backup.finish(|| {}));
        thread::sleep(Duration::from_millis(300));
        assert_eq!(subjects(&git, &root).len(), 1);
        drop(command);
        closing.join().unwrap();
        assert_eq!(subjects(&git, &root).len(), 2);
    }

    #[test]
    fn records_and_pushes_nothing_from_a_folder_put_in_place_of_the_library() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        let held = library::Folder::of(&fs::metadata(&root).unwrap());
        let backup = Backup::start(
            Setup {
                git: git.clone(),
                root: Ok(root.clone()),
                held: Some(held),
                busy: Arc::default(),
                timing: TIMING,
            },
            anonymous(&dir),
            |_| {},
        );
        wait_until("the first backup to finish", || {
            fully_backed_up(&backup.status())
        });
        // The library moved aside while Tir runs, and another put in its place.
        fs::rename(&root, dir.0.join("Screenplays.old")).unwrap();
        library_in(&dir.0);
        edit(&root, "{\"elsewhere\":1}\n");
        backup.changed();
        let status = backup.now().unwrap();
        assert!(
            status
                .problem
                .as_deref()
                .is_some_and(|problem| problem.contains("is not the one Tir opened")),
            "{status:?}"
        );
        assert_eq!(
            backup.connect(BACKUP_URL),
            Checked::Problem {
                reason: status.problem.unwrap()
            }
        );
        backup.finish(|| {});
        // Neither a repository made there nor anything more sent.
        assert!(!root.join(".git").exists());
        assert_eq!(on_github(&dir, &bare), 1);
    }

    #[test]
    fn pushes_what_waits_at_launch_and_each_commit_after() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        let (_, backup, heard) = start(&dir, git.clone(), timing(Duration::from_millis(200)));
        wait_until("the first push", || on_github(&dir, &bare) == 1);
        wait_until("the status", || backup.status().state == State::BackedUp);
        let status = backup.status();
        assert_eq!(status.remote.as_deref(), Some(BACKUP_URL));
        assert_eq!(status.waiting, 0);
        assert!(status.backed_up.is_some());
        edit(&root, &draft_text("Another version", 1));
        backup.changed();
        wait_until("the second push", || on_github(&dir, &bare) == 2);
        wait_until("the status", || {
            backup.status().state == State::BackedUp && backup.status().waiting == 0
        });
        assert!(
            lock(&heard)
                .iter()
                .any(|status| status.state == State::Pushing)
        );
        backup.finish(|| {});
    }

    #[test]
    fn is_not_backed_up_while_githubs_snapshot_lacks_a_draft_its_project_names() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_secs(3600)));
        wait_until("the first push", || on_github(&dir, &bare) == 1);
        // A fork the writer's own `.gitignore` leaves out.
        fs::write(
            root.join("Salt Line/project.json"),
            "{\"format\":\"tir-project\",\"version\":1,\"name\":\"Salt Line\",\
             \"activeDraft\":\"Rewrite.tir\",\"drafts\":[\
             {\"name\":\"First Draft\",\"file\":\"First Draft.tir\"},\
             {\"name\":\"Rewrite\",\"file\":\"Rewrite.tir\"}]}\n",
        )
        .unwrap();
        fs::write(
            root.join("Salt Line/drafts/Rewrite.tir"),
            draft_text("Rewrite", 1),
        )
        .unwrap();
        fs::write(root.join("Salt Line/drafts/Rewrite.fountain"), "INT.\n").unwrap();
        fs::write(root.join(".gitignore"), format!("{IGNORE}Rewrite.*\n")).unwrap();
        backup.changed();
        let status = backup.now().unwrap();
        // The project record went; GitHub still holds no whole project.
        assert_eq!(on_github(&dir, &bare), 2);
        assert_eq!(status.state, State::Failing);
        assert_eq!(
            status.reason.as_deref(),
            Some(
                "GitHub's copy of “Salt Line” lacks its draft “Rewrite” \
                 (Salt Line/drafts/Rewrite.tir), so that draft could not be restored from \
                 GitHub. Make sure the library's .gitignore does not leave it out."
            )
        );
        // A retry with nothing new to push is no more a backup.
        thread::sleep(Duration::from_millis(300));
        assert_eq!(backup.status().state, State::Failing);
        fs::write(root.join(".gitignore"), IGNORE).unwrap();
        let status = backup.now().unwrap();
        assert_eq!(status.state, State::BackedUp);
        assert_eq!(status.reason, None);
        assert_eq!(on_github(&dir, &bare), 3);
        backup.finish(|| {});
    }

    #[test]
    fn backs_up_now_without_waiting_for_quiet() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_secs(3600)));
        wait_until("the first push", || on_github(&dir, &bare) == 1);
        edit(&root, &draft_text("Saved now", 1));
        backup.changed();
        backup.now();
        wait_until("the push", || on_github(&dir, &bare) == 2);
        assert_eq!(subjects(&git, &root).len(), 2);
        backup.finish(|| {});
    }

    #[test]
    fn keeps_commits_while_github_cannot_be_reached_and_pushes_them_once_it_can() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        let timing = Timing {
            network: Duration::from_secs(1),
            ..timing(Duration::from_secs(3600))
        };
        let (_, backup, _) = start(&dir, git.clone(), timing);
        wait_until("the first push", || on_github(&dir, &bare) == 1);
        // GitHub does not answer in time, as when the line has gone.
        receive_pack(&dir, Some("sleep 5; git-receive-pack"));
        edit(&root, &draft_text("Saved offline", 1));
        backup.now();
        wait_until("offline", || backup.status().state == State::Offline);
        let status = backup.status();
        assert_eq!(status.waiting, 1);
        assert_eq!(
            status.reason.as_deref(),
            Some("Git took too long to answer, so Tir stopped it.")
        );
        assert_eq!(subjects(&git, &root).len(), 2);
        // GitHub's answer is now a refusal: the repository is not there.
        let away = dir.0.join("away.git");
        fs::rename(&bare, &away).unwrap();
        receive_pack(&dir, None);
        wait_until("the refusal", || backup.status().state == State::Failing);
        assert!(
            backup
                .status()
                .reason
                .unwrap()
                .contains("does not appear to be a git repository")
        );
        // Tir tries again by itself, and the commit arrives.
        fs::rename(&away, &bare).unwrap();
        wait_until("the push", || on_github(&dir, &bare) == 2);
        wait_until("the status", || backup.status().state == State::BackedUp);
        assert_eq!(backup.status().waiting, 0);
        assert_eq!(backup.status().reason, None);
        backup.finish(|| {});
    }

    /// Another machine's clone of GitHub's repository adds the dictionary
    /// and pushes it.
    fn push_from_the_laptop(dir: &TempDir, bare: &Path) {
        let laptop = dir.0.join("laptop");
        elsewhere(
            dir,
            &dir.0,
            &["clone", "-q", bare.to_str().unwrap(), "laptop"],
        );
        fs::write(laptop.join("dictionary.txt"), "Tomás\n").unwrap();
        elsewhere(dir, &laptop, &["add", "dictionary.txt"]);
        elsewhere(dir, &laptop, &["commit", "-q", "-m", "On the laptop"]);
        elsewhere(dir, &laptop, &["push", "-q", REMOTE, BRANCH]);
    }

    fn head(git: &Git, root: &Path) -> String {
        String::from_utf8(git.run(root, &["rev-parse", "HEAD"]).unwrap())
            .unwrap()
            .trim()
            .to_owned()
    }

    #[test]
    fn says_both_have_commits_and_merges_nothing_by_itself() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_millis(200)));
        wait_until("the first push", || on_github(&dir, &bare) == 1);
        push_from_the_laptop(&dir, &bare);
        edit(&root, &draft_text("First desktop edit", 1));
        backup.now();
        wait_until("the divergence", || {
            backup.status().state == State::Diverged
        });
        let paused_at = head(&git, &root);
        // Diverged, Tir still records here, and pushes nothing: only the
        // page combines the two.
        edit(&root, &draft_text("Second desktop edit", 1));
        backup.changed();
        wait_until("the commit", || subjects(&git, &root).len() == 3);
        thread::sleep(Duration::from_millis(400));
        assert_eq!(on_github(&dir, &bare), 2);
        assert_eq!(backup.status().state, State::Diverged);
        // Nothing merged: no dictionary here, the draft as written here,
        // and the branch only grew by Tir's own commit.
        assert!(!root.join("dictionary.txt").exists());
        assert_eq!(
            fs::read_to_string(root.join("Salt Line/drafts/First Draft.tir")).unwrap(),
            draft_text("Second desktop edit", 1)
        );
        assert_eq!(elsewhere(&dir, &root, &["rev-parse", "HEAD~1"]), paused_at);
        assert_eq!(subjects(&git, &root).len(), 3);
        // The writer brings the library up to date, then resumes.
        elsewhere(
            &dir,
            &root,
            &[
                "pull",
                "-q",
                "--no-rebase",
                "--no-edit",
                REMOTE,
                "refs/heads/main",
            ],
        );
        backup.resume();
        wait_until("the push", || {
            elsewhere(&dir, &bare, &["rev-parse", BRANCH]) == head(&git, &root)
        });
        wait_until("the status", || backup.status().state == State::BackedUp);
        assert_eq!(backup.status().waiting, 0);
        assert!(backup.status().incoming.is_empty());
        backup.finish(|| {});
    }

    #[test]
    fn pauses_at_launch_when_github_has_moved_on() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        git.push(&root, BRANCH, NETWORK).unwrap();
        push_from_the_laptop(&dir, &bare);
        // The laptop changed the draft too.
        let laptop = dir.0.join("laptop");
        fs::write(
            laptop.join("Salt Line/drafts/First Draft.tir"),
            draft_text("Newer draft on the laptop", sync::DRAFT_VERSION + 1),
        )
        .unwrap();
        elsewhere(&dir, &laptop, &["commit", "-qam", "Draft on the laptop"]);
        elsewhere(&dir, &laptop, &["push", "-q", REMOTE, BRANCH]);
        let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_secs(3600)));
        wait_until("the pause", || backup.status().state == State::Paused);
        // What a pull would bring in: the draft, which the page warns of.
        assert_eq!(
            backup.status().incoming,
            ["Salt Line/drafts/First Draft.tir"]
        );
        assert_eq!(subjects(&git, &root).len(), 1);
        assert!(!root.join("dictionary.txt").exists());
        // Resuming before the library is brought up to date changes nothing.
        backup.resume();
        let away = dir.0.join("away.git");
        fs::rename(&bare, &away).unwrap();
        let status = backup.resume().unwrap();
        assert_eq!(status.state, State::Paused);
        assert!(status.reason.is_some());
        fs::rename(away, &bare).unwrap();
        assert_eq!(backup.status().state, State::Paused);
        assert_eq!(on_github(&dir, &bare), 3);
        backup.finish(|| {});
    }

    #[test]
    fn a_resume_whose_push_fails_tries_again_by_itself() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_secs(3600)));
        wait_until("the first push", || on_github(&dir, &bare) == 1);
        push_from_the_laptop(&dir, &bare);
        edit(&root, &draft_text("On the desktop", 1));
        backup.now();
        wait_until("the divergence", || {
            backup.status().state == State::Diverged
        });
        // The writer brings the library up to date, then resumes offline.
        elsewhere(
            &dir,
            &root,
            &["pull", "-q", "--no-rebase", "--no-edit", REMOTE, BRANCH],
        );
        receive_pack(
            &dir,
            Some("echo 'ssh: Could not resolve hostname github.com' >&2; exit 1; :"),
        );
        let status = backup.resume().unwrap();
        assert_eq!(status.state, State::Offline, "{status:?}");
        // Its own commit and the merge.
        assert_eq!(status.waiting, 2);
        // Back online, Tir tries again by itself.
        receive_pack(&dir, None);
        wait_until("the push", || {
            elsewhere(&dir, &bare, &["rev-parse", BRANCH]) == head(&git, &root)
        });
        wait_until("the status", || backup.status().state == State::BackedUp);
        backup.finish(|| {});
    }

    /// The other machine: a clone of GitHub's repository in `dir/laptop`,
    /// made at the first call, brought up to date at each.
    fn laptop(dir: &TempDir, bare: &Path) -> PathBuf {
        let laptop = dir.0.join("laptop");
        if laptop.exists() {
            elsewhere(dir, &laptop, &["pull", "-q", "--ff-only", REMOTE, BRANCH]);
        } else {
            elsewhere(
                dir,
                &dir.0,
                &["clone", "-q", bare.to_str().unwrap(), "laptop"],
            );
        }
        laptop
    }

    /// Writes `files`, a path and its text, or `None` to delete it, in the
    /// laptop's library, and pushes them to GitHub as one commit.
    fn push_files(dir: &TempDir, laptop: &Path, files: &[(&str, Option<&str>)]) {
        for (path, text) in files {
            let file = laptop.join(path);
            match text {
                Some(text) => {
                    fs::create_dir_all(file.parent().unwrap()).unwrap();
                    fs::write(&file, text).unwrap();
                }
                None => {
                    elsewhere(dir, laptop, &["rm", "-q", "-r", "--", path]);
                }
            }
        }
        elsewhere(dir, laptop, &["add", "-A", "-f", "."]);
        elsewhere(dir, laptop, &["commit", "-q", "-m", "On the laptop"]);
        elsewhere(dir, laptop, &["push", "-q", REMOTE, BRANCH]);
    }

    /// A connected library backed up once, with its backup running.
    fn backed_up(dir: &TempDir) -> (Git, PathBuf, PathBuf, Backup) {
        let (git, root, bare) = connected(dir);
        let (_, backup, _) = start(dir, git.clone(), timing(Duration::from_secs(3600)));
        wait_until("the first push", || on_github(dir, &bare) == 1);
        wait_until("the status", || backup.status().state == State::BackedUp);
        (git, root, bare, backup)
    }

    const FIRST: &str = "Salt Line/drafts/First Draft.tir";

    #[test]
    fn brings_in_what_github_has_when_it_is_simply_ahead() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = backed_up(&dir);
        let laptop = laptop(&dir, &bare);
        let edited = draft_text("from the laptop", 1);
        let tide = project_text("Tide Line", sync::PROJECT_VERSION);
        push_files(
            &dir,
            &laptop,
            &[
                (FIRST, Some(&edited)),
                ("Tide Line/project.json", Some(&tide)),
                (
                    "Tide Line/drafts/First Draft.tir",
                    Some(&draft_text("tide", 1)),
                ),
                ("Tide Line/drafts/First Draft.fountain", Some("EXT. TIDE\n")),
                ("dictionary.txt", Some("Tomás\n")),
            ],
        );
        // Tir hears it, and says GitHub is simply ahead.
        let status = backup.now().unwrap();
        assert_eq!(status.state, State::Behind, "{status:?}");
        assert_eq!(status.incoming, [FIRST, "Tide Line/drafts/First Draft.tir"]);
        assert_eq!(status.refused, None);
        let BroughtIn::Updated { changes, .. } = backup.bring_in(None, false) else {
            panic!("nothing brought in");
        };
        let paths: Vec<_> = changes.iter().map(|change| change.path.as_str()).collect();
        assert_eq!(
            paths,
            [
                FIRST,
                "Tide Line/drafts/First Draft.fountain",
                "Tide Line/drafts/First Draft.tir",
                "Tide Line/project.json",
                "dictionary.txt",
            ]
        );
        assert!(changes[0].before.is_some() && changes[0].after.is_some());
        assert!(changes[1].before.is_none() && changes[1].after.is_some());
        // The library holds the laptop's work, and its branch is GitHub's.
        assert_eq!(fs::read_to_string(root.join(FIRST)).unwrap(), edited);
        assert_eq!(
            fs::read_to_string(root.join("Tide Line/project.json")).unwrap(),
            tide
        );
        assert_eq!(
            fs::read_to_string(root.join("dictionary.txt")).unwrap(),
            "Tomás\n"
        );
        assert_eq!(
            head(&git, &root),
            elsewhere(&dir, &laptop, &["rev-parse", "HEAD"])
        );
        assert!(!git.changed(&root).unwrap());
        assert!(
            git.run(&root, &["diff", "--cached", "--name-only"])
                .unwrap()
                .is_empty()
        );
        wait_until("the status", || {
            let status = backup.status();
            status.state == State::BackedUp && status.waiting == 0 && status.incoming.is_empty()
        });
        assert_eq!(backup.bring_in(None, false), BroughtIn::UpToDate);
        backup.finish(|| {});
    }

    #[test]
    fn deletes_what_github_deleted_with_the_folders_it_leaves_empty() {
        let dir = TempDir::new();
        let (_, root, bare, backup) = backed_up(&dir);
        let laptop = laptop(&dir, &bare);
        push_files(
            &dir,
            &laptop,
            &[
                ("Salt Line", None),
                (
                    "Tide Line/project.json",
                    Some(&project_text("Tide Line", 1)),
                ),
                (
                    "Tide Line/drafts/First Draft.tir",
                    Some(&draft_text("tide", 1)),
                ),
            ],
        );
        backup.now();
        assert!(matches!(
            backup.bring_in(None, false),
            BroughtIn::Updated { .. }
        ));
        assert!(!root.join("Salt Line").exists());
        assert!(root.join("Tide Line/drafts/First Draft.tir").is_file());
        backup.finish(|| {});
    }

    #[test]
    fn holds_everything_back_when_github_changed_the_draft_kept_on_screen() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = backed_up(&dir);
        let was = head(&git, &root);
        let laptop = laptop(&dir, &bare);
        push_files(
            &dir,
            &laptop,
            &[
                (FIRST, Some(&draft_text("laptop", 1))),
                ("dictionary.txt", Some("Tomás\n")),
            ],
        );
        backup.now();
        assert_eq!(backup.bring_in(Some(FIRST), false), BroughtIn::Held);
        assert_eq!(
            fs::read_to_string(root.join(FIRST)).unwrap(),
            draft_text("INT.", 1)
        );
        assert!(!root.join("dictionary.txt").exists());
        assert_eq!(head(&git, &root), was);
        assert_eq!(backup.status().state, State::Behind);
        // Another draft on screen holds nothing back.
        assert!(matches!(
            backup.bring_in(Some("Salt Line/drafts/Rewrite.tir"), false),
            BroughtIn::Updated { .. }
        ));
        backup.finish(|| {});
    }

    #[test]
    fn lets_the_draft_kept_on_screen_go_only_when_github_deleted_it_and_the_page_allows() {
        let dir = TempDir::new();
        let (_, root, bare, backup) = backed_up(&dir);
        let laptop = laptop(&dir, &bare);
        push_files(
            &dir,
            &laptop,
            &[
                ("Salt Line/drafts", None),
                (SALT_JSON, None),
                ("dictionary.txt", Some("Tomás\n")),
            ],
        );
        let status = backup.now().unwrap();
        assert_eq!(status.incoming, [FIRST]);
        assert_eq!(status.deleted, [FIRST]);
        assert_eq!(backup.bring_in(Some(FIRST), false), BroughtIn::Held);
        assert!(root.join(FIRST).exists());
        assert!(matches!(
            backup.bring_in(Some(FIRST), true),
            BroughtIn::Updated { .. }
        ));
        assert!(!root.join(FIRST).exists());
        backup.finish(|| {});

        // A draft GitHub changed stays kept, deletions let go or not.
        let dir = TempDir::new();
        let (_, root, bare, backup) = backed_up(&dir);
        let laptop = self::laptop(&dir, &bare);
        push_files(&dir, &laptop, &[(FIRST, Some(&draft_text("laptop", 1)))]);
        let status = backup.now().unwrap();
        assert_eq!(status.deleted, Vec::<String>::new());
        assert_eq!(backup.bring_in(Some(FIRST), true), BroughtIn::Held);
        assert_eq!(
            fs::read_to_string(root.join(FIRST)).unwrap(),
            draft_text("INT.", 1)
        );
        backup.finish(|| {});
    }

    #[test]
    fn records_first_and_brings_nothing_in_over_this_machines_own_changes() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = backed_up(&dir);
        let laptop = laptop(&dir, &bare);
        push_files(&dir, &laptop, &[("dictionary.txt", Some("Tomás\n"))]);
        backup.now();
        assert_eq!(backup.status().state, State::Behind);
        // Saved here, and not yet recorded.
        edit(&root, &draft_text("desktop", 1));
        assert_eq!(backup.bring_in(None, false), BroughtIn::Diverged);
        // Said at once, before backup next asks GitHub.
        assert_eq!(backup.status().state, State::Diverged);
        assert_eq!(
            fs::read_to_string(root.join(FIRST)).unwrap(),
            draft_text("desktop", 1)
        );
        assert!(!root.join("dictionary.txt").exists());
        assert_eq!(subjects(&git, &root).len(), 2);
        assert!(!git.changed(&root).unwrap());
        assert_eq!(backup.status().refused, None);
        assert_eq!(on_github(&dir, &bare), 2);
        backup.finish(|| {});
    }

    #[test]
    fn refuses_files_that_are_not_tirs() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = backed_up(&dir);
        let was = head(&git, &root);
        let laptop = laptop(&dir, &bare);
        push_files(&dir, &laptop, &[("Salt Line/research.pdf", Some("%PDF"))]);
        let status = backup.now().unwrap();
        assert_eq!(status.state, State::Paused);
        let refused = status.refused.unwrap();
        assert!(
            refused.contains("“Salt Line/research.pdf”, which isn’t a Tir file"),
            "{refused}"
        );
        assert!(
            matches!(backup.bring_in(None, false), BroughtIn::Refused { reason } if reason == refused)
        );
        assert!(!root.join("Salt Line/research.pdf").exists());
        assert_eq!(head(&git, &root), was);
        // Mended on the laptop, Tir sees so at its next check.
        push_files(&dir, &laptop, &[("Salt Line/research.pdf", None)]);
        assert_eq!(backup.resume().unwrap().state, State::Behind);
        backup.finish(|| {});
    }

    #[test]
    fn refuses_a_link_or_an_executable_where_github_should_have_a_file() {
        for executable in [false, true] {
            let dir = TempDir::new();
            let (_, root, bare, backup) = backed_up(&dir);
            let laptop = laptop(&dir, &bare);
            let rewrite = laptop.join("Salt Line/drafts/Rewrite.tir");
            if executable {
                fs::write(&rewrite, draft_text("laptop", 1)).unwrap();
                fs::set_permissions(
                    &rewrite,
                    std::os::unix::fs::PermissionsExt::from_mode(0o755),
                )
                .unwrap();
            } else {
                std::os::unix::fs::symlink("/etc/passwd", &rewrite).unwrap();
            }
            push_files(&dir, &laptop, &[]);
            let status = backup.now().unwrap();
            assert_eq!(status.state, State::Paused);
            assert!(status.refused.unwrap().contains("is not a plain file"));
            assert!(matches!(
                backup.bring_in(None, false),
                BroughtIn::Refused { .. }
            ));
            assert!(fs::symlink_metadata(root.join("Salt Line/drafts/Rewrite.tir")).is_err());
            backup.finish(|| {});
        }
    }

    #[test]
    fn refuses_a_draft_or_project_saved_by_a_newer_tir() {
        for (path, text) in [
            (FIRST, draft_text("newer", sync::DRAFT_VERSION + 1)),
            (
                SALT_JSON,
                project_text("Salt Line", sync::PROJECT_VERSION + 1),
            ),
        ] {
            let dir = TempDir::new();
            let (_, root, bare, backup) = backed_up(&dir);
            let laptop = laptop(&dir, &bare);
            push_files(
                &dir,
                &laptop,
                &[(path, Some(&text)), ("dictionary.txt", Some("x\n"))],
            );
            let status = backup.now().unwrap();
            assert_eq!(status.state, State::Paused);
            assert_eq!(status.refused.as_deref(), Some(sync::NEWER));
            assert_eq!(
                backup.bring_in(None, false),
                BroughtIn::Refused {
                    reason: sync::NEWER.into()
                }
            );
            assert!(!root.join("dictionary.txt").exists());
            assert_ne!(fs::read_to_string(root.join(path)).unwrap(), text);
            backup.finish(|| {});
        }
    }

    #[test]
    fn refuses_malformed_current_format_drafts_and_projects() {
        let draft = draft_text("Rip", sync::DRAFT_VERSION)
            .replace("\"text\": \"Rip\"", "\"text\": \"Rip\", \"bold\": [[0, 4]]");
        let project = project_text("Salt Line", sync::PROJECT_VERSION)
            .replace("\"id\": \"first\"", "\"id\": \"\"");
        for (path, text) in [(FIRST, draft), (SALT_JSON, project)] {
            let dir = TempDir::new();
            let (git, root, bare, backup) = backed_up(&dir);
            let before = head(&git, &root);
            let original = fs::read(root.join(path)).unwrap();
            let laptop = laptop(&dir, &bare);
            push_files(
                &dir,
                &laptop,
                &[(path, Some(&text)), ("dictionary.txt", Some("Salt\n"))],
            );
            let status = backup.now().unwrap();
            assert_eq!(status.state, State::Paused, "{status:?}");
            let reason = status.refused.unwrap();
            assert!(
                reason.contains(path) && reason.contains("damaged"),
                "{reason}"
            );
            assert_eq!(backup.bring_in(None, false), BroughtIn::Refused { reason });
            assert_eq!(head(&git, &root), before);
            assert_eq!(fs::read(root.join(path)).unwrap(), original);
            assert!(!root.join("dictionary.txt").exists());
            backup.finish(|| {});
        }
    }

    #[test]
    fn refuses_an_incoming_snapshot_with_a_draft_missing_from_an_unchanged_project() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = backed_up(&dir);
        let before = head(&git, &root);
        let laptop = laptop(&dir, &bare);
        push_files(
            &dir,
            &laptop,
            &[(FIRST, None), ("dictionary.txt", Some("Salt\n"))],
        );
        let status = backup.now().unwrap();
        assert_eq!(status.state, State::Paused, "{status:?}");
        let reason = status.refused.unwrap();
        assert!(
            reason.contains(FIRST) && reason.contains("missing draft"),
            "{reason}"
        );
        assert_eq!(backup.bring_in(None, true), BroughtIn::Refused { reason });
        assert_eq!(head(&git, &root), before);
        assert!(root.join(FIRST).is_file());
        assert!(!root.join("dictionary.txt").exists());
        backup.finish(|| {});
    }

    #[test]
    fn never_writes_over_a_file_git_was_told_to_leave_out() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = backed_up(&dir);
        // The writer's own `.gitignore` leaves a draft out of backup.
        fs::write(root.join(".gitignore"), format!("{IGNORE}Rewrite.*\n")).unwrap();
        backup.changed();
        backup.now();
        fs::write(root.join("Salt Line/drafts/Rewrite.tir"), "mine\n").unwrap();
        let was = head(&git, &root);
        // The laptop adds one by that name all the same.
        let laptop = laptop(&dir, &bare);
        push_files(
            &dir,
            &laptop,
            &[(
                "Salt Line/drafts/Rewrite.tir",
                Some(&draft_text("laptop", 1)),
            )],
        );
        assert_eq!(backup.now().unwrap().state, State::Behind);
        let brought = backup.bring_in(None, false);
        let BroughtIn::Failed { reason } = brought else {
            panic!("a file was written over: {brought:?}");
        };
        assert!(reason.contains("already in the library"), "{reason}");
        assert_eq!(
            fs::read_to_string(root.join("Salt Line/drafts/Rewrite.tir")).unwrap(),
            "mine\n"
        );
        assert_eq!(head(&git, &root), was);
        backup.finish(|| {});
    }

    fn github_asks(dir: &TempDir) -> impl Fn() -> usize {
        let log = dir.0.join("github-asks");
        upload_pack(
            dir,
            &format!("echo >> '{}'; git-upload-pack", log.display()),
        );
        move || fs::read_to_string(&log).unwrap_or_default().lines().count()
    }

    #[test]
    fn does_not_ask_github_when_the_window_regains_focus_a_moment_after_it_did() {
        let dir = TempDir::new();
        let (git, _, bare) = connected(&dir);
        let hour = Duration::from_secs(3600);
        let (_, backup, _) = start(
            &dir,
            git,
            Timing {
                glance: hour,
                ..timing(hour)
            },
        );
        wait_until("the first push", || on_github(&dir, &bare) == 1);
        let asks = github_asks(&dir);
        backup.glance();
        backup.now();
        assert_eq!(asks(), 1);
        backup.finish(|| {});
    }

    #[test]
    fn asks_github_when_the_window_regains_focus_a_while_after_it_last_did() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        let timing = timing(Duration::from_secs(3600));
        let (_, backup, _) = start(&dir, git, timing);
        wait_until("the first push", || on_github(&dir, &bare) == 1);
        let laptop = laptop(&dir, &bare);
        push_files(&dir, &laptop, &[("dictionary.txt", Some("Tomás\n"))]);
        thread::sleep(timing.glance);
        backup.glance();
        wait_until("the check", || backup.status().state == State::Behind);
        assert!(!root.join("dictionary.txt").exists());
        backup.finish(|| {});
    }

    #[test]
    fn waits_at_launch_for_the_first_check_but_not_for_a_slow_github() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        git.push(&root, BRANCH, NETWORK).unwrap();
        let laptop = laptop(&dir, &bare);
        push_files(&dir, &laptop, &[("dictionary.txt", Some("Tomás\n"))]);
        let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_secs(3600)));
        assert_eq!(
            backup.launched(Duration::from_secs(10)).state,
            State::Behind
        );
        backup.finish(|| {});

        upload_pack(&dir, "sleep 3; git-upload-pack");
        let (_, backup, _) = start(&dir, git, timing(Duration::from_secs(3600)));
        let asked = Instant::now();
        let status = backup.launched(Duration::from_millis(300));
        assert!(asked.elapsed() < Duration::from_secs(2));
        assert_ne!(status.state, State::Behind);
        // The check was still under way, not failed: it hears GitHub later.
        wait_until("the slow check", || backup.status().state == State::Behind);
        assert_eq!(backup.status().reason, None);
        backup.finish(|| {});
    }

    // ===== Combining both machines' changes =====

    const COPY: &str = "Salt Line/drafts/First Draft (from desk, Nov 29).tir";
    const COPY_FOUNTAIN: &str = "Salt Line/drafts/First Draft (from desk, Nov 29).fountain";
    const FIRST_FOUNTAIN: &str = "Salt Line/drafts/First Draft.fountain";
    const SALT_JSON: &str = "Salt Line/project.json";

    /// The library on this machine and the laptop, both from one backup,
    /// each with its own commit since: both changed First Draft.
    fn diverged(dir: &TempDir) -> (Git, PathBuf, PathBuf, Backup) {
        let (git, root, bare, backup) = backed_up(dir);
        fs::write(root.join(SALT_JSON), project_text("Salt Line", 1)).unwrap();
        edit(&root, &draft_text("base", 1));
        backup.changed();
        backup.now();
        let laptop = laptop(dir, &bare);
        push_files(
            dir,
            &laptop,
            &[
                (FIRST, Some(&draft_text("laptop", 1))),
                (FIRST_FOUNTAIN, Some("LAPTOP\n")),
                ("dictionary.txt", Some("Aoife\n")),
            ],
        );
        edit(&root, &draft_text("desktop", 1));
        fs::write(root.join(FIRST_FOUNTAIN), "DESKTOP\n").unwrap();
        fs::write(root.join("dictionary.txt"), "Brann\n").unwrap();
        backup.changed();
        let status = backup.now().unwrap();
        assert_eq!(status.state, State::Diverged, "{status:?}");
        (git, root, bare, backup)
    }

    /// The plan the page makes for `diverged`'s divergence (`combine.ts`):
    /// GitHub's First Draft keeps its name, this machine's is a copy, and
    /// the dictionary has both words.
    fn clash_plan(ours: &str, theirs: &str) -> sync::Plan {
        let side = |side, path: &str, optional| {
            Some(sync::Source::Side {
                side,
                path: path.into(),
                optional,
            })
        };
        let write = |path: &str, source| sync::PlannedWrite {
            path: path.into(),
            source,
        };
        let project = "{\"format\": \"tir-project\", \"version\": 1, \"name\": \"Salt Line\", \
             \"activeDraft\": \"First Draft (from desk, Nov 29).tir\", \"drafts\": [\
             {\"name\": \"First Draft\", \"file\": \"First Draft.tir\"}, \
             {\"name\": \"First Draft (from desk, Nov 29)\", \
             \"file\": \"First Draft (from desk, Nov 29).tir\"}]}\n";
        sync::Plan {
            ours: ours.into(),
            theirs: theirs.into(),
            writes: vec![
                write(FIRST, side(sync::Side::Theirs, FIRST, false)),
                write(
                    FIRST_FOUNTAIN,
                    side(sync::Side::Theirs, FIRST_FOUNTAIN, true),
                ),
                write(COPY, side(sync::Side::Ours, FIRST, false)),
                write(COPY_FOUNTAIN, side(sync::Side::Ours, FIRST_FOUNTAIN, true)),
                write(
                    "dictionary.txt",
                    Some(sync::Source::Text {
                        text: "Brann\nAoife\n".into(),
                    }),
                ),
                write(
                    SALT_JSON,
                    Some(sync::Source::Text {
                        text: project.into(),
                    }),
                ),
            ],
            notes: serde_json::json!({ "clashes": 1 }),
            refused: None,
        }
    }

    fn described(backup: &Backup) -> (String, String, sync::Divergence) {
        match backup.describe() {
            sync::Described::Diverged {
                ours,
                theirs,
                host,
                divergence,
            } => {
                assert!(!host.is_empty());
                (ours, theirs, divergence)
            }
            other => panic!("not diverged: {other:?}"),
        }
    }

    /// The library's files as they are, path and text.
    fn library_files(root: &Path) -> Vec<(String, String)> {
        let mut files = Vec::new();
        let mut dirs = vec![root.to_owned()];
        while let Some(dir) = dirs.pop() {
            for entry in fs::read_dir(&dir).unwrap() {
                let entry = entry.unwrap();
                let path = entry.path();
                let name = entry.file_name().into_string().unwrap();
                if name.starts_with('.') {
                    continue;
                }
                if path.is_dir() {
                    dirs.push(path);
                } else {
                    let relative = path
                        .strip_prefix(root)
                        .unwrap()
                        .to_str()
                        .unwrap()
                        .to_owned();
                    files.push((relative, fs::read_to_string(&path).unwrap()));
                }
            }
        }
        files.sort();
        files
    }

    #[test]
    fn describes_what_each_side_changed_since_they_parted() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = backed_up(&dir);
        fs::write(root.join(SALT_JSON), project_text("Salt Line", 1)).unwrap();
        fs::create_dir_all(root.join("Low Tide/drafts")).unwrap();
        fs::write(
            root.join("Low Tide/project.json"),
            project_text("Low Tide", 1),
        )
        .unwrap();
        fs::write(
            root.join("Low Tide/drafts/First Draft.tir"),
            draft_text("low", 1),
        )
        .unwrap();
        backup.changed();
        backup.now();
        let laptop = laptop(&dir, &bare);
        push_files(
            &dir,
            &laptop,
            &[
                // Changed on GitHub only.
                (
                    "Low Tide/drafts/First Draft.tir",
                    Some(&draft_text("laptop", 1)),
                ),
                // Changed on both, the same and differently.
                (FIRST, Some(&draft_text("laptop", 1))),
                ("dictionary.txt", Some("Aoife\n")),
                // Made on both.
                (
                    "Untitled Screenplay/project.json",
                    Some(&project_text("Untitled Screenplay", 1)),
                ),
                (
                    "Untitled Screenplay/drafts/First Draft.tir",
                    Some(&draft_text("A new draft", 1)),
                ),
            ],
        );
        edit(&root, &draft_text("desktop", 1));
        fs::write(root.join("dictionary.txt"), "Aoife\n").unwrap();
        fs::create_dir_all(root.join("Untitled Screenplay/drafts")).unwrap();
        fs::write(
            root.join("Untitled Screenplay/project.json"),
            project_text("Untitled Screenplay", 1),
        )
        .unwrap();
        fs::write(
            root.join("Untitled Screenplay/drafts/First Draft.tir"),
            draft_text("A new draft", 1),
        )
        .unwrap();
        // Something of the writer's beside a draft.
        fs::write(root.join("Salt Line/drafts/Rewrite.tir.7-0.tmp"), "").unwrap();
        backup.changed();
        assert_eq!(backup.now().unwrap().state, State::Diverged);
        let (ours, theirs, divergence) = described(&backup);
        assert_eq!(ours, head(&git, &root));
        assert_eq!(theirs, elsewhere(&dir, &laptop, &["rev-parse", "HEAD"]));
        let at = |path: &str| {
            divergence
                .changes
                .iter()
                .find(|sides| sides.path == path)
                .unwrap_or_else(|| panic!("{path} not described"))
                .clone()
        };
        let low = at("Low Tide/drafts/First Draft.tir");
        assert!(low.ours == low.base && low.theirs != low.base);
        let first = at(FIRST);
        assert!(
            first.ours != first.base && first.theirs != first.base && first.ours != first.theirs
        );
        let dictionary = at("dictionary.txt");
        assert!(dictionary.base.is_none() && dictionary.ours == dictionary.theirs);
        let untitled = at("Untitled Screenplay/project.json");
        assert!(
            untitled.base.is_none() && untitled.ours.is_some() && untitled.ours == untitled.theirs
        );
        assert_eq!(
            divergence.texts["Salt Line/project.json"],
            sync::Texts {
                base: Some(project_text("Salt Line", 1)),
                ours: Some(project_text("Salt Line", 1)),
                theirs: Some(project_text("Salt Line", 1)),
            }
        );
        assert_eq!(
            divergence.texts["Untitled Screenplay/project.json"].base,
            None
        );
        // The dictionary's texts only when both changed it from what they shared.
        assert!(divergence.texts.contains_key("dictionary.txt"));
        assert_eq!(
            divergence.files["Salt Line"],
            [
                "First Draft.fountain",
                "First Draft.tir",
                "Rewrite.tir.7-0.tmp"
            ]
        );
        assert_eq!(
            divergence.names,
            [
                "Low Tide",
                "Salt Line",
                "Untitled Screenplay",
                "dictionary.txt"
            ]
        );
        backup.finish(|| {});
    }

    #[test]
    fn refuses_to_combine_what_is_not_tirs() {
        let dir = TempDir::new();
        let (_, root, bare, backup) = backed_up(&dir);
        let laptop = laptop(&dir, &bare);
        push_files(&dir, &laptop, &[("Salt Line/research.pdf", Some("%PDF"))]);
        edit(&root, &draft_text("desktop", 1));
        backup.changed();
        let status = backup.now().unwrap();
        assert_eq!(status.state, State::Paused);
        assert!(status.refused.is_some());
        assert!(matches!(backup.describe(), sync::Described::Refused { .. }));
        backup.finish(|| {});
    }

    #[test]
    fn refuses_to_apply_a_plan_for_a_damaged_remote_tip() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = diverged(&dir);
        let (ours, _, _) = described(&backup);
        let original = library_files(&root);
        let laptop = laptop(&dir, &bare);
        let damaged = draft_text("Tide", 1).replace("\"action\"", "\"unknown\"");
        push_files(&dir, &laptop, &[(FIRST, Some(&damaged))]);
        assert_eq!(backup.now().unwrap().state, State::Paused);
        let theirs = git.heard(&root, BRANCH).unwrap().unwrap();
        assert!(matches!(
            backup.describe(),
            sync::Described::Refused { reason } if reason.contains(FIRST)
        ));
        assert!(matches!(
            backup.combine(clash_plan(&ours, &theirs)),
            sync::Combination::Refused { reason } if reason.contains(FIRST)
        ));
        assert_eq!(library_files(&root), original);
        assert_eq!(head(&git, &root), ours);
        assert!(!sync::combining(&root));
        backup.finish(|| {});
    }

    #[test]
    fn refuses_a_combination_plan_whose_project_names_an_omitted_draft() {
        let dir = TempDir::new();
        let (git, root, _, backup) = diverged(&dir);
        let (ours, theirs, _) = described(&backup);
        let original = library_files(&root);
        let mut plan = clash_plan(&ours, &theirs);
        plan.writes.retain(|write| write.path != COPY);
        let result = backup.combine(plan);
        assert!(
            matches!(&result, sync::Combination::Refused { reason } if reason.contains(COPY)),
            "{result:?}"
        );
        assert_eq!(head(&git, &root), ours);
        assert_eq!(library_files(&root), original);
        assert!(!sync::combining(&root));
        backup.finish(|| {});
    }

    #[test]
    fn refuses_an_ignored_conflict_copy_before_writing_or_publishing() {
        for remote_rules in [false, true] {
            let dir = TempDir::new();
            let (git, root, bare, backup) = diverged(&dir);
            let ignore = format!("{IGNORE}*from desk*.fountain\n");
            if remote_rules {
                let laptop = laptop(&dir, &bare);
                push_files(&dir, &laptop, &[(".gitignore", Some(&ignore))]);
            } else {
                fs::write(root.join(".gitignore"), &ignore).unwrap();
                backup.changed();
            }
            assert_eq!(backup.now().unwrap().state, State::Diverged);
            let (ours, theirs, _) = described(&backup);
            let original = library_files(&root);
            let mut plan = clash_plan(&ours, &theirs);
            if remote_rules {
                plan.writes.push(sync::PlannedWrite {
                    path: ".gitignore".into(),
                    source: Some(sync::Source::Side {
                        side: sync::Side::Theirs,
                        path: ".gitignore".into(),
                        optional: false,
                    }),
                });
            }
            let result = backup.combine(plan);
            assert!(
                matches!(&result, sync::Combination::Refused { reason }
                    if reason.contains("ignores") && reason.contains(COPY_FOUNTAIN)),
                "{result:?}"
            );
            assert_eq!(library_files(&root), original);
            assert_eq!(head(&git, &root), ours);
            assert!(!git.changed(&root).unwrap());
            assert!(!sync::combining(&root));
            assert_eq!(elsewhere(&dir, &bare, &["rev-parse", BRANCH]), theirs);
            backup.finish(|| {});
        }
    }

    #[test]
    fn combines_by_file_and_pushes_both_histories_as_a_fast_forward() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = diverged(&dir);
        let (ours, theirs, _) = described(&backup);
        let plan = clash_plan(&ours, &theirs);
        let sync::Combination::Combined { changes } = backup.combine(plan) else {
            panic!("not combined");
        };
        let paths: Vec<_> = changes.iter().map(|change| change.path.as_str()).collect();
        assert_eq!(
            paths,
            [
                COPY_FOUNTAIN,
                COPY,
                FIRST_FOUNTAIN,
                FIRST,
                SALT_JSON,
                "dictionary.txt"
            ]
        );
        // GitHub's under its name, this machine's as the copy.
        assert_eq!(
            fs::read_to_string(root.join(FIRST)).unwrap(),
            draft_text("laptop", 1)
        );
        assert_eq!(
            fs::read_to_string(root.join(COPY)).unwrap(),
            draft_text("desktop", 1)
        );
        assert_eq!(
            fs::read_to_string(root.join(COPY_FOUNTAIN)).unwrap(),
            "DESKTOP\n"
        );
        assert_eq!(
            fs::read_to_string(root.join(FIRST_FOUNTAIN)).unwrap(),
            "LAPTOP\n"
        );
        assert_eq!(
            fs::read_to_string(root.join("dictionary.txt")).unwrap(),
            "Brann\nAoife\n"
        );
        // One commit with both histories as parents, and nothing left to record.
        let parents = elsewhere(&dir, &root, &["rev-list", "--parents", "-n", "1", "HEAD"]);
        assert_eq!(parents, format!("{} {ours} {theirs}", head(&git, &root)));
        assert!(!git.changed(&root).unwrap());
        // Pushed as GitHub's next commit, never forced, and the laptop
        // takes it as a fast-forward.
        let status = backup.now().unwrap();
        assert_eq!(status.state, State::BackedUp, "{status:?}");
        assert_eq!(
            elsewhere(&dir, &bare, &["rev-parse", BRANCH]),
            head(&git, &root)
        );
        let laptop = dir.0.join("laptop");
        elsewhere(&dir, &laptop, &["pull", "-q", "--ff-only", REMOTE, BRANCH]);
        assert_eq!(
            fs::read_to_string(laptop.join(COPY)).unwrap(),
            draft_text("desktop", 1)
        );
        assert_eq!(library_files(&laptop), library_files(&root));
        backup.finish(|| {});
    }

    #[test]
    fn finishes_a_combination_that_stopped_part_way_with_no_second_copy() {
        // The library as an uninterrupted run leaves it.
        let dir = TempDir::new();
        let (_, root, _, backup) = diverged(&dir);
        let (ours, theirs, _) = described(&backup);
        backup.combine(clash_plan(&ours, &theirs));
        let whole = library_files(&root);
        backup.finish(|| {});

        let dir = TempDir::new();
        let (git, root, _, backup) = diverged(&dir);
        let (ours, theirs, _) = described(&backup);
        let plan = clash_plan(&ours, &theirs);
        // Tir stops once two files are written, as in a crash.
        let stopped = {
            let _library = lock(&backup.busy);
            sync::combine_with(&git, &root, BRANCH, &plan, |written| {
                if written == 2 {
                    Err(std::io::Error::other("Tir stopped"))
                } else {
                    Ok(())
                }
            })
        };
        assert!(
            matches!(stopped, sync::Combination::Failed { .. }),
            "{stopped:?}"
        );
        assert!(sync::combining(&root));
        assert!(git.changed(&root).unwrap());
        // Backup records nothing of the half-combined library meanwhile.
        backup.changed();
        backup.now();
        assert_eq!(head(&git, &root), ours);
        // The next run is told of the plan, and finishes it as it was.
        let sync::Described::Unfinished { plan: again } = backup.describe() else {
            panic!("the stopped plan was lost");
        };
        assert_eq!(again, plan);
        assert!(matches!(
            backup.combine(again),
            sync::Combination::Combined { .. }
        ));
        assert!(!sync::combining(&root));
        assert_eq!(library_files(&root), whole);
        let copies = whole
            .iter()
            .filter(|(path, _)| path.contains("(from desk"))
            .count();
        assert_eq!(copies, 2, "the copy and its Fountain copy, once");
        // Applying it once more changes nothing: the branch has moved on.
        assert_eq!(backup.combine(plan), sync::Combination::Stale);
        assert_eq!(library_files(&root), whole);
        backup.finish(|| {});
    }

    #[test]
    fn resumes_a_legacy_combination_journal_without_a_second_copy() {
        let dir = TempDir::new();
        let (git, root, _, backup) = diverged(&dir);
        let (ours, theirs, _) = described(&backup);
        let plan = clash_plan(&ours, &theirs);
        // The old app held only the plan and had already installed this
        // draft copy when interrupted.
        fs::write(root.join(COPY), fs::read(root.join(FIRST)).unwrap()).unwrap();
        fs::write(
            root.join(".git/tir-combine.json"),
            serde_json::to_vec(&plan).unwrap(),
        )
        .unwrap();
        let sync::Described::Unfinished { plan: again } = backup.describe() else {
            panic!("the legacy journal was lost");
        };
        assert_eq!(again, plan);
        let result = backup.combine(again);
        assert!(
            matches!(result, sync::Combination::Combined { .. }),
            "{result:?}"
        );
        assert_eq!(
            fs::read_to_string(root.join(COPY)).unwrap(),
            draft_text("desktop", 1)
        );
        assert!(!sync::combining(&root));
        assert!(!git.changed(&root).unwrap());
        backup.finish(|| {});
    }

    #[test]
    fn a_plan_naming_githubs_commit_other_than_by_its_id_is_stale() {
        let dir = TempDir::new();
        let (git, root, _, backup) = diverged(&dir);
        let (ours, _, _) = described(&backup);
        let tracking = format!("{REMOTE}/{BRANCH}");
        for theirs in [tracking.as_str(), "--all"] {
            assert_eq!(
                backup.combine(clash_plan(&ours, theirs)),
                sync::Combination::Stale,
                "{theirs}"
            );
        }
        assert!(!root.join(COPY).exists());
        assert!(!sync::combining(&root));
        assert_eq!(head(&git, &root), ours);
        backup.finish(|| {});
    }

    #[test]
    fn plans_afresh_from_a_library_changed_since_it_was_described() {
        let dir = TempDir::new();
        let (git, root, _, backup) = diverged(&dir);
        let (ours, theirs, _) = described(&backup);
        // Saved after the page described it.
        edit(&root, &draft_text("later", 1));
        assert_eq!(
            backup.combine(clash_plan(&ours, &theirs)),
            sync::Combination::Stale
        );
        assert_eq!(
            fs::read_to_string(root.join(FIRST)).unwrap(),
            draft_text("later", 1)
        );
        assert!(!root.join(COPY).exists());
        assert!(!sync::combining(&root));
        assert_eq!(head(&git, &root), ours);
        backup.finish(|| {});
    }

    #[test]
    fn refuses_a_plan_that_writes_what_is_not_tirs() {
        let dir = TempDir::new();
        let (git, root, _, backup) = diverged(&dir);
        let (ours, theirs, _) = described(&backup);
        let manifest = fs::read(root.join(SALT_JSON)).unwrap();
        for (path, source) in [
            ("notes.txt", Some(sync::Source::Text { text: "x".into() })),
            (FIRST, Some(sync::Source::Text { text: "{}".into() })),
            (
                SALT_JSON,
                Some(sync::Source::Text {
                    text: project_text("Salt Line", sync::PROJECT_VERSION + 1),
                }),
            ),
            (
                FIRST,
                Some(sync::Source::Side {
                    side: sync::Side::Theirs,
                    path: ".git/config".into(),
                    optional: false,
                }),
            ),
        ] {
            let plan = sync::Plan {
                writes: vec![sync::PlannedWrite {
                    path: path.into(),
                    source,
                }],
                ..clash_plan(&ours, &theirs)
            };
            let result = backup.combine(plan);
            if path == SALT_JSON {
                assert_eq!(
                    result,
                    sync::Combination::Refused {
                        reason: sync::NEWER.into()
                    }
                );
            } else {
                assert!(
                    matches!(result, sync::Combination::Refused { .. }),
                    "{path}"
                );
            }
        }
        assert!(!root.join("notes.txt").exists());
        assert_eq!(fs::read(root.join(SALT_JSON)).unwrap(), manifest);
        assert_eq!(head(&git, &root), ours);
        assert!(!sync::combining(&root));
        backup.finish(|| {});
    }

    #[test]
    fn deletes_what_one_side_deleted_and_keeps_two_projects_made_in_one_folder() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = backed_up(&dir);
        let two = "{\"format\": \"tir-project\", \"version\": 1, \"name\": \"Salt Line\", \
             \"activeDraft\": \"First Draft.tir\", \"drafts\": [\
             {\"name\": \"First Draft\", \"file\": \"First Draft.tir\"}, \
             {\"name\": \"Rewrite\", \"file\": \"Rewrite.tir\"}]}\n";
        fs::write(root.join(SALT_JSON), two).unwrap();
        edit(&root, &draft_text("base", 1));
        fs::write(
            root.join("Salt Line/drafts/Rewrite.tir"),
            draft_text("rewrite", 1),
        )
        .unwrap();
        fs::write(root.join("Salt Line/drafts/Rewrite.fountain"), "REWRITE\n").unwrap();
        backup.changed();
        backup.now();
        // The laptop deletes Rewrite, which this machine leaves as it was,
        // and makes a project; so does this machine, in the same folder.
        let laptop = laptop(&dir, &bare);
        let untitled = project_text("Untitled Screenplay", 1);
        push_files(
            &dir,
            &laptop,
            &[
                ("Salt Line/drafts/Rewrite.tir", None),
                ("Salt Line/drafts/Rewrite.fountain", None),
                (SALT_JSON, Some(&project_text("Salt Line", 1))),
                ("Untitled Screenplay/project.json", Some(&untitled)),
                (
                    "Untitled Screenplay/drafts/First Draft.tir",
                    Some(&draft_text("laptop", 1)),
                ),
            ],
        );
        fs::create_dir_all(root.join("Untitled Screenplay/drafts")).unwrap();
        fs::write(root.join("Untitled Screenplay/project.json"), &untitled).unwrap();
        fs::write(
            root.join("Untitled Screenplay/drafts/First Draft.tir"),
            draft_text("desktop", 1),
        )
        .unwrap();
        backup.changed();
        assert_eq!(backup.now().unwrap().state, State::Diverged);
        let (ours, theirs, divergence) = described(&backup);
        let rewrite = divergence
            .changes
            .iter()
            .find(|sides| sides.path == "Salt Line/drafts/Rewrite.tir")
            .unwrap();
        assert!(rewrite.ours == rewrite.base && rewrite.theirs.is_none());
        // The page's plan (`combine.ts`): Rewrite goes, GitHub's project
        // keeps its folder, and this machine's moves to its own.
        let source = |side, path: &str| {
            Some(sync::Source::Side {
                side,
                path: path.into(),
                optional: false,
            })
        };
        let write = |path: &str, source| sync::PlannedWrite {
            path: path.into(),
            source,
        };
        let plan = sync::Plan {
            ours,
            theirs,
            writes: vec![
                write("Salt Line/drafts/Rewrite.tir", None),
                write("Salt Line/drafts/Rewrite.fountain", None),
                write(
                    SALT_JSON,
                    Some(sync::Source::Text {
                        text: project_text("Salt Line", 1),
                    }),
                ),
                write(
                    "Untitled Screenplay 2/drafts/First Draft.tir",
                    source(
                        sync::Side::Ours,
                        "Untitled Screenplay/drafts/First Draft.tir",
                    ),
                ),
                write(
                    "Untitled Screenplay 2/project.json",
                    Some(sync::Source::Text {
                        text: project_text("Untitled Screenplay 2", 1),
                    }),
                ),
                write(
                    "Untitled Screenplay/drafts/First Draft.tir",
                    source(
                        sync::Side::Theirs,
                        "Untitled Screenplay/drafts/First Draft.tir",
                    ),
                ),
            ],
            notes: serde_json::Value::Null,
            refused: None,
        };
        assert!(matches!(
            backup.combine(plan),
            sync::Combination::Combined { .. }
        ));
        assert!(!root.join("Salt Line/drafts/Rewrite.tir").exists());
        assert!(!root.join("Salt Line/drafts/Rewrite.fountain").exists());
        assert_eq!(
            fs::read_to_string(root.join("Untitled Screenplay/drafts/First Draft.tir")).unwrap(),
            draft_text("laptop", 1)
        );
        assert_eq!(
            fs::read_to_string(root.join("Untitled Screenplay 2/drafts/First Draft.tir")).unwrap(),
            draft_text("desktop", 1)
        );
        assert!(!git.changed(&root).unwrap());
        assert_eq!(backup.now().unwrap().state, State::BackedUp);
        let laptop = dir.0.join("laptop");
        elsewhere(&dir, &laptop, &["pull", "-q", "--ff-only", REMOTE, BRANCH]);
        assert_eq!(library_files(&laptop), library_files(&root));
        backup.finish(|| {});
    }

    #[test]
    fn leaves_an_interrupted_combination_private_when_it_cannot_be_replayed() {
        let stop = |backup: &Backup, git: &Git, root: &Path, plan: &sync::Plan| {
            let _library = lock(&backup.busy);
            sync::combine_with(git, root, BRANCH, plan, |written| {
                if written == 2 {
                    Err(std::io::Error::other("Tir stopped"))
                } else {
                    Ok(())
                }
            })
        };
        // A planned file changed after Tir stopped, as by the writer.
        let dir = TempDir::new();
        let (git, root, _, backup) = diverged(&dir);
        let (ours, theirs, _) = described(&backup);
        let plan = clash_plan(&ours, &theirs);
        stop(&backup, &git, &root, &plan);
        fs::write(root.join("dictionary.txt"), "Brann\nCiarán\n").unwrap();
        let sync::Described::Unfinished { plan: again } = backup.describe() else {
            panic!("the stopped plan was lost");
        };
        assert!(matches!(
            backup.combine(again),
            sync::Combination::Failed { .. }
        ));
        assert!(sync::combining(&root));
        backup.now();
        assert_eq!(head(&git, &root), plan.ours);
        assert_eq!(
            fs::read_to_string(root.join("dictionary.txt")).unwrap(),
            "Brann\nCiarán\n"
        );
        backup.finish(|| {});

        // GitHub's branch as Tir heard it no longer holds the plan's commit.
        let dir = TempDir::new();
        let (git, root, _, backup) = diverged(&dir);
        let (ours, theirs, _) = described(&backup);
        let plan = clash_plan(&ours, &theirs);
        stop(&backup, &git, &root, &plan);
        let base = elsewhere(&dir, &root, &["merge-base", &ours, &theirs]);
        elsewhere(
            &dir,
            &root,
            &["update-ref", "refs/remotes/origin/main", &base],
        );
        assert_eq!(backup.combine(plan), sync::Combination::Stale);
        assert!(sync::combining(&root));
        assert_eq!(head(&git, &root), ours);
        backup.finish(|| {});
    }

    #[test]
    fn pauses_when_githubs_history_and_this_librarys_share_no_beginning() {
        let dir = TempDir::new();
        let (_, root, bare, backup) = backed_up(&dir);
        // The other computer replaced GitHub's history with one of its own.
        let other = dir.0.join("other");
        elsewhere(
            &dir,
            &dir.0,
            &["init", "-q", "--initial-branch", BRANCH, "other"],
        );
        fs::write(other.join("dictionary.txt"), "Aoife\n").unwrap();
        elsewhere(&dir, &other, &["add", "dictionary.txt"]);
        elsewhere(&dir, &other, &["commit", "-q", "-m", "Elsewhere"]);
        elsewhere(
            &dir,
            &other,
            &["push", "-q", "-f", bare.to_str().unwrap(), BRANCH],
        );
        edit(&root, &draft_text("desktop", 1));
        backup.changed();
        assert_eq!(backup.now().unwrap().state, State::Diverged);
        assert!(matches!(backup.describe(), sync::Described::Refused { .. }));
        let status = backup.status();
        assert_eq!(status.state, State::Paused);
        assert!(status.refused.unwrap().contains("don’t share a beginning"));
        // It stays paused while neither history moves.
        assert_eq!(backup.now().unwrap().state, State::Paused);
        backup.finish(|| {});
    }

    #[test]
    fn pauses_with_the_reason_the_page_will_not_combine() {
        let dir = TempDir::new();
        let (_, root, _, backup) = diverged(&dir);
        let (ours, theirs, _) = described(&backup);
        let reason = "Both computers changed “.gitignore”.".to_owned();
        let plan = sync::Plan {
            writes: Vec::new(),
            refused: Some(reason.clone()),
            ..clash_plan(&ours, &theirs)
        };
        assert_eq!(
            backup.combine(plan),
            sync::Combination::Refused {
                reason: reason.clone()
            }
        );
        let status = backup.status();
        assert_eq!(status.state, State::Paused);
        assert_eq!(status.refused, Some(reason.clone()));
        // Asking GitHub again changes nothing while neither history moves.
        assert_eq!(backup.now().unwrap().refused, Some(reason));
        // A new commit here is a new divergence, for the page to plan afresh.
        edit(&root, &draft_text("desktop again", 1));
        backup.changed();
        let status = backup.now().unwrap();
        assert_eq!(status.state, State::Diverged);
        assert_eq!(status.refused, None);
        backup.finish(|| {});
    }

    #[test]
    fn waits_longer_after_each_failure_up_to_five_minutes() {
        let seconds = |failures| retry_pause(&TIMING, failures).as_secs();
        let pauses: Vec<_> = (0..6).map(seconds).collect();
        assert_eq!(pauses, [30, 60, 120, 240, 300, 300]);
        assert_eq!(seconds(u32::MAX), 300);
    }

    #[test]
    fn a_save_while_recording_stays_pending() {
        let dir = TempDir::new();
        let (_, root, bare) = connected(&dir);
        let started = dir.0.join("committing");
        let release = dir.0.join("release");
        // Git that holds its commit until the test releases it.
        let script = format!(
            "for arg; do\n\
             \tif [ \"$arg\" = commit ]; then\n\
             \t\t: > '{}'\n\
             \t\twhile [ ! -e '{}' ]; do sleep 0.02; done\n\
             \tfi\n\
             done",
            started.display(),
            release.display()
        );
        let git = wrapped(&dir, &script);
        let (_, backup, _) = start(&dir, git, timing(Duration::from_secs(3600)));
        wait_until("the first push", || on_github(&dir, &bare) == 1);
        edit(&root, "{\"one\":1}\n");
        backup.changed();
        thread::scope(|threads| {
            let now = threads.spawn(|| backup.now().unwrap());
            wait_until("the commit", || started.exists());
            edit(&root, &draft_text("Saved during a commit", 1));
            backup.changed();
            fs::write(&release, "").unwrap();
            let status = now.join().unwrap();
            assert!(status.pending, "{status:?}");
        });
        assert!(backup.status().pending);
        backup.finish(|| {});
    }

    #[test]
    fn pushes_on_closing_after_recording() {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        let (_, backup, _) = start(&dir, git.clone(), TIMING);
        wait_until("the first push", || on_github(&dir, &bare) == 1);
        edit(&root, &draft_text("Saved at close", 1));
        backup.changed();
        backup.finish(|| {
            assert_eq!(subjects(&git, &root).len(), 2);
            assert_eq!(on_github(&dir, &bare), 2);
        });
    }

    #[test]
    fn closes_behind_an_active_push_and_relaunches_with_the_latest_draft() {
        for (online, budget, final_push) in [
            (false, Duration::from_secs(20), false),
            (true, Duration::ZERO, false),
            (true, Duration::from_secs(20), true),
        ] {
            let dir = TempDir::new();
            let (git, root, bare) = connected(&dir);
            let instance = crate::instance::claim(&dir.0, Some(&root)).unwrap();
            let next_settings = dir.0.join("next-settings");
            let attempts = dir.0.join("pushes");
            let release = dir.0.join("release");
            let answer = if online {
                "exec git-receive-pack"
            } else {
                "echo 'ssh: Could not resolve hostname github.com' >&2; exit 1; :"
            };
            let receive = format!(
                "echo push >> ../pushes; while [ ! -e ../release ]; do sleep 0.02; done; {answer}"
            );
            receive_pack(&dir, Some(&receive));
            let timing = Timing {
                closing: budget,
                ..timing(Duration::from_secs(3600))
            };
            let (_, backup, heard) = start(&dir, git.clone(), timing);
            wait_until("the in-flight push", || attempts.exists());
            let draft = draft_text("The last save at close", 1);
            edit(&root, &draft);
            backup.changed();
            assert!(backup.status().pending, "the push predates the save");
            let late = lock(&heard).len();

            let relaunch = thread::scope(|threads| {
                let closing = threads.spawn(|| backup.finish(|| instance.release()));
                wait_until("the close request", || backup.closing.get().is_some());
                let relaunch = crate::instance::claim(&next_settings, Some(&root));
                fs::write(&release, "").unwrap();
                closing.join().unwrap();
                relaunch
            });
            assert!(matches!(
                relaunch,
                Err(crate::instance::Refused::LibraryOpen)
            ));
            let _reopened = crate::instance::claim(&next_settings, Some(&root)).unwrap();

            assert_eq!(
                fs::read_to_string(&attempts).unwrap().lines().count(),
                if final_push { 2 } else { 1 }
            );
            assert_eq!(
                on_github(&dir, &bare),
                usize::from(online) + usize::from(final_push)
            );
            let path = "HEAD:Salt Line/drafts/First Draft.tir";
            assert_eq!(elsewhere(&dir, &root, &["show", path]), draft.trim_end());
            assert!(!git.changed(&root).unwrap());
            assert_eq!(fully_backed_up(&backup.status()), final_push);
            if !final_push {
                assert!(!lock(&heard)[late..].iter().any(fully_backed_up));
            }

            receive_pack(&dir, None);
            let (_, reopened, _) = start(&dir, git, timing);
            wait_until("relaunch to push the final draft", || {
                fully_backed_up(&reopened.status())
            });
            assert_eq!(elsewhere(&dir, &bare, &["show", path]), draft.trim_end());
            reopened.finish(|| {});
        }
    }

    fn advance_inbound(dir: &TempDir, root: &Path, bare: &Path) -> String {
        let mut ignore = fs::read_to_string(root.join(".gitignore")).unwrap();
        ignore.push_str("\n# On the other computer\n");
        push_files(
            dir,
            &laptop(dir, bare),
            &[
                (".gitignore", Some(&ignore)),
                ("dictionary.txt", Some("Tomás\n")),
            ],
        );
        ignore
    }

    #[test]
    fn brings_in_the_original_changes_after_one_file_was_written() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = backed_up(&dir);
        let before = head(&git, &root);
        let ignore = advance_inbound(&dir, &root, &bare);
        assert_eq!(backup.now().unwrap().state, State::Behind);
        let target = git.heard(&root, BRANCH).unwrap().unwrap();
        let changes = git.diff_changes(&root, &before, &target).unwrap();
        let stopped = {
            let _library = lock(&backup.busy);
            sync::fast_forward_with(&git, &root, BRANCH, None, false, |done| {
                assert_eq!(done, 1);
                assert!(sync::forwarding(&root));
                Err(std::io::Error::other("Stopped after the first write"))
            })
        };
        assert!(matches!(stopped, BroughtIn::Failed { .. }), "{stopped:?}");
        assert_eq!(
            fs::read_to_string(root.join("dictionary.txt")).unwrap(),
            "Tomás\n"
        );
        assert_ne!(fs::read_to_string(root.join(".gitignore")).unwrap(), ignore);
        assert_eq!(head(&git, &root), before);
        assert_eq!(backup.now().unwrap().state, State::Behind);
        assert_eq!(head(&git, &root), before);
        assert_eq!(elsewhere(&dir, &bare, &["rev-parse", BRANCH]), target);
        assert_eq!(
            backup.recover_inbound(),
            Some(BroughtIn::Updated {
                changes,
                moves: Vec::new()
            })
        );
        assert_eq!(head(&git, &root), target);
        assert_eq!(fs::read_to_string(root.join(".gitignore")).unwrap(), ignore);
        assert!(!git.changed(&root).unwrap());
        assert!(!sync::forwarding(&root));
        backup.finish(|| {});
    }

    #[test]
    fn reconciles_a_published_branch_with_its_old_index() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = backed_up(&dir);
        advance_inbound(&dir, &root, &bare);
        assert_eq!(backup.now().unwrap().state, State::Behind);
        let before = head(&git, &root);
        let target = git.heard(&root, BRANCH).unwrap().unwrap();
        let changes = git.diff_changes(&root, &before, &target).unwrap();
        let index_lock = root.join(".git/index.lock");
        let stopped = {
            let _library = lock(&backup.busy);
            fs::write(&index_lock, "").unwrap();
            sync::fast_forward(&git, &root, BRANCH, None, false)
        };
        assert!(matches!(stopped, BroughtIn::Failed { .. }), "{stopped:?}");
        assert_eq!(head(&git, &root), target);
        assert!(
            !git.run(&root, &["diff", "--cached", "--name-only"])
                .unwrap()
                .is_empty()
        );
        assert_eq!(backup.now().unwrap().state, State::Behind);
        assert_eq!(head(&git, &root), target);
        fs::remove_file(index_lock).unwrap();
        assert_eq!(
            backup.recover_inbound(),
            Some(BroughtIn::Updated {
                changes,
                moves: Vec::new()
            })
        );
        assert!(
            git.run(&root, &["diff", "--cached", "--name-only"])
                .unwrap()
                .is_empty()
        );
        assert_eq!(head(&git, &root), target);
        assert!(!git.changed(&root).unwrap());
        assert!(!sync::forwarding(&root));
        backup.finish(|| {});
    }

    #[test]
    fn an_ignored_incoming_path_obstructs_before_any_write() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = backed_up(&dir);
        fs::write(
            root.join(".gitignore"),
            format!("{IGNORE}/dictionary.txt\n"),
        )
        .unwrap();
        backup.changed();
        backup.now();
        let old_ignore = fs::read(root.join(".gitignore")).unwrap();
        advance_inbound(&dir, &root, &bare);
        assert_eq!(backup.now().unwrap().state, State::Behind);
        let before = head(&git, &root);
        // Even when the bytes match, this is the writer's untracked file.
        fs::write(root.join("dictionary.txt"), "Tomás\n").unwrap();
        let result = backup.bring_in(None, false);
        assert!(matches!(result, BroughtIn::Failed { .. }), "{result:?}");
        assert_eq!(head(&git, &root), before);
        assert_eq!(fs::read(root.join(".gitignore")).unwrap(), old_ignore);
        assert_eq!(
            fs::read_to_string(root.join("dictionary.txt")).unwrap(),
            "Tomás\n"
        );
        assert!(!git.changed(&root).unwrap());
        assert!(!sync::forwarding(&root));
        backup.finish(|| {});
    }

    #[test]
    fn keeps_an_unreadable_incoming_journal_and_does_not_commit_the_partial_tree() {
        let dir = TempDir::new();
        let (git, root, bare, backup) = backed_up(&dir);
        let old = head(&git, &root);
        let journal = root.join(".git/tir-forward.json");
        {
            let _library = lock(&backup.busy);
            fs::write(&journal, "{unreadable").unwrap();
            fs::write(root.join("dictionary.txt"), "Partial\n").unwrap();
        }
        assert!(matches!(
            backup.recover_inbound(),
            Some(BroughtIn::Failed { .. })
        ));
        assert_eq!(backup.now().unwrap().state, State::Behind);
        assert_eq!(head(&git, &root), old);
        assert_eq!(on_github(&dir, &bare), 1);
        assert_eq!(fs::read_to_string(journal).unwrap(), "{unreadable");
        backup.finish(|| {});
    }

    #[test]
    fn either_journal_counts_as_unfinished_when_tir_cannot_look_for_it() {
        use std::os::unix::fs::PermissionsExt;
        let dir = TempDir::new();
        let (_, root) = recorded(&dir);
        let repository = root.join(".git");
        fs::set_permissions(&repository, fs::Permissions::from_mode(0o600)).unwrap();
        let unfinished = (sync::forwarding(&root), sync::combining(&root));
        fs::set_permissions(&repository, fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(unfinished, (true, true));
    }
}
