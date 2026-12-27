mod report;
#[cfg(test)]
mod tests;
mod worker;

use crate::backup_open::{Destination, Phase, Staged};
use crate::git::coverage::Coverage;
use crate::git::{self, Git, Operation, Repository};
use crate::github::{self, Anonymous, Seen};
use crate::library_move::{Mover, Outcome};
use crate::sync::forward::{BroughtIn, Keep};
use crate::sync::{self, Halt};
use crate::{instance, library, lock, settings};
use report::{Publish, Refusal, Report, Tips};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::thread;
use std::time::{Duration, Instant};
use worker::{Event, Shutdown, Worker};

#[derive(Clone, Copy, Debug)]
pub(crate) struct Timing {
    pub(crate) quiet: Duration,
    pub(crate) check_every: Duration,
    pub(crate) first_retry: Duration,
    pub(crate) longest_retry: Duration,
    pub(crate) network_limit: Duration,
    pub(crate) glance_after: Duration,
    pub(crate) closing_limit: Duration,
}

const A_MOMENT: Duration = Duration::from_millis(100);

pub(crate) const TIMING: Timing = Timing {
    quiet: Duration::from_secs(3 * 60),
    check_every: Duration::from_secs(5 * 60),
    first_retry: Duration::from_secs(30),
    longest_retry: Duration::from_secs(5 * 60),
    network_limit: git::transfer::NETWORK,
    glance_after: Duration::from_secs(30),
    closing_limit: Duration::from_secs(60),
};

impl Timing {
    fn retry_after(&self, failures: u32) -> Duration {
        self.first_retry
            .saturating_mul(2u32.saturating_pow(failures))
            .min(self.longest_retry)
    }
}

#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) enum State {
    #[default]
    Off,
    BackedUp,
    Pushing,
    Offline,
    Failing,
    Behind,
    Diverged,
    Paused,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Status {
    pub(crate) state: State,
    pub(crate) remote: Option<String>,
    pub(crate) waiting: u32,
    pub(crate) pending: bool,
    pub(crate) checking: bool,
    pub(crate) backed_up: Option<f64>,
    pub(crate) reason: Option<String>,
    pub(crate) problem: Option<String>,
    pub(crate) private: bool,
    pub(crate) incoming: Vec<String>,
    pub(crate) deleted: Vec<String>,
    pub(crate) refused: Option<String>,
    pub(crate) version: u64,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "result", rename_all = "camelCase")]
pub(crate) enum Checked {
    Connected,
    NotGitHub,
    Offline { reason: String },
    Unreachable { reason: String },
    Public,
    Unknown { reason: String },
    Holds,
    Problem { reason: String },
}

pub(crate) struct Setup {
    pub(crate) git: Git,
    pub(crate) library: library::Handle,
    pub(crate) timing: Timing,
}

pub(crate) struct Backup {
    events: Sender<Event>,
    report: Arc<Mutex<Report>>,
    publish: Weak<Publish>,
    shutdown: Arc<OnceLock<Shutdown>>,
    git: Git,
    library: library::Handle,
    anonymous: Arc<Anonymous>,
    connecting: Mutex<()>,
    switching: Mutex<Option<instance::Lock>>,
}

impl Backup {
    pub(crate) fn start(
        setup: Setup,
        anonymous: Anonymous,
        publish: impl Fn(&Status) + Send + Sync + 'static,
    ) -> Self {
        let (events, received) = mpsc::channel();
        let publish: Arc<Publish> = Arc::new(publish);
        let backup = Backup {
            events,
            report: Arc::default(),
            publish: Arc::downgrade(&publish),
            shutdown: Arc::default(),
            git: setup.git.clone(),
            library: setup.library.clone(),
            anonymous: Arc::new(anonymous),
            connecting: Mutex::default(),
            switching: Mutex::default(),
        };
        let worker = Worker::new(setup, publish, &backup);
        thread::Builder::new()
            .name("backup".into())
            .spawn(move || worker.run(received))
            .expect("Tir could not start its backup thread");
        backup
    }

    pub(crate) fn changed(&self) {
        let mut report = lock(&self.report);
        if let Some(publish) = self.publish.upgrade()
            && self.events.send(Event::Changed).is_ok()
        {
            report.changed(&*publish);
        }
    }

