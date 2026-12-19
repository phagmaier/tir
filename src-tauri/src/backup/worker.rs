use super::report::{Publish, Report, Tips};
use super::{
    Backup, COULD_NOT_CONNECT, COULD_NOT_READ, INBOUND_UNFINISHED, Setup, State, Status, commit,
    failed, held_root, owned, prepare, untouched, usable,
};
use crate::git::transfer::Pushed;
use crate::git::tree::{MissingDraft, Standing};
use crate::git::{self, Git, Repository};
use crate::github::{self, Anonymous, Seen};
use crate::sync::Halt;
use crate::{lock, sync};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant};

pub(super) enum Event {
    Changed,
    Now(Sender<Status>),
    Connect {
        url: String,
        reply: Sender<Result<(), String>>,
    },
    Glance,
    BranchMoved,
    Close(Sender<()>),
}

#[derive(Default)]
pub(super) struct FirstCheck {
    finished: Mutex<bool>,
    changed: Condvar,
}

impl FirstCheck {
    fn finish(&self) {
        *lock(&self.finished) = true;
        self.changed.notify_all();
    }

    pub(super) fn wait(&self, within: Duration) {
        let finished = lock(&self.finished);
        drop(
            self.changed
                .wait_timeout_while(finished, within, |finished| !*finished),
        );
    }
}

pub(super) enum Shutdown {
    Closing { requested: Instant },
    Switching,
    Moving,
}

impl Shutdown {
    pub(super) fn refusal(&self) -> &'static str {
        match self {
            Shutdown::Closing { .. } => super::CLOSING,
            Shutdown::Switching => "Tir is opening another library.",
            Shutdown::Moving => "Tir is moving the library.",
        }
    }
}

#[derive(Clone, Copy)]
enum Budget {
    Network,
    Closing(Instant),
}

enum Synced {
    BackedUp,
    Behind,
    LeftForTheRestart,
}

enum Remote {
    Connected(String),
    Unconnected,
    Unread(git::Error),
}

#[derive(PartialEq)]
enum Recorded {
    Nothing,
    Commit,
    WaitingUnread,
}

pub(super) struct Worker {
    setup: Setup,
    first_check: Arc<FirstCheck>,
    last_asked: Option<Instant>,
    anonymous: Arc<Anonymous>,
    report: Arc<Mutex<Report>>,
    publish: Arc<Publish>,
    shutdown: Arc<OnceLock<Shutdown>>,
    record_at: Option<Instant>,
    ask_at: Option<Instant>,
    failures_in_a_row: u32,
    last_failed: Option<Instant>,
}

impl Worker {
    pub(super) fn new(setup: Setup, publish: Arc<Publish>, backup: &Backup) -> Self {
        Worker {
            setup,
            first_check: backup.first_check.clone(),
            last_asked: None,
            anonymous: backup.anonymous.clone(),
            report: backup.report.clone(),
            publish,
            shutdown: backup.shutdown.clone(),
            record_at: None,
            ask_at: None,
            failures_in_a_row: 0,
            last_failed: None,
        }
    }

    pub(super) fn run(mut self, events: Receiver<Event>) {
        self.look_at_launch();
        if self.ask_at.is_none() {
            self.first_check.finish();
        }
        loop {
            let event = match self.wake_at() {
                Some(at) => events.recv_timeout(at.saturating_duration_since(Instant::now())),
                None => events.recv().map_err(|_| RecvTimeoutError::Disconnected),
            };
            match event {
                Ok(Event::Close(stopped)) => {
                    self.close();
                    self.first_check.finish();
                    let _ = stopped.send(());
                    return;
                }
                Err(RecvTimeoutError::Disconnected) => return,
                _ if self.shutdown.get().is_some() => {}
                Ok(Event::Changed) => {
                    self.record_at = Some(Instant::now() + self.setup.timing.quiet);
                }
                Ok(Event::Now(reply)) => {
                    self.record();
                    self.check(Budget::Network);
                    let _ = reply.send(self.status());
                }
                Ok(Event::Glance) => {
                    let recent = self
                        .last_asked
                        .is_some_and(|asked| asked.elapsed() < self.setup.timing.glance_after);
                    if !recent {
                        self.check(Budget::Network);
                    }
                }
                Ok(Event::BranchMoved) => {
                    self.record();
                    self.check(Budget::Network);
                }
                Ok(Event::Connect { url, reply }) => {
                    let connected = self.connect(&url);
                    let done = connected.is_ok();
                    let _ = reply.send(connected);
                    if done {
                        self.record();
                        self.check(Budget::Network);
                    }
                }
                Err(RecvTimeoutError::Timeout) => self.when_due(),
            }
        }
    }

    fn wake_at(&self) -> Option<Instant> {
        if self.shutdown.get().is_some() {
            return None;
        }
        [self.record_at, self.ask_at].into_iter().flatten().min()
    }

