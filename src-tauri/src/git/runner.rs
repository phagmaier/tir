use super::{Error, Git, INHERITED_OVERRIDES, git_dir, io_failure};
use std::io::{self, Read, Write};
use std::os::fd::AsRawFd;
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::sync::mpsc::{self, Receiver};
use std::thread;
use std::time::{Duration, Instant};

pub(super) const LOCAL: Duration = Duration::from_secs(60);

pub(super) const QUICK: Duration = Duration::from_secs(2);

const UNATTENDED_SETTINGS: &[&str] = &[
    "-c",
    "core.hooksPath=/dev/null",
    "-c",
    "core.fsmonitor=false",
    "-c",
    "maintenance.auto=false",
    "-c",
    "core.attributesFile=/dev/null",
    "-c",
    "core.excludesFile=/dev/null",
    "-c",
    "http.followRedirects=false",
    "-c",
    "advice.graftFileDeprecated=false",
];

pub(super) struct Ran {
    pub(super) status: std::process::ExitStatus,
    pub(super) stdout: Vec<u8>,
    pub(super) stderr: Vec<u8>,
}

impl Git {
    pub(super) fn command(&self, root: &Path) -> Command {
        let mut command = Command::new(&self.program);
        for name in INHERITED_OVERRIDES {
            command.env_remove(name);
        }
        command
            .current_dir(root)
            .env("GIT_DIR", root.join(".git"))
            .env("GIT_WORK_TREE", root)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("LC_ALL", "C")
            .env("GIT_OPTIONAL_LOCKS", "0")
            .env("GIT_NO_REPLACE_OBJECTS", "1")
            .env("GIT_GRAFT_FILE", "/dev/null")
            .env("GIT_NO_LAZY_FETCH", "1")
            .env("GIT_ATTR_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_ALLOW_PROTOCOL", "")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .args(UNATTENDED_SETTINGS);
        if let Some(config) = &self.sandbox {
            command.env("XDG_CONFIG_HOME", config.parent().unwrap_or(config));
        }
        if let Some(folder_lock) = &self.folder_lock {
            let folder_lock = Arc::clone(folder_lock);
            let tir = std::process::id() as libc::pid_t;
            // SAFETY: the child only makes async-signal-safe calls, and
            // allocates nothing, between fork and exec.
            unsafe {
                command.pre_exec(move || {
                    if libc::fcntl(folder_lock.as_raw_fd(), libc::F_SETFD, 0) == -1
                        || libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) == -1
                    {
                        return Err(io::Error::last_os_error());
                    }
                    if libc::getppid() != tir {
                        return Err(io::Error::from_raw_os_error(libc::ESRCH));
                    }
                    Ok(())
                });
            }
        }
        command
    }

    pub(super) fn run(&self, root: &Path, args: &[&str]) -> Result<Vec<u8>, Error> {
        let mut command = self.command_in(root)?;
        command.args(args);
        output(command, self.limit(LOCAL)?)
    }

    pub(super) fn run_with_input(
        &self,
        root: &Path,
        args: &[&str],
        input: Vec<u8>,
    ) -> Result<Vec<u8>, Error> {
        let mut command = self.command_in(root)?;
        command.args(args).stdin(Stdio::piped());
        let ran = exec_with_input(command, input, self.limit(LOCAL)?)?;
        if ran.status.success() {
            Ok(ran.stdout)
        } else {
            Err(failed(&ran))
        }
    }

    pub(super) fn date_query(&self, root: &Path, args: &[&str]) -> Option<Vec<u8>> {
        let deadline = Instant::now() + QUICK;
        let mut command = self.command_in(root).ok()?;
        command.args(args);
        output(command, deadline.checked_duration_since(Instant::now())?).ok()
    }

    pub(super) fn limit(&self, longest: Duration) -> Result<Duration, Error> {
        let Some(deadline) = self.deadline else {
            return Ok(longest);
        };
        match deadline.checked_duration_since(Instant::now()) {
            Some(left) if !left.is_zero() => Ok(left.min(longest)),
            _ => Err(Error::TimedOut),
        }
    }

    pub(super) fn command_in(&self, root: &Path) -> Result<Command, Error> {
        if !root.is_dir() {
            return Err(Error::Io(format!("{} is not a folder", root.display())));
        }
        if git_dir(root)? {
            self.check_local_config(root)?;
        }
        Ok(self.command(root))
    }

    pub(super) fn text(&self, root: &Path, args: &[&str]) -> Result<String, Error> {
        self.run(root, args)
            .map(|bytes| String::from_utf8_lossy(&bytes).trim_end().to_owned())
    }
}

pub(super) fn failed(ran: &Ran) -> Error {
    Error::Failed {
        code: ran.status.code(),
        message: said(&String::from_utf8_lossy(&ran.stderr)),
    }
}