    pub(crate) fn now(&self) -> Option<Status> {
        let (reply, answer) = mpsc::channel();
        self.events.send(Event::Now(reply)).ok()?;
        answer.recv().ok()
    }

    pub(crate) fn glance(&self) {
        let _ = self.events.send(Event::Glance);
    }

    pub(crate) fn bring_in(&self, keep: &Keep) -> BroughtIn {
        self.with_library(|root| {
            let brought = self.bring_in_here(root, keep);
            self.report_brought_in(root, &brought);
            brought
        })
        .unwrap_or_else(|reason| BroughtIn::Failed { reason })
    }

    pub(crate) fn recover_inbound(&self) -> Option<BroughtIn> {
        let root = self.library.root().ok()?;
        let _library = self.library.one_at_a_time();
        if !sync::forward::forwarding(root) {
            return None;
        }
        let brought = match held_root(&self.library) {
            Ok(root) => sync::forward::recover_forward(&self.git, root)?,
            Err(reason) => BroughtIn::Failed { reason },
        };
        self.report_brought_in(root, &brought);
        Some(brought)
    }

    fn with_library<T>(&self, work: impl FnOnce(&Path) -> T) -> Result<T, String> {
        let root = held_root(&self.library)?;
        let _library = self.library.one_at_a_time();
        Ok(work(root))
    }

    fn report_brought_in(&self, root: &Path, brought: &BroughtIn) {
        let inbound_unfinished = sync::forward::forwarding(root);
        let up_to_date = matches!(brought, BroughtIn::Updated { .. } | BroughtIn::UpToDate);
        let standing = if up_to_date && let Ok(Repository::Branch(branch)) = usable(&self.git, root)
        {
            self.git.standing(root, &branch).ok()
        } else {
            None
        };
        let caught_up = standing.filter(|standing| standing.behind == 0);
        self.update_report(|report| {
            let status = &mut report.status;
            match brought {
                BroughtIn::Refused { reason } => {
                    status.state = State::Paused;
                    status.refused = Some(reason.clone());
                }
                BroughtIn::Diverged => status.state = State::Diverged,
                BroughtIn::Failed { reason } => {
                    if inbound_unfinished {
                        status.state = State::Behind;
                        status.waiting = 0;
                        status.backed_up = None;
                    }
                    status.reason = Some(reason.clone());
                }
                _ => {
                    if status.state == State::Behind
                        && let Some(standing) = caught_up
                    {
                        status.state = State::BackedUp;
                        status.waiting = standing.waiting;
                        status.backed_up = standing.backed_up;
                        status.reason = None;
                    }
                }
            }
        });
        if up_to_date {
            let _ = self.events.send(Event::BranchMoved);
        }
    }

    fn bring_in_here(&self, root: &Path, keep: &Keep) -> BroughtIn {
        if let Some(brought) = sync::forward::recover_forward(&self.git, root) {
            return brought;
        }
        let branch = match self.recorded_branch(root) {
            Ok(Some(branch)) => branch,
            Ok(None) => return BroughtIn::UpToDate,
            Err(reason) => return BroughtIn::Failed { reason },
        };
        if sync::combine::combining(root) {
            return BroughtIn::Diverged;
        }
        sync::forward::fast_forward(&self.git, root, &branch, keep)
    }

    pub(crate) fn describe(&self) -> sync::describe::Described {
        let looked = self.with_library(|root| {
            let was_combining = sync::combine::combining(root);
            let (described, tips) = self.describe_here(root);
            let already_combined = was_combining && !sync::combine::combining(root);
            (described, tips, already_combined)
        });
        let (described, tips, already_combined) = match looked {
            Ok(looked) => looked,
            Err(reason) => return sync::describe::Described::Failed { reason },
        };
        if already_combined {
            self.combined();
        }
        if let sync::describe::Described::Refused { reason } = &described
            && let Some(Tips {
                ours: Some(ours),
                theirs: Some(theirs),
            }) = tips
        {
            self.update_report(|report| {
                report.pause(Refusal {
                    ours,
                    theirs,
                    reason: reason.clone(),
                })
            });
        }
        described
    }