    fn when_due(&mut self) {
        let now = Instant::now();
        if self.record_at.is_some_and(|at| at <= now) && self.record() != Recorded::Nothing {
            self.check(Budget::Network);
        }
        if self.ask_at.is_some_and(|at| at <= now) {
            self.check(Budget::Network);
        }
    }

    fn close(&mut self) {
        let &Shutdown::Closing { requested } = self.shutdown.get().expect("backup close requested")
        else {
            return;
        };
        let deadline = requested + self.setup.timing.closing_limit;
        let recorded = self.record();
        let failed_while_closing = self.last_failed.is_some_and(|failed| failed >= requested);
        let may_wait = recorded == Recorded::WaitingUnread || self.status().waiting > 0;
        if !failed_while_closing && Instant::now() < deadline && may_wait {
            self.check(Budget::Closing(deadline));
        }
    }

    fn status(&self) -> Status {
        lock(&self.report).status.clone()
    }

    fn library(&self) -> Result<PathBuf, String> {
        held_root(&self.setup.library).map(Path::to_path_buf)
    }

    fn look_at_launch(&mut self) {
        let root = match self.library() {
            Ok(root) if !untouched(&root) => root,
            Ok(_) => return,
            Err(problem) => return self.update(|status| status.problem = Some(problem)),
        };
        let _library = self.setup.library.one_at_a_time();
        if sync::unfinished(&root) {
            self.refresh_here(&root);
            return;
        }
        let looked = match usable(&self.setup.git, &root) {
            Ok(Repository::None) => Ok(true),
            Ok(_) => owned(&root).and_then(|()| {
                self.setup
                    .git
                    .changed(&root)
                    .map_err(failed(COULD_NOT_READ))
            }),
            Err(problem) => Err(problem),
        };
        let may_have_changed = !matches!(looked, Ok(false));
        if may_have_changed {
            self.record_at = Some(Instant::now() + self.setup.timing.quiet);
        }
        let problem = looked.err();
        lock(&self.report).update(&*self.publish, |report| {
            report.status.problem = problem;
            if may_have_changed {
                report.changes_heard += 1;
            }
        });
        if !matches!(self.refresh_here(&root), Remote::Unconnected) {
            self.ask_at = Some(Instant::now());
        }
    }

    fn record(&mut self) -> Recorded {
        self.record_at = None;
        let root = match self.setup.library.root() {
            Ok(root) => root.to_path_buf(),
            Err(problem) => {
                let problem = problem.to_string();
                self.update(|status| status.problem = Some(problem));
                return Recorded::Nothing;
            }
        };
        let heard_before_staging = lock(&self.report).changes_heard;
        let recorded = {
            let _library = self.setup.library.one_at_a_time();
            match held_root(&self.setup.library) {
                Err(problem) => Err(problem),
                Ok(held) if untouched(held) || sync::unfinished(held) => {
                    return Recorded::Nothing;
                }
                Ok(held) => commit(&self.setup.git, held),
            }
        };
        if recorded.is_err() {
            self.record_at = Some(Instant::now() + self.setup.timing.quiet);
        }
        let made = recorded == Ok(true);
        let had_problem = self.status().problem.is_some();
        let problem = recorded.err();
        let mended = had_problem && problem.is_none();
        let remote = self.refresh(&root);
        lock(&self.report).update(&*self.publish, |report| {
            report.status.problem = problem;
            if report.status.problem.is_none() {
                report.changes_recorded = heard_before_staging;
            }
        });
        if mended && self.status().state != State::Paused {
            self.ask_at = Some(Instant::now());
        }
        match remote {
            Remote::Unread(_) => Recorded::WaitingUnread,
            _ if made => Recorded::Commit,
            _ => Recorded::Nothing,
        }
    }

    fn connect(&mut self, url: &str) -> Result<(), String> {
        let root = self.library()?;
        if !root.is_dir() {
            return Err("The library is not there.".into());
        }
        {
            let _library = self.setup.library.one_at_a_time();
            if sync::unfinished(&root) {
                return Err(INBOUND_UNFINISHED.into());
            }
            prepare(&self.setup.git, &root)?;
            self.setup
                .git
                .connect(&root, url)
                .map_err(failed(COULD_NOT_CONNECT))?;
        }
        self.failures_in_a_row = 0;
        self.update(|status| {
            status.state = State::BackedUp;
            status.reason = None;
            status.private = false;
        });
        self.refresh(&root);
        Ok(())
    }

    fn check(&mut self, budget: Budget) {
        self.ask_github(budget);
        self.first_check.finish();
    }