pub(super) fn output(command: Command, limit: Duration) -> Result<Vec<u8>, Error> {
    let ran = exec(command, limit)?;
    if ran.status.success() {
        Ok(ran.stdout)
    } else {
        Err(failed(&ran))
    }
}

pub(super) fn none_on_exit_one<T>(result: Result<T, Error>) -> Result<Option<T>, Error> {
    match result {
        Ok(value) => Ok(Some(value)),
        Err(Error::Failed { code: Some(1), .. }) => Ok(None),
        Err(error) => Err(error),
    }
}

pub(super) fn exec(command: Command, limit: Duration) -> Result<Ran, Error> {
    exec_with_input(command, Vec::new(), limit)
}

fn exec_with_input(mut command: Command, input: Vec<u8>, limit: Duration) -> Result<Ran, Error> {
    let deadline = Instant::now() + limit;
    let mut child = command
        .process_group(0)
        .spawn()
        .map_err(|error| match error.kind() {
            io::ErrorKind::NotFound => Error::Missing,
            _ => io_failure(error),
        })?;
    if let Some(mut stdin) = child.stdin.take() {
        thread::spawn(move || stdin.write_all(&input));
    }
    let stdout = read_in_thread(child.stdout.take());
    let stderr = read_in_thread(child.stderr.take());
    let result = (|| {
        let stdout = read_before(stdout, deadline)?;
        let stderr = read_before(stderr, deadline)?;
        let status = wait(&mut child, deadline)?;
        Ok(Ran {
            status,
            stdout,
            stderr,
        })
    })();
    if result.is_err() {
        // SAFETY: process_group(0) made this child's PID its group ID.
        // It has not been reaped on an error, so the ID cannot be recycled.
        unsafe { libc::kill(-(child.id() as i32), libc::SIGKILL) };
        let _ = child.wait();
    }
    result
}

fn read_in_thread(pipe: Option<impl Read + Send + 'static>) -> Receiver<io::Result<Vec<u8>>> {
    let (send, receive) = mpsc::sync_channel(1);
    thread::spawn(move || {
        let mut bytes = Vec::new();
        let result = match pipe {
            Some(mut pipe) => pipe.read_to_end(&mut bytes).map(|_| bytes),
            None => Ok(bytes),
        };
        let _ = send.send(result);
    });
    receive
}

fn read_before(pipe: Receiver<io::Result<Vec<u8>>>, deadline: Instant) -> Result<Vec<u8>, Error> {
    pipe.recv_timeout(deadline.saturating_duration_since(Instant::now()))
        .map_err(|error| match error {
            mpsc::RecvTimeoutError::Timeout => Error::TimedOut,
            mpsc::RecvTimeoutError::Disconnected => {
                Error::Io("Git's output could not be read.".into())
            }
        })?
        .map_err(io_failure)
}

fn wait(child: &mut Child, deadline: Instant) -> Result<std::process::ExitStatus, Error> {
    let mut pause = Duration::from_millis(1);
    loop {
        if let Some(status) = child.try_wait().map_err(io_failure)? {
            return Ok(status);
        }
        let now = Instant::now();
        if now >= deadline {
            return Err(Error::TimedOut);
        }
        thread::sleep(pause.min(deadline - now));
        pause = (pause * 2).min(Duration::from_millis(50));
    }
}

pub(super) fn said(stderr: &str) -> String {
    let lines: Vec<&str> = stderr
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with("hint:"))
        .map(|line| {
            line.strip_prefix("fatal: ")
                .or_else(|| line.strip_prefix("error: "))
                .unwrap_or(line)
        })
        .collect();
    let mut message = String::new();
    for line in lines.into_iter().map(redact) {
        if !message.is_empty() {
            let ended = message.ends_with(['.', '!', '?', ':', '…']);
            if !ended && line.starts_with(|c: char| c.is_uppercase()) {
                message.push('.');
            }
            message.push(' ');
        }
        message.push_str(&line);
    }
    const LONGEST: usize = 400;
    if message.len() > LONGEST {
        let mut end = LONGEST;
        while !message.is_char_boundary(end) {
            end -= 1;
        }
        message.truncate(end);
        message.push('…');
    }
    message
}