    fn describe_here(&self, root: &Path) -> (sync::describe::Described, Option<Tips>) {
        if sync::forward::forwarding(root) {
            let reason = INBOUND_UNFINISHED.into();
            return (sync::describe::Described::Failed { reason }, None);
        }
        let branch = match self.recorded_branch(root) {
            Ok(Some(branch)) => branch,
            Ok(None) => return (sync::describe::Described::UpToDate, None),
            Err(reason) => return (sync::describe::Described::Failed { reason }, None),
        };
        let described = sync::describe::describe(&self.git, root, &branch);
        (
            described,
            Some(Tips::as_far_as_known(&self.git, root, &branch)),
        )
    }

    pub(crate) fn combine(&self, plan: sync::combine::Plan) -> sync::combine::Combination {
        let combined = match self.with_library(|root| self.combine_here(root, &plan)) {
            Ok(combined) => combined,
            Err(reason) => return sync::combine::Combination::Failed { reason },
        };
        match &combined {
            sync::combine::Combination::Refused { reason } => self.update_report(|report| {
                report.pause(Refusal {
                    ours: plan.ours,
                    theirs: plan.theirs,
                    reason: reason.clone(),
                })
            }),
            sync::combine::Combination::Combined { .. } => self.combined(),
            _ => {}
        }
        combined
    }

    fn combined(&self) {
        self.update_report(|report| {
            if report.status.state == State::Diverged {
                report.status.state = State::BackedUp;
                report.status.incoming.clear();
            }
        });
        let _ = self.events.send(Event::BranchMoved);
    }

    fn combine_here(&self, root: &Path, plan: &sync::combine::Plan) -> sync::combine::Combination {
        if sync::forward::forwarding(root) {
            let reason = INBOUND_UNFINISHED.into();
            return sync::combine::Combination::Failed { reason };
        }
        match usable(&self.git, root) {
            Ok(Repository::Branch(branch)) => {
                sync::combine::combine(&self.git, root, &branch, plan)
            }
            Ok(_) => sync::combine::Combination::Stale,
            Err(reason) => sync::combine::Combination::Failed { reason },
        }
    }

    fn update_report(&self, change: impl FnOnce(&mut Report)) {
        if let Some(publish) = self.publish.upgrade() {
            lock(&self.report).update(&*publish, change);
        }
    }

    fn recorded_branch(&self, root: &Path) -> Result<Option<String>, String> {
        let Repository::Branch(branch) = usable(&self.git, root)? else {
            return Ok(None);
        };
        match self.git.remote(root) {
            Ok(Some(url)) if github::parse(&url).is_some() => {}
            Ok(_) => return Ok(None),
            Err(error) => return Err(failure(COULD_NOT_READ, &error)),
        }
        if sync::unfinished(root) || untouched(root) {
            return Ok(Some(branch));
        }
        let heard = lock(&self.report).changes_heard;
        commit(&self.git, root)?;
        let mut report = lock(&self.report);
        report.changes_recorded = report.changes_recorded.max(heard);
        Ok(Some(branch))
    }

    pub(crate) fn status(&self) -> Status {
        lock(&self.report).status.clone()
    }

    pub(crate) fn coverage(&self, folder: &str, draft: Option<&str>) -> Coverage {
        if !library::names::is_visible_entry(folder)
            || !draft.is_none_or(library::names::is_visible_entry)
        {
            return Coverage::Unknown;
        }
        let Ok(root) = held_root(&self.library) else {
            return Coverage::Unknown;
        };
        let branch = match usable(&self.git, root) {
            Ok(Repository::Branch(branch)) => branch,
            Ok(Repository::None) => return Coverage::None,
            _ => return Coverage::Unknown,
        };
        match self.git.remote(root) {
            Ok(Some(url)) if github::parse(&url).is_some() => {}
            Ok(None) => return Coverage::None,
            _ => return Coverage::Unknown,
        }
        match draft {
            Some(draft) => {
                let path = library::names::draft_path(folder, draft);
                self.git.draft_coverage(root, &branch, &path)
            }
            None => self.git.project_coverage(root, &branch, folder),
        }
        .unwrap_or(Coverage::Unknown)
    }