    fn ask_github(&mut self, budget: Budget) {
        self.ask_at = None;
        let root = match self.library() {
            Ok(root) if root.is_dir() => root,
            Ok(_) => return,
            Err(problem) => return self.update(|status| status.problem = Some(problem)),
        };
        if sync::unfinished(&root) {
            self.refresh(&root);
            return;
        }
        let branch = match usable(&self.setup.git, &root) {
            Ok(Repository::Branch(branch)) => branch,
            Ok(_) => return,
            Err(problem) => {
                self.update(|status| status.problem = Some(problem));
                self.record_at
                    .get_or_insert(Instant::now() + self.setup.timing.first_retry);
                return;
            }
        };
        let remote = self.refresh(&root);
        if self.status().problem.is_some() {
            return;
        }
        match remote {
            Remote::Connected(_) => {}
            Remote::Unconnected => return,
            Remote::Unread(error) => return self.check_failed(&root, Instant::now(), &error),
        }
        let Some(deadline) = self.deadline(budget) else {
            return;
        };
        self.last_asked = Some(Instant::now());
        let answer = self.sync(&root, &branch, deadline);
        self.last_failed = answer.is_err().then(Instant::now);
        self.heard(&root, answer);
    }

    fn deadline(&self, budget: Budget) -> Option<Instant> {
        match budget {
            Budget::Closing(deadline) => (Instant::now() < deadline).then_some(deadline),
            Budget::Network => self
                .shutdown
                .get()
                .is_none()
                .then(|| Instant::now() + self.setup.timing.network_limit),
        }
    }

    fn back_off(&mut self, now: Instant) {
        let pause = self.setup.timing.retry_after(self.failures_in_a_row);
        self.failures_in_a_row = self.failures_in_a_row.saturating_add(1);
        self.ask_at = Some(now + pause);
    }

    fn sync(&mut self, root: &Path, branch: &str, deadline: Instant) -> Result<Synced, git::Error> {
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
        self.confirm_private(root, &address, deadline)?;
        let standing = {
            let _library = self.setup.library.one_at_a_time();
            if sync::unfinished(root) {
                return Ok(Synced::Behind);
            }
            git.standing(root, branch)?
        };
        if standing.behind > 0 {
            return Ok(Synced::Behind);
        }
        if standing.waiting > 0 {
            git.verify_destination(root, &url)?;
            {
                let _library = self.setup.library.one_at_a_time();
                if matches!(
                    self.shutdown.get(),
                    Some(Shutdown::Switching | Shutdown::Moving)
                ) {
                    return Ok(Synced::LeftForTheRestart);
                }
                if sync::unfinished(root) {
                    return Ok(Synced::Behind);
                }
                self.update(|status| status.state = State::Pushing);
            }
            if git.push(root, branch, remaining(deadline)?)? == Pushed::Behind {
                return Ok(Synced::Behind);
            }
        }
        let missing = git.missing_drafts(root, branch)?;
        if let Some(reason) = incomplete(&missing) {
            self.record_at
                .get_or_insert(Instant::now() + self.setup.timing.quiet);
            return Err(git::Error::Refused(reason));
        }
        Ok(Synced::BackedUp)
    }

    fn confirm_private(
        &self,
        root: &Path,
        address: &github::Address,
        deadline: Instant,
    ) -> Result<(), git::Error> {
        let reason = match self.anonymous.sees(root, address, remaining(deadline)?) {
            Seen::Nothing => None,
            Seen::Public => Some(
                "This repository is public. Make it private or connect a different repository."
                    .to_owned(),
            ),
            Seen::Unknown(reason) => Some(format!(
                "Tir could not verify that the repository is private: {reason}"
            )),
        };
        self.update(|status| status.private = reason.is_none());
        reason.map_or(Ok(()), |reason| Err(git::Error::Refused(reason)))
    }

    fn heard(&mut self, root: &Path, answer: Result<Synced, git::Error>) {
        let remote = self.refresh(root);
        if sync::unfinished(root) {
            return;
        }
        let now = Instant::now();
        let answer = match (answer, remote) {
            (Ok(Synced::BackedUp | Synced::Behind), Remote::Unread(error)) => Err(error),
            (answer, _) => answer,
        };
        match answer {
            Ok(Synced::BackedUp) => {
                self.failures_in_a_row = 0;
                self.ask_at = Some(now + self.setup.timing.check_every);
                self.update_if_settled(root, |status| {
                    status.state = State::BackedUp;
                    status.reason = None;
                });
            }
            Ok(Synced::Behind) => match self.heard_behind(root, now) {
                Ok(()) => self.failures_in_a_row = 0,
                Err(error) => self.check_failed(root, now, &error),
            },
            Ok(Synced::LeftForTheRestart) => {}
            Err(error) => self.check_failed(root, now, &error),
        }
    }