fn redact(text: &str) -> String {
    let mut kept = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find("://") {
        let (head, tail) = rest.split_at(at + 3);
        kept.push_str(head);
        let scheme = head[..at]
            .rsplit(|c: char| !c.is_ascii_alphabetic())
            .next()
            .unwrap_or("")
            .to_ascii_lowercase();
        let word_end = tail
            .find(|c: char| c.is_whitespace() || c == '\'' || c == '"')
            .unwrap_or(tail.len());
        let (url, after) = tail.split_at(word_end);
        let url = url.split(['?', '#']).next().unwrap_or("");
        let end = url.find('/').unwrap_or(url.len());
        let authority = &url[..end];
        match authority.rfind('@') {
            Some(at) if scheme == "http" || scheme == "https" || authority[..at].contains(':') => {
                kept.push_str(&authority[at + 1..]);
            }
            _ => kept.push_str(authority),
        }
        kept.push_str(&url[end..]);
        rest = after;
    }
    kept.push_str(rest);
    kept
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::Repository;
    use crate::test_support::{TempDir, library_in, missing, sandboxed};
    use std::fs;
    use std::path::PathBuf;

    #[test]
    fn stays_in_the_library_inside_another_repository() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let outer = dir.0.join("outer");
        fs::create_dir(&outer).unwrap();
        git.run(&outer, &["init", "-q"]).unwrap();
        let root = library_in(&outer);
        assert_eq!(git.repository(&root), Ok(Repository::None));
        git.init(&root).unwrap();
        git.commit(&root).unwrap();
        assert_eq!(git.subjects(&root), ["Back up Salt Line"]);
        assert!(git.subjects(&outer).is_empty());
        assert_eq!(
            git.text(&outer, &["status", "--porcelain"]).unwrap(),
            "?? Screenplays/"
        );
    }

    #[test]
    fn names_only_the_librarys_repository_whatever_the_environment_says() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library_in(&dir.0);
        let command = git.command(&root);
        let envs: Vec<_> = command.get_envs().collect();
        for name in INHERITED_OVERRIDES {
            let value = envs
                .iter()
                .find(|(key, _)| key == name)
                .map(|(_, value)| *value);
            let expected = match *name {
                "GIT_DIR" => Some(root.join(".git")),
                "GIT_WORK_TREE" => Some(root.clone()),
                _ => None,
            };
            assert_eq!(
                value.map(|value| value.map(PathBuf::from)),
                Some(expected),
                "{name}"
            );
        }
    }

    #[test]
    fn reports_a_missing_git() {
        let dir = TempDir::new();
        let git = missing(&dir);
        let root = library_in(&dir.0);
        fs::create_dir(root.join(".git")).unwrap();
        assert_eq!(git.repository(&root), Err(Error::Missing));
        assert_eq!(git.commit(&root), Err(Error::Missing));
        assert_eq!(
            Error::Missing.to_string(),
            "Tir could not find git on this machine."
        );
    }

    #[test]
    fn a_library_folder_that_is_gone_is_not_missing_git() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let gone = dir.0.join("gone");
        assert!(matches!(git.run(&gone, &["status"]), Err(Error::Io(_))));
    }

    #[test]
    fn stops_a_command_that_takes_too_long() {
        let started = Instant::now();
        let mut command = Command::new("sleep");
        command
            .arg("10")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        assert_eq!(
            output(command, Duration::from_millis(200)),
            Err(Error::TimedOut)
        );
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn stops_waiting_when_a_helper_outlives_git_and_holds_its_pipes() {
        let started = Instant::now();
        let mut command = Command::new("sh");
        command
            .args(["-c", "sleep 10 &"])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        assert_eq!(
            output(command, Duration::from_millis(200)),
            Err(Error::TimedOut)
        );
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn leaves_out_the_login_an_address_carries() {
        assert_eq!(
            said(
                "fatal: unable to access 'https://mara:ghp_secret@github.com/mara/s.git/': The requested URL returned error: 403\n"
            ),
            "unable to access 'https://github.com/mara/s.git/': The requested URL returned error: 403"
        );
        assert_eq!(
            redact("https://ghp_secret@github.com/mara/s.git"),
            "https://github.com/mara/s.git"
        );
        assert_eq!(
            redact("ssh://git:pass@example.com/s.git"),
            "ssh://example.com/s.git"
        );
    }

    #[test]
    fn keeps_addresses_that_carry_no_secret() {
        for kept in [
            "ssh://git@github.com/mara/s.git",
            "git@github.com:mara/s.git",
            "https://github.com/mara/s.git",
            "/home/mara/s.git",
            "",
        ] {
            assert_eq!(redact(kept), kept);
        }
    }

    #[test]
    fn keeps_what_git_said_without_its_hints() {
        assert_eq!(
            said(
                "error: failed to push some refs to 'x'\nhint: Updates were rejected\nhint: use git pull\n"
            ),
            "failed to push some refs to 'x'"
        );
        assert_eq!(
            said(
                "fatal: '/r.git' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.\n"
            ),
            "'/r.git' does not appear to be a git repository. Could not read from remote repository. Please make sure you have the correct access rights and the repository exists."
        );
        assert_eq!(
            said(
                "ssh: Could not resolve hostname github.com: Temporary failure in name resolution\nfatal: Could not read from remote repository.\n"
            ),
            "ssh: Could not resolve hostname github.com: Temporary failure in name resolution. Could not read from remote repository."
        );
    }
}