    pub(crate) fn connect(&self, pasted: &str) -> Checked {
        let _one_at_a_time = lock(&self.connecting);
        let Some(address) = github::parse(pasted) else {
            return Checked::NotGitHub;
        };
        let root = match held_root(&self.library) {
            Ok(root) => root,
            Err(reason) => return Checked::Problem { reason },
        };
        let url = address.url();
        let tips = match self.git.branch_tips(root, &url, git::transfer::NETWORK) {
            Ok(tips) => tips,
            Err(error) => return unreached(&error),
        };
        match self.anonymous.sees(root, &address, git::transfer::NETWORK) {
            Seen::Public => return Checked::Public,
            Seen::Unknown(reason) => return Checked::Unknown { reason },
            Seen::Nothing => {}
        }
        if !tips.is_empty()
            && let Err(refused) = self.library_holds(root, &tips)
        {
            return refused;
        }
        let (reply, answer) = mpsc::channel();
        let connected = self
            .events
            .send(Event::Connect { url, reply })
            .ok()
            .and_then(|()| answer.recv().ok());
        match connected {
            Some(Ok(())) => Checked::Connected,
            Some(Err(reason)) => Checked::Problem { reason },
            None => Checked::Problem {
                reason: CLOSING.into(),
            },
        }
    }

    fn library_holds(&self, root: &Path, tips: &[String]) -> Result<(), Checked> {
        let _library = self.library.one_at_a_time();
        for tip in tips {
            match self.git.holds(root, tip) {
                Ok(true) => {}
                Ok(false) => return Err(Checked::Holds),
                Err(error) => {
                    let reason = failure(COULD_NOT_READ, &error);
                    return Err(Checked::Problem { reason });
                }
            }
        }
        usable(&self.git, root)
            .and_then(|_| owned(root))
            .map_err(|reason| Checked::Problem { reason })
    }

    pub(crate) fn open_existing(
        &self,
        config: &Path,
        pasted: &str,
        pick: impl FnOnce() -> Result<Option<PathBuf>, String>,
        confirm: impl FnOnce(&Path, &str) -> bool,
    ) -> Result<bool, String> {
        let _one_at_a_time = lock(&self.connecting);
        let address = github::parse(pasted).ok_or("Paste the address of a GitHub repository.")?;
        let current = held_root(&self.library)?;
        let Some(destination) = Destination::choose(current, config, pick)? else {
            return Ok(false);
        };
        let mut stage = Staged::new(&destination)?;
        let root = stage.library()?;
        self.require_private(&root, &address)?;
        let url = address.url();
        self.check_out_backup(&mut stage, &root, &url)?;
        if !confirm(&destination.path, &url) {
            return Ok(false);
        }
        self.require_private(&stage.library()?, &address)?;
        let mut switching = lock(&self.switching);
        if self.shutdown.get().is_some() {
            return Err(CLOSING.into());
        }
        let _library = self.library.one_at_a_time();
        held_root(&self.library)?;
        *switching = Some(stage.install(&destination, config)?);
        self.shutdown.get_or_init(|| Shutdown::Switching);
        Ok(true)
    }