    fn check_failed(&mut self, root: &Path, now: Instant, error: &git::Error) {
        self.back_off(now);
        let offline = git::transfer::unreachable(error);
        let reason = error.sentence();
        self.update_if_settled(root, |status| {
            if status.state != State::Paused {
                status.state = if offline {
                    State::Offline
                } else {
                    State::Failing
                };
            }
            status.reason = Some(reason);
        });
    }

    fn heard_behind(&mut self, root: &Path, now: Instant) -> Result<(), git::Error> {
        let git = &self.setup.git;
        let Repository::Branch(branch) = git.repository(root)? else {
            self.ask_at = Some(now + self.setup.timing.check_every);
            return Ok(());
        };
        let standing = git.standing(root, &branch)?;
        let tips = Tips::as_far_as_known(git, root, &branch);
        let github_moved_since_fetch = standing.behind == 0;
        if github_moved_since_fetch {
            self.ask_at = Some(now + self.setup.timing.first_retry);
            return Ok(());
        }
        let only_behind = standing.waiting == 0;
        let refused = known_refusal(git, root, &branch)?.or_else(|| {
            let report = lock(&self.report);
            report
                .refused
                .as_ref()
                .and_then(|refusal| refusal.reason_at(&tips))
        });
        let incoming = git.incoming(root, &branch)?;
        let deleted = git.gone(root, &branch)?;
        self.ask_at = Some(now + self.setup.timing.check_every);
        let _library = self.setup.library.one_at_a_time();
        let moved_while_checking = tips != Tips::as_far_as_known(git, root, &branch);
        if sync::unfinished(root) || moved_while_checking {
            self.ask_at = Some(now + self.setup.timing.first_retry);
            return Ok(());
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
        Ok(())
    }

    fn refresh(&self, root: &Path) -> Remote {
        let _library = self.setup.library.one_at_a_time();
        self.refresh_here(root)
    }

    fn refresh_here(&self, root: &Path) -> Remote {
        let git = &self.setup.git;
        let remote = match git.remote(root) {
            Ok(Some(url)) => Remote::Connected(
                github::parse(&url)
                    .map_or_else(|| "Unverified repository".into(), |address| address.url()),
            ),
            Ok(None) => Remote::Unconnected,
            Err(error) => Remote::Unread(error),
        };
        let forwarding = sync::forward::forwarding(root);
        let combining = sync::combine::combining(root);
        let (remote, standing) = match remote {
            Remote::Connected(address) if !forwarding && !combining => {
                match branch_standing(git, root) {
                    Ok(standing) => (Remote::Connected(address), standing),
                    Err(error) => (Remote::Unread(error), None),
                }
            }
            remote => (remote, None),
        };
        let waiting = standing.as_ref().map_or(0, |standing| standing.waiting);
        self.update(|status| {
            if forwarding {
                status.state = State::Behind;
            } else if combining {
                status.state = State::Diverged;
            } else if let Remote::Unconnected = remote {
                status.state = State::Off;
                status.reason = None;
            } else if let Remote::Connected(_) = remote
                && status.state == State::Off
            {
                status.state = State::BackedUp;
            }
            let shown = match &remote {
                Remote::Connected(address) => Some(address.clone()),
                Remote::Unconnected => None,
                Remote::Unread(_) => return,
            };
            if status.remote != shown {
                status.private = false;
            }
            status.remote = shown;
            status.waiting = waiting;
            status.backed_up = standing.and_then(|standing| standing.backed_up);
        });
        remote
    }

    fn update_if_settled(&self, root: &Path, change: impl FnOnce(&mut Status)) {
        let _library = self.setup.library.one_at_a_time();
        if !sync::unfinished(root) {
            self.update(change);
        }
    }

    fn update(&self, change: impl FnOnce(&mut Status)) {
        lock(&self.report).update(&*self.publish, |report| change(&mut report.status));
    }
}

fn branch_standing(git: &Git, root: &Path) -> Result<Option<Standing>, git::Error> {
    match git.repository(root)? {
        Repository::Branch(branch) => git.standing(root, &branch).map(Some),
        _ => Ok(None),
    }
}

fn known_refusal(git: &Git, root: &Path, branch: &str) -> Result<Option<String>, git::Error> {
    let Some(theirs) = git.heard(root, branch)? else {
        return Ok(None);
    };
    let base = match git.head(root)? {
        Some(head) => match git.merge_base(root, &head, &theirs)? {
            Some(base) if base != theirs => Some(base),
            _ => return Ok(None),
        },
        None => None,
    };
    match sync::validate::incoming_changes(git, root, base.as_deref(), &theirs) {
        Ok(_) => Ok(None),
        Err(Halt::Refused(reason)) => Ok(Some(reason)),
        Err(Halt::Failed(error)) => Err(error),
    }
}

fn remaining(deadline: Instant) -> Result<Duration, git::Error> {
    deadline
        .checked_duration_since(Instant::now())
        .ok_or(git::Error::TimedOut)
}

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