    fn check_out_backup(&self, stage: &mut Staged, root: &Path, url: &str) -> Result<(), String> {
        let git = stage.git(&self.git)?;
        let could_not_open = failed(COULD_NOT_OPEN);
        git.prepare_backup(root, url).map_err(could_not_open)?;
        stage.checkpoint(Phase::Prepared);
        let default = git.download_backup(root).map_err(could_not_open)?;
        stage.checkpoint(Phase::Downloaded {
            branch: &default.name,
        });
        sync::validate::check_tree(&git, root, &default.tip).map_err(|halt| match halt {
            Halt::Refused(reason) => reason,
            Halt::Failed(error) => could_not_open(error),
        })?;
        let recordable = git.tracked_paths(root, &default.tip);
        git.checkout_backup(root, &default)
            .map_err(could_not_open)?;
        if let Ok(tracked) = recordable {
            stage.checkpoint(Phase::CheckedOut {
                branch: &default.name,
                tracked: &tracked,
            });
        }
        owned(root)?;
        crate::backup_open::check_project_folders(root)?;
        if git.changed(root).map_err(could_not_open)? {
            return Err("The destination cannot store the files in this backup as named.".into());
        }
        Ok(())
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

    pub(crate) fn move_library(
        &self,
        mover: &Mover,
        location: Option<&Path>,
        name: &str,
        waiting: impl FnOnce(),
    ) -> Result<Outcome, String> {
        let _one_at_a_time = lock(&self.connecting);
        let _switching = lock(&self.switching);
        if let Some(shutdown) = self.shutdown.get() {
            return Err(shutdown.refusal().into());
        }
        let root = held_root(&self.library)?;
        {
            let _library = self.library.one_at_a_time();
            mover.plan(root, location, name)?;
        }
        self.shutdown.get_or_init(|| Shutdown::Moving);
        if let Some(stopping) = self.close_worker()
            && stopping.recv_timeout(A_MOMENT) == Err(RecvTimeoutError::Timeout)
        {
            waiting();
            let _ = stopping.recv();
        }
        let _library = self.library.one_at_a_time();
        Ok(match held_root(&self.library) {
            Ok(root) => mover.carry_out(root, location, name),
            Err(reason) => Outcome::Explained {
                title: "Tir could not move the library",
                message: format!("{reason} Nothing was moved."),
            },
        })
    }

    pub(crate) fn write_settings(&self, dir: &Path, text: &str) -> Result<(), String> {
        let _switching = lock(&self.switching);
        if let Some(shutdown) = self.shutdown.get() {
            return Err(shutdown.refusal().into());
        }
        settings::write(dir, text).map_err(|error| error.to_string())
    }

    pub(crate) fn finish(&self, done: impl FnOnce()) {
        if let Some(stopping) = self.stop() {
            let _ = stopping.recv();
        }
        lock(&self.switching).take();
        done();
    }

    fn stop(&self) -> Option<Receiver<()>> {
        {
            let _switching = lock(&self.switching);
            self.shutdown.get_or_init(|| Shutdown::Closing {
                requested: Instant::now(),
            });
        }
        self.close_worker()
    }

    fn close_worker(&self) -> Option<Receiver<()>> {
        let (stopped, stopping) = mpsc::channel();
        self.events
            .send(Event::Close(stopped))
            .ok()
            .map(|()| stopping)
    }
}

const INBOUND_UNFINISHED: &str =
    "Tir must finish bringing in changes before recording the library again.";
const NO_GIT: &str = "Tir could not find git on this machine, so it cannot back up the library.";
const CLOSING: &str = "Tir is closing.";
const COULD_NOT_READ: &str = "Tir could not read the library's git repository.";
const COULD_NOT_RECORD: &str = "Tir could not record the library's changes in git.";
const COULD_NOT_PREPARE: &str = "Tir could not make the library a git repository.";
const COULD_NOT_CONNECT: &str = "Tir could not connect the repository.";
const COULD_NOT_OPEN: &str = "Tir could not open the backup.";

fn unreached(error: &git::Error) -> Checked {
    let reason = error.sentence();
    match error {
        _ if git::transfer::unreachable(error) => Checked::Offline { reason },
        git::Error::Missing => Checked::Problem {
            reason: NO_GIT.into(),
        },
        _ => Checked::Unreachable { reason },
    }
}

fn held_root(library: &library::Handle) -> Result<&Path, String> {
    library.checked_root().map_err(|error| error.to_string())
}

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
        Err(error) => Err(failure(COULD_NOT_READ, &error)),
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

fn prepare(git: &Git, root: &Path) -> Result<(), String> {
    let repository = usable(git, root)?;
    owned(root)?;
    match repository {
        Repository::None => git.init(root),
        _ => git.ignore(root),
    }
    .map_err(failed(COULD_NOT_PREPARE))
}

fn commit(git: &Git, root: &Path) -> Result<bool, String> {
    prepare(git, root)?;
    git.commit(root)
        .map(|message| message.is_some())
        .map_err(failed(COULD_NOT_RECORD))
}

fn failed(what: &'static str) -> impl Fn(git::Error) -> String + Copy {
    move |error| failure(what, &error)
}

fn failure(what: &str, error: &git::Error) -> String {
    match error {
        git::Error::Missing => NO_GIT.into(),
        git::Error::Refused(_) => error.sentence(),
        _ => format!("{what} {}", error.sentence()),
    }
}
