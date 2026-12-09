//! The system's git, run in the library (architecture, "Backup"). Each
//! command is an argument list, never a shell line, with the library as its
//! work tree and the library's `.git` as its repository whatever the
//! environment says, so git never finds or changes a repository outside the
//! library. Git is never asked to wait for anyone: its input is empty, it may
//! not prompt on a terminal, and each command is stopped after a time limit.
//! Only the Git settings Tir needs are used; see "Backup" in the architecture.
//! A missing git, a failure and a command stopped for taking too long each
//! come back as an `Error`.

use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::fmt;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::os::fd::AsRawFd;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::MetadataExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::thread;
use std::time::{Duration, Instant};

/// How long a command that stays on this machine may take.
const LOCAL: Duration = Duration::from_secs(60);
const QUICK: Duration = Duration::from_secs(2);

/// How long a command that talks to GitHub may take, a first backup of a
/// large library over a slow line included.
pub const NETWORK: Duration = Duration::from_secs(120);

/// The remote Tir pushes to, which a clone of the library names too.
pub const REMOTE: &str = "origin";

/// Use OpenSSH's keys, agent and host settings without waiting for input.
const SSH: &str = "ssh -o BatchMode=yes -o ConnectTimeout=20";

/// The branch Tir makes when it makes the library a repository.
pub const BRANCH: &str = "main";

/// The draft files, not the project file or Fountain copies.
const DRAFT_PATHS: &str = ":(glob)*/drafts/*.tir";

/// Hidden names, which Tir never gives but `IGNORE` lets through: a hidden
/// top folder's files, and hidden files among drafts, such as an editor's
/// lock or another system's metadata. Backup leaves them out, as a library
/// may hold hidden entries, rather than refuse to record the library.
const HIDDEN: [&str; 2] = [":(exclude,glob).*/**", ":(exclude,glob)*/drafts/.*"];

/// Inherited overrides that can change the repository, config or client
/// selected by Tir, or the meaning of its pathspecs.
const ELSEWHERE: &[&str] = &[
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_NAMESPACE",
    "GIT_CEILING_DIRECTORIES",
    "GIT_DISCOVERY_ACROSS_FILESYSTEM",
    "GIT_PREFIX",
    "GIT_CONFIG",
    "GIT_CONFIG_SYSTEM",
    "GIT_CONFIG_PARAMETERS",
    "GIT_CONFIG_COUNT",
    "GIT_ATTR_SOURCE",
    "GIT_EXEC_PATH",
    "GIT_TEMPLATE_DIR",
    "GIT_EXTERNAL_DIFF",
    "GIT_SSH",
    "GIT_SSH_COMMAND",
    "GIT_SSH_VARIANT",
    "GIT_SSL_NO_VERIFY",
    "GIT_LITERAL_PATHSPECS",
    "GIT_GLOB_PATHSPECS",
    "GIT_NOGLOB_PATHSPECS",
    "GIT_ICASE_PATHSPECS",
];

/// Defaults for unattended Git. No hooks, filesystem monitor, automatic
/// maintenance, ambient attributes or excludes, or HTTP redirects.
const QUIET: &[&str] = &[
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
];

/// The library's `.gitignore`, written when Tir makes the library a
/// repository: git records only the files Tir makes (architecture, "Library
/// on disk"), so nothing else put in the library reaches GitHub, nor does a
/// file left part-written by a crash (`*.tmp`; architecture, "Writing files").
pub const IGNORE: &str = "\
# Tir backs up only its own files: each project's project.json and drafts,
# with their Fountain copies, and the dictionary.
/*
!/.gitignore
!/dictionary.txt
!/*/
/*/*
!/*/project.json
!/*/drafts/
/*/drafts/*
!/*/drafts/*.tir
!/*/drafts/*.fountain
# Files and folders a write or a deletion left behind when Tir stopped.
*.tmp
";

/// How Tir runs git: the program, and whose configuration it reads.
#[derive(Clone, Debug)]
pub struct Git {
    program: PathBuf,
    /// Trusted settings and file-only transport for an isolated trial.
    sandbox: Option<PathBuf>,
    folder_lock: Option<Arc<File>>,
}

/// Draft dates from local history, cached for this session's current HEAD.
#[derive(Default)]
pub(crate) struct DraftDates {
    head: String,
    commits: HashMap<String, Option<f64>>,
    /// `commits` holds the whole of `head`'s history: its walk did not fail
    /// or time out, so a later HEAD need walk only what it adds.
    whole: bool,
}

impl DraftDates {
    /// A clean draft's latest commit at its path can predate its mtime after
    /// checkout. Keep an earlier mtime (the actual save time on this machine)
    /// and always keep the local mtime of drafts Git has not recorded.
    pub(crate) fn prefer_committed<'a>(
        &mut self,
        git: &Git,
        root: &Path,
        drafts: impl Iterator<Item = (&'a str, &'a str, &'a mut f64)>,
    ) {
        let mut drafts = drafts.peekable();
        if drafts.peek().is_none() || !matches!(git_dir(root), Ok(true)) {
            return;
        }
        let Some(head) = git.date_query(root, &["rev-parse", "--verify", "HEAD"]) else {
            return;
        };
        let Ok(head) = std::str::from_utf8(head.trim_ascii_end()) else {
            return;
        };
        if self.head != head {
            self.walk(git, root, head);
        }
        if self.commits.is_empty() {
            return;
        }
        // Plumbing command: a stat difference is enough to keep the local
        // date. Do not refresh the index or run a clean filter to check it.
        let Some(changed) = git.date_query(
            root,
            &[
                "diff-index",
                "--name-only",
                "--no-renames",
                "--no-ext-diff",
                "--no-textconv",
                "--ignore-submodules=all",
                "-z",
                head,
                "--",
                DRAFT_PATHS,
            ],
        ) else {
            return;
        };
        let changed: HashSet<_> = paths(&changed).collect();
        let mut path = String::new();
        for (folder, file, edited) in drafts {
            path.clear();
            path.push_str(folder);
            path.push_str("/drafts/");
            path.push_str(file);
            if let Some(Some(time)) = self.commits.get(&path)
                && !changed.contains(path.as_bytes())
            {
                *edited = edited.min(*time);
            }
        }
    }

    /// Takes in the draft dates of `head`'s history. A HEAD descended from
    /// a cached whole walk adds only its new commits: Tir never packs, so
    /// walking every commit again after each backup grows slower with each.
    /// A walk that fails is cached too, for `head` alone: a timeout would
    /// only repeat, adding its time to every listing.
    fn walk(&mut self, git: &Git, root: &Path, head: &str) {
        let since = format!("{}..{head}", self.head);
        let grows = self.whole
            && git
                .date_query(root, &["merge-base", "--is-ancestor", &self.head, head])
                .is_some();
        let walked = git
            .date_query(
                root,
                &[
                    "log",
                    "--root",
                    "--no-renames",
                    "--no-ext-diff",
                    "--no-textconv",
                    "--no-notes",
                    "--no-show-signature",
                    "--no-color",
                    // A merge shows no change of its own, so a draft it
                    // brought in keeps the date of the commit that changed it.
                    "--format=tformat:%x00%at",
                    "--name-status",
                    "-z",
                    if grows { &since } else { head },
                    "--",
                    DRAFT_PATHS,
                ],
            )
            .as_deref()
            .and_then(draft_commit_dates);
        self.whole = match walked {
            // Newer commits' dates, and deletions, over the older ones.
            Some(walked) if grows => {
                self.commits.extend(walked);
                true
            }
            Some(walked) => {
                self.commits = walked;
                true
            }
            // Older dates alone could hide a newer commit's.
            None => {
                self.commits.clear();
                false
            }
        };
        self.head = head.to_owned();
    }
}

fn draft_commit_dates(log: &[u8]) -> Option<HashMap<String, Option<f64>>> {
    let mut fields = log.split(|&byte| byte == 0).peekable();
    let mut commits = HashMap::new();
    let mut time = None;
    while let Some(field) = fields.next() {
        // An empty field introduces a commit's timestamp; only the commit's
        // first status has a leading newline. --no-renames gives one path
        // per status. Start at HEAD, so a deletion masks the older entries.
        if field.is_empty() {
            if fields.peek().is_none() {
                break;
            }
            let seconds: u64 = std::str::from_utf8(fields.next()?).ok()?.parse().ok()?;
            time = Some(seconds as f64 * 1_000.0);
        } else {
            let status = field.strip_prefix(b"\n").unwrap_or(field);
            let path = fields.next()?;
            if let Ok(path) = std::str::from_utf8(path)
                && !commits.contains_key(path)
            {
                commits.insert(path.to_owned(), if status == b"D" { None } else { time });
            }
        }
    }
    Some(commits)
}

/// Why a git command did not do its work.
#[derive(Debug, PartialEq)]
pub enum Error {
    /// There is no git on this machine.
    Missing,
    /// Git could not be started or waited for.
    Io(String),
    /// Tir declined to run git: the sentence says why and what to do.
    Refused(String),
    /// Git took longer than its time limit, and was stopped.
    TimedOut,
    /// Git ran and failed, with its exit code and what it said.
    Failed { code: Option<i32>, message: String },
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Missing => write!(f, "Tir could not find git on this machine."),
            Error::Io(error) => write!(f, "Tir could not run git ({error})."),
            Error::Refused(reason) => write!(f, "{reason}"),
            Error::TimedOut => write!(f, "Git took too long to answer, so Tir stopped it."),
            Error::Failed { message, .. } if message.is_empty() => write!(f, "Git failed."),
            Error::Failed { message, .. } => write!(f, "{message}"),
        }
    }
}

impl std::error::Error for Error {}

/// What the library is to git.
#[derive(Debug, PartialEq)]
pub enum Repository {
    /// No repository yet: the library has no `.git`.
    None,
    /// A repository on the branch named, with no merge or the like under way.
    Branch(String),
    /// A repository whose HEAD names a commit, not a branch.
    Detached,
    /// A repository in the middle of the operation named, such as a merge
    /// the writer started in a terminal.
    Busy(&'static str),
    /// A repository holding conflicts no operation marks, such as those
    /// `git stash pop` leaves.
    Conflicted,
}

impl Git {
    /// The machine's git, with its existing GitHub login.
    pub fn system() -> Self {
        Git {
            program: "git".into(),
            sandbox: None,
            folder_lock: None,
        }
    }

    /// Git with isolated settings from `config`, reaching only local files.
    pub fn sandboxed(config: PathBuf) -> Self {
        Git {
            program: "git".into(),
            sandbox: Some(config),
            folder_lock: None,
        }
    }

    pub(crate) fn holding(&self, folder_lock: File) -> Self {
        Git {
            folder_lock: Some(Arc::new(folder_lock)),
            ..self.clone()
        }
    }

    /// A command without system or user configuration or network access.
    fn command(&self, root: &Path) -> Command {
        let mut command = Command::new(&self.program);
        for name in ELSEWHERE {
            command.env_remove(name);
        }
        command
            .current_dir(root)
            .env("GIT_DIR", root.join(".git"))
            .env("GIT_WORK_TREE", root)
            .env("GIT_TERMINAL_PROMPT", "0")
            // Messages Tir can recognise, in the interface's language.
            .env("LC_ALL", "C")
            // Reading the status writes nothing, so it never takes a lock a
            // command of the writer's needs.
            .env("GIT_OPTIONAL_LOCKS", "0")
            .env("GIT_NO_REPLACE_OBJECTS", "1")
            .env("GIT_NO_LAZY_FETCH", "1")
            .env("GIT_ATTR_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_ALLOW_PROTOCOL", "")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .args(QUIET);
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

    /// Runs git with `args` in `root`; what it printed.
    pub fn run(&self, root: &Path, args: &[&str]) -> Result<Vec<u8>, Error> {
        let mut command = self.command_in(root)?;
        command.args(args);
        output(command, LOCAL)
    }

    /// Dates are optional and never worth delaying a library command or
    /// fetching objects from a remote (including in a partial clone).
    fn date_query(&self, root: &Path, args: &[&str]) -> Option<Vec<u8>> {
        let deadline = Instant::now() + QUICK;
        let mut command = self.command_in(root).ok()?;
        command.args(args);
        output(command, deadline.checked_duration_since(Instant::now())?).ok()
    }

    /// `command`, refusing a `root` that is no folder: git would start
    /// nowhere else, and the failure would read as no git.
    fn command_in(&self, root: &Path) -> Result<Command, Error> {
        if !root.is_dir() {
            return Err(Error::Io(format!("{} is not a folder", root.display())));
        }
        if git_dir(root)? {
            self.check_local_config(root)?;
        }
        Ok(self.command(root))
    }

    /// Git still reads its own repository config. Refuse settings outside
    /// the supported subset before any command can act on them. In
    /// particular, an include could introduce a filter or another config
    /// source. Read this file in isolation, without Git discovering a repo.
    fn check_local_config(&self, root: &Path) -> Result<(), Error> {
        let file = root.join(".git/config");
        match fs::symlink_metadata(&file) {
            Ok(metadata) if metadata.is_file() => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
            Err(error) => return Err(Error::Io(error.to_string())),
            Ok(_) => {
                return Err(Error::Refused(
                    "The library's .git/config must be a regular file.".into(),
                ));
            }
        }
        let mut command = self.command(root);
        command
            .env("GIT_DIR", "/dev/null")
            .env_remove("GIT_WORK_TREE")
            .args(["config", "--no-includes", "--null", "--file"])
            .arg(&file)
            .arg("--list");
        for entry in paths(&output(command, QUICK)?) {
            let (key, value) = config_entry(entry);
            if !local_setting(key, value) {
                let (section, rest) = key.split_once('.').unwrap_or((key, ""));
                let setting = match rest.rsplit_once('.') {
                    Some((_, name)) => format!("{section}.*.{name}"),
                    None => key.to_owned(),
                };
                return Err(Error::Refused(format!(
                    "The library's Git configuration has a setting Tir does not allow, {setting}. \
                     Remove it from {} to resume backup.",
                    file.display()
                )));
            }
        }
        Ok(())
    }

    /// Copy just the needed settings into an otherwise isolated command.
    /// The query itself only reads config. Git resolves trusted includes
    /// in the library's context and preserves repeated helper entries and
    /// their order (including the empty value that resets the helper list).
    fn apply_settings(
        &self,
        mut query: Command,
        target: &mut Command,
        defaults: &[(&str, &str)],
        use_key: impl Fn(&[u8], &str) -> bool,
    ) -> Result<(), Error> {
        match &self.sandbox {
            Some(file) => {
                query.env("GIT_CONFIG_GLOBAL", file);
            }
            None => {
                query
                    .env_remove("GIT_CONFIG_GLOBAL")
                    .env_remove("GIT_CONFIG_NOSYSTEM");
            }
        }
        query.args(["config", "--includes", "--null", "--show-scope", "--list"]);
        let settings = output(query, LOCAL)?;
        let mut pairs = paths(&settings);
        let mut count = 0;
        for &(key, value) in defaults {
            set_config(target, count, key, value.as_ref());
            count += 1;
        }
        while let Some(scope) = pairs.next() {
            let entry = pairs
                .next()
                .ok_or_else(|| Error::Io("Git returned an incomplete setting.".into()))?;
            let (key, value) = config_entry(entry);
            if use_key(scope, key) {
                let value = match value {
                    Some(value) => value,
                    None if key.ends_with(".usehttppath") => b"true",
                    None => {
                        return Err(Error::Io("A Git setting Tir uses needs a value.".into()));
                    }
                };
                set_config(target, count, key, OsStr::from_bytes(value));
                count += 1;
            }
        }
        target.env("GIT_CONFIG_COUNT", count.to_string());
        Ok(())
    }

    /// The sandbox may map GitHub addresses to its local bare repositories.
    /// Installed Tir always resolves the literal GitHub address.
    fn destination(&self, root: &Path, args: &[&str]) -> Result<String, Error> {
        let mut command = self.command_in(root)?;
        if self.sandbox.is_some() {
            self.apply_settings(self.command(root), &mut command, &[], |scope, key| {
                scope == b"global" && sandbox_rewrite(key)
            })?;
        }
        command.args(args);
        output(command, LOCAL).map(|bytes| {
            let text = String::from_utf8_lossy(&bytes);
            text.strip_suffix('\n').unwrap_or(&text).to_owned()
        })
    }

    /// A command that talks to the remote, without a login prompt. Only
    /// trusted machine-wide or user credentials are eligible for HTTPS.
    fn network(&self, root: &Path) -> Result<Command, Error> {
        self.network_with(self.command_in(root)?, self.command(root))
    }

    fn network_with(&self, mut command: Command, query: Command) -> Result<Command, Error> {
        command
            .env("GIT_ASKPASS", "")
            .env("SSH_ASKPASS_REQUIRE", "never")
            .env("GCM_INTERACTIVE", "never")
            .env("GIT_SSH_COMMAND", SSH)
            .args(["-c", "credential.interactive=false"]);
        let sandbox = self.sandbox.is_some();
        command.env(
            "GIT_ALLOW_PROTOCOL",
            if sandbox { "file" } else { "https:ssh" },
        );
        self.apply_settings(query, &mut command, &[], |scope, key| {
            (matches!(scope, b"global" | b"system") && credential_setting(key))
                || (sandbox
                    && scope == b"global"
                    && (sandbox_rewrite(key)
                        || matches!(
                            key,
                            "remote.origin.uploadpack" | "remote.origin.receivepack"
                        )))
        })?;
        Ok(command)
    }

    /// `run`, as text.
    fn text(&self, root: &Path, args: &[&str]) -> Result<String, Error> {
        self.run(root, args)
            .map(|bytes| String::from_utf8_lossy(&bytes).trim_end().to_owned())
    }

    /// What `root`, the library, is to git; an error when git is missing or
    /// the repository cannot be read.
    pub fn repository(&self, root: &Path) -> Result<Repository, Error> {
        if !git_dir(root)? {
            return Ok(Repository::None);
        }
        let branch = match self.text(root, &["symbolic-ref", "-q", "--short", "HEAD"]) {
            Ok(branch) => branch,
            // HEAD is there and names no branch.
            Err(Error::Failed { code: Some(1), .. }) => return Ok(Repository::Detached),
            Err(error) => return Err(error),
        };
        // Each operation leaves its file or folder in the repository while
        // it is under way.
        const UNDER_WAY: [(&str, &str); 6] = [
            ("MERGE_HEAD", "merge"),
            ("SQUASH_MSG", "squash merge"),
            ("rebase-merge", "rebase"),
            ("rebase-apply", "rebase"),
            ("CHERRY_PICK_HEAD", "cherry-pick"),
            ("REVERT_HEAD", "revert"),
        ];
        let mut args = vec!["rev-parse"];
        for (path, _) in UNDER_WAY {
            args.extend(["--git-path", path]);
        }
        let paths = self.text(root, &args)?;
        for (path, (_, operation)) in paths.lines().zip(UNDER_WAY) {
            if fs::symlink_metadata(root.join(path)).is_ok() {
                return Ok(Repository::Busy(operation));
            }
        }
        // A conflict left by `git stash pop` and the like marks no
        // operation; `git add` would take its markers as resolved.
        if !self.run(root, &["ls-files", "--unmerged"])?.is_empty() {
            return Ok(Repository::Conflicted);
        }
        Ok(Repository::Branch(branch))
    }

    /// Makes `root` a repository on `BRANCH`, with Tir's `.gitignore`
    /// first, so no commit is ever made without it.
    pub fn init(&self, root: &Path) -> Result<(), Error> {
        self.ignore(root)?;
        self.init_repository(root)
    }

    fn init_repository(&self, root: &Path) -> Result<(), Error> {
        self.run(
            root,
            &["init", "-q", "--template=", "--initial-branch", BRANCH],
        )
        .map(drop)
    }

    /// Gives `root` Tir's `.gitignore` (`IGNORE`) unless it has one: the
    /// writer may have changed it.
    pub fn ignore(&self, root: &Path) -> Result<(), Error> {
        let ignore = root.join(".gitignore");
        if fs::symlink_metadata(&ignore).is_err() {
            crate::files::replace(&ignore, IGNORE.as_bytes())
                .map_err(|error| Error::Io(error.to_string()))?;
        }
        Ok(())
    }

    /// Whether the work tree holds changes git has not recorded.
    pub fn changed(&self, root: &Path) -> Result<bool, Error> {
        let mut args = vec!["status", "--porcelain", "-z", "--"];
        args.extend(HIDDEN);
        self.run(root, &args).map(|status| !status.is_empty())
    }

    /// Validates candidates before changing the index. Git with ignorecase
    /// disabled lists a new spelling but still sees the old path on disk.
    /// Drop only stale index entries, never a distinct hard-linked file.
    fn stage(&self, root: &Path) -> Result<(), Error> {
        const EXACT_CASE: &str = "core.ignorecase=false";
        let mut args = vec![
            "-c",
            EXACT_CASE,
            "ls-files",
            "-t",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
            "--",
        ];
        args.extend(HIDDEN);
        let candidates = self.run(root, &args)?;
        let mut added = HashSet::new();
        for path in paths(&candidates).filter_map(|record| record.strip_prefix(b"? ")) {
            if let Some(identity) = library_file_identity(root, library_path(path)?)? {
                added.insert(identity);
            }
        }
        let mut stale = Vec::new();
        let mut spellings = HashMap::new();
        for record in paths(&candidates).filter(|record| !record.starts_with(b"? ")) {
            let Some(path) = record.get(2..) else {
                return Err(Error::Io("Git did not return a tagged file name.".into()));
            };
            let path = library_path(path)?;
            if let Some(identity) = library_file_identity(root, path)?
                && added.contains(&identity)
                && !has_stored_spelling(root, path, &mut spellings)
                    .map_err(|error| Error::Io(error.to_string()))?
            {
                stale.push(path);
            }
        }
        // Bound the argv size when renaming a project with many drafts.
        for chunk in stale.chunks(128) {
            let mut args = vec!["-c", EXACT_CASE, "update-index", "--force-remove", "--"];
            args.extend_from_slice(chunk);
            self.run(root, &args)?;
        }
        let mut args = vec!["-c", EXACT_CASE, "add", "--all", "--"];
        args.extend(HIDDEN);
        self.run(root, &args)?;
        Ok(())
    }

    /// Records every change in the work tree as one commit, its message
    /// naming what changed; the message, or `None` when nothing changed.
    pub fn commit(&self, root: &Path) -> Result<Option<String>, Error> {
        self.stage(root)?;
        let staged = self.run(
            root,
            &["diff", "--cached", "--name-only", "--no-renames", "-z"],
        )?;
        let paths = paths(&staged)
            .map(library_path)
            .collect::<Result<Vec<_>, _>>()?;
        if paths.is_empty() {
            return Ok(None);
        }
        let message = message(paths.into_iter());
        let mut command = self.command_in(root)?;
        self.apply_settings(
            self.command(root),
            &mut command,
            &[("user.name", "Tir"), ("user.email", "tir@localhost")],
            |scope, key| {
                matches!(scope, b"system" | b"global" | b"local")
                    && matches!(key, "user.name" | "user.email")
            },
        )?;
        command.args([
            "-c",
            "commit.gpgSign=false",
            "commit",
            "-q",
            "--no-verify",
            "-m",
            &message,
        ]);
        output(command, LOCAL)?;
        Ok(Some(message))
    }

    /// The configuration's value for `key`, if it has one.
    fn config(&self, root: &Path, key: &str) -> Result<Option<String>, Error> {
        match self.text(root, &["config", "--get", key]) {
            Ok(value) => Ok(Some(value)),
            Err(Error::Failed { code: Some(1), .. }) => Ok(None),
            Err(error) => Err(error),
        }
    }

    /// The address of the repository Tir pushes to, if one is connected.
    pub fn remote(&self, root: &Path) -> Result<Option<String>, Error> {
        self.config(root, &format!("remote.{REMOTE}.url"))
    }

    /// Refuse Git config that would send a push anywhere except the checked
    /// repository. The sandbox may rewrite that one address to a local file.
    pub fn verify_destination(&self, root: &Path, url: &str) -> Result<(), Error> {
        let expected = self.read_destination(root, url)?;
        if self.destination(root, &["remote", "get-url", "--all", REMOTE])? != expected
            || self.destination(root, &["remote", "get-url", "--push", "--all", REMOTE])?
                != expected
        {
            return Err(wrong_destination());
        }
        Ok(())
    }

    fn read_destination(&self, root: &Path, url: &str) -> Result<String, Error> {
        let reached = self.destination(root, &["ls-remote", "--get-url", "--", url])?;
        if reached.contains('\n') || (self.sandbox.is_none() && reached != url) {
            return Err(wrong_destination());
        }
        Ok(reached)
    }

    /// Pushes to `url` from now on.
    /// The tracking refs for a replaced destination go with its old address.
    pub fn connect(&self, root: &Path, url: &str) -> Result<(), Error> {
        self.read_destination(root, url)?;
        if self.config(root, "remote.origin.pushurl")?.is_some() {
            return Err(wrong_destination());
        }
        match self.remote(root)? {
            Some(was) if was == url => {}
            Some(_) => {
                if self
                    .destination(root, &["remote", "get-url", "--all", REMOTE])?
                    .contains('\n')
                {
                    return Err(wrong_destination());
                }
                self.run(root, &["remote", "set-url", REMOTE, url])?;
                let records = self.text(
                    root,
                    &[
                        "for-each-ref",
                        "--format=%(refname)",
                        &format!("refs/remotes/{REMOTE}/"),
                    ],
                )?;
                for record in records.lines() {
                    self.run(root, &["update-ref", "-d", record])?;
                }
            }
            None => {
                self.run(root, &["remote", "add", REMOTE, url])?;
            }
        }
        self.verify_destination(root, url)
    }

    /// The branches of the repository at `url`, as this machine's git login
    /// reaches it, asked for at most `limit`: each one's name and its newest
    /// commit. Needs no repository in the library.
    pub fn ls_remote(
        &self,
        root: &Path,
        url: &str,
        limit: Duration,
    ) -> Result<Vec<(String, String)>, Error> {
        let probe = || {
            let mut command = self.command(root);
            command
                .env("GIT_DIR", "/dev/null")
                .env_remove("GIT_WORK_TREE");
            command
        };
        let query = if self.command_in(root).is_ok() {
            self.command(root)
        } else {
            probe()
        };
        let mut command = self.network_with(probe(), query)?;
        command.args(["ls-remote", "--", url]);
        let listed = output(command, limit)?;
        Ok(String::from_utf8_lossy(&listed)
            .lines()
            .filter_map(|line| line.split_once('\t'))
            .filter(|(_, name)| name.starts_with("refs/heads/"))
            .map(|(id, name)| (name.to_owned(), id.to_owned()))
            .collect())
    }

    pub fn prepare_backup(&self, root: &Path, url: &str) -> Result<(), Error> {
        self.init_repository(root)?;
        self.connect(root, url)
    }

    pub fn download_backup(&self, root: &Path) -> Result<(String, String), Error> {
        let deadline = Instant::now() + NETWORK;
        let mut command = self.network(root)?;
        command.args(["ls-remote", "--symref", REMOTE, "HEAD"]);
        let listed = output(command, NETWORK)?;
        let listed = std::str::from_utf8(&listed).map_err(|_| {
            Error::Refused("GitHub’s default branch has an unreadable name.".into())
        })?;
        let branch = listed
            .lines()
            .find_map(|line| {
                line.strip_prefix("ref: refs/heads/")?
                    .strip_suffix("\tHEAD")
            })
            .ok_or_else(|| Error::Refused("GitHub has no default backup branch to open.".into()))?;
        self.run(root, &["check-ref-format", &format!("refs/heads/{branch}")])?;
        self.fetch(
            root,
            branch,
            deadline.saturating_duration_since(Instant::now()),
        )?;
        let tip = self.heard(root, branch)?.ok_or_else(|| {
            Error::Refused("GitHub’s default backup branch no longer exists.".into())
        })?;
        Ok((branch.to_owned(), tip))
    }

    pub fn checkout_backup(&self, root: &Path, branch: &str, tip: &str) -> Result<(), Error> {
        self.run(
            root,
            &["symbolic-ref", "HEAD", &format!("refs/heads/{branch}")],
        )?;
        self.run(root, &["reset", "--hard", tip]).map(drop)
    }

    pub fn holds(&self, root: &Path, id: &str) -> Result<bool, Error> {
        if !object_id(id)
            || !git_dir(root)?
            || self.head(root)?.is_none()
            || self.verified(root, &format!("{id}^{{commit}}"))?.is_none()
        {
            return Ok(false);
        }
        self.is_ancestor(root, id, "HEAD")
    }

    fn commit_id(&self, root: &Path, name: &str) -> Result<Option<String>, Error> {
        let commit = self.verified(root, &format!("{name}^{{commit}}"))?;
        if commit.is_none() && self.verified(root, name)?.is_some() {
            return Err(Error::Failed {
                code: None,
                message: format!("bad object {name}"),
            });
        }
        Ok(commit)
    }

    fn verified(&self, root: &Path, name: &str) -> Result<Option<String>, Error> {
        match self.text(root, &["rev-parse", "-q", "--verify", name]) {
            Ok(id) => Ok(Some(id)),
            Err(Error::Failed { code: Some(1), .. }) => Ok(None),
            Err(error) => Err(error),
        }
    }

    fn count(&self, root: &Path, range: &str) -> Result<u32, Error> {
        let count = self.text(root, &["rev-list", "--count", range])?;
        count
            .parse()
            .map_err(|_| Error::Io(format!("git counted “{count}”")))
    }

    /// How `branch` stands against what Tir last heard GitHub has.
    pub fn standing(&self, root: &Path, branch: &str) -> Result<Standing, Error> {
        let tracking = tracking(branch);
        let head = self.commit_id(root, "HEAD")?;
        let heard = self.commit_id(root, &tracking)?;
        let (waiting, behind) = match (&head, &heard) {
            (None, None) => (0, 0),
            (None, Some(_)) => (0, self.count(root, &tracking)?),
            (Some(_), None) => (self.count(root, "HEAD")?, 0),
            (Some(_), Some(_)) => (
                self.count(root, &format!("{tracking}..HEAD"))?,
                self.count(root, &format!("HEAD..{tracking}"))?,
            ),
        };
        let backed_up = match heard {
            Some(_) => match self.moved(root, &tracking)? {
                Some(moved) => Some(moved),
                None => {
                    let seconds = self.text(root, &["log", "-1", "--format=%ct", &tracking])?;
                    seconds.parse::<f64>().ok().map(|seconds| seconds * 1000.0)
                }
            },
            None => None,
        };
        Ok(Standing {
            waiting,
            behind,
            backed_up,
        })
    }

    fn moved(&self, root: &Path, tracking: &str) -> Result<Option<f64>, Error> {
        let entry = self.text(
            root,
            &["log", "-g", "-1", "--date=unix", "--format=%gd", tracking],
        )?;
        Ok(entry
            .rsplit_once("@{")
            .and_then(|(_, seconds)| seconds.strip_suffix('}')?.parse::<f64>().ok())
            .map(|seconds| seconds * 1000.0))
    }

    /// How much of `path` GitHub holds as Tir last heard. Projects are
    /// compared as a whole at the tip; a draft's bytes may also be in
    /// history under a different name in the same project.
    pub fn coverage(&self, root: &Path, branch: &str, path: &str) -> Result<Coverage, Error> {
        let Some(tip) = self.commit_id(root, &tracking(branch))? else {
            return Ok(Coverage::None);
        };
        if !path.ends_with('/') {
            return self.draft_coverage(root, &tip, path);
        }
        let path = format!(":(literal){path}");
        let held = self.text(root, &["ls-tree", "--name-only", &tip, "--", &path])?;
        if held.is_empty() {
            return Ok(Coverage::None);
        }
        let same = match self.run(root, &["diff", "--quiet", &tip, "--", &path]) {
            Ok(_) => true,
            Err(Error::Failed { code: Some(1), .. }) => false,
            Err(error) => return Err(error),
        };
        let new = self.text(
            root,
            &["ls-files", "--others", "--exclude-standard", "--", &path],
        )?;
        // Files backup never holds, which deleting the project deletes too.
        // A write's leftover (`*.tmp`) is no work of the writer's.
        let ignored = self.run(
            root,
            &[
                "ls-files",
                "--others",
                "--ignored",
                "--exclude-standard",
                "-z",
                "--",
                &path,
            ],
        )?;
        let stray = paths(&ignored).any(|file| {
            !file
                .split(|&byte| byte == b'/')
                .any(|part| part.ends_with(b".tmp"))
        });
        Ok(if same && new.is_empty() && !stray {
            Coverage::All
        } else {
            Coverage::Older
        })
    }

    fn draft_coverage(&self, root: &Path, tip: &str, path: &str) -> Result<Coverage, Error> {
        if !path.ends_with(".tir") || !crate::library::is_backup_path(path) {
            return Err(not_a_library_file(path));
        }
        let file = Path::new(path);
        for directory in file.ancestors().skip(1).take(2) {
            if !fs::symlink_metadata(root.join(directory))
                .map_err(|error| Error::Io(error.to_string()))?
                .is_dir()
            {
                return Err(not_a_library_file(path));
            }
        }
        if !fs::symlink_metadata(root.join(file))
            .map_err(|error| Error::Io(error.to_string()))?
            .is_file()
        {
            return Err(not_a_library_file(path));
        }
        let id = self.text(root, &["hash-object", "--no-filters", "--", path])?;
        let (directory, _) = path
            .rsplit_once('/')
            .expect("a library draft has a directory");
        let directory = format!(":(literal){directory}/");
        let mut command = self.command_in(root)?;
        // Compare bytes, not Git's similarity-based rename guesses. Include
        // every parent so a merge cannot hide a version on the other side.
        command.args([
            "log",
            "--format=",
            "--raw",
            "--full-history",
            "--diff-merges=separate",
            "--root",
            "--no-renames",
            "--no-abbrev",
            "-z",
            tip,
            "--",
            &directory,
        ]);
        let history = output(command, QUICK)?;
        let mut records = paths(&history);
        let mut coverage = Coverage::None;
        while let Some(header) = records.next() {
            let name = records
                .next()
                .ok_or_else(|| Error::Io("Git returned incomplete draft history.".into()))?;
            let Ok(name) = std::str::from_utf8(name) else {
                continue;
            };
            if !name.ends_with(".tir") || !crate::library::is_backup_path(name) {
                continue;
            }
            let mut fields = header.trim_ascii_start().split(|&byte| byte == b' ');
            let old_mode = fields.next().and_then(|mode| mode.strip_prefix(b":"));
            let new_mode = fields.next();
            let old_id = fields.next();
            let new_id = fields.next();
            let regular = |mode: Option<&[u8]>| matches!(mode, Some(b"100644" | b"100755"));
            for (mode, object) in [(old_mode, old_id), (new_mode, new_id)] {
                if regular(mode) {
                    if object == Some(id.as_bytes()) {
                        self.run(root, &["cat-file", "-e", &format!("{id}^{{blob}}")])?;
                        return Ok(Coverage::All);
                    }
                    if name == path {
                        coverage = Coverage::Older;
                    }
                }
            }
        }
        Ok(coverage)
    }

    /// The drafts, as `folder/drafts/file.tir`, that GitHub's `branch`
    /// changed since it and this branch parted, as Tir last heard it: what
    /// a pull would bring in, in name order.
    pub fn incoming(&self, root: &Path, branch: &str) -> Result<Vec<String>, Error> {
        let tracking = tracking(branch);
        if self.commit_id(root, &tracking)?.is_none() {
            return Ok(Vec::new());
        }
        let changed = match self.commit_id(root, "HEAD")? {
            Some(_) => self.run(
                root,
                &[
                    "diff",
                    "--name-only",
                    "--no-renames",
                    "--no-ext-diff",
                    "-z",
                    &format!("HEAD...{tracking}"),
                    "--",
                ],
            )?,
            // No commit here yet: all of GitHub's is new.
            None => self.run(root, &["ls-tree", "-r", "--name-only", "-z", &tracking])?,
        };
        let mut drafts: Vec<String> = paths(&changed)
            .filter_map(|path| std::str::from_utf8(path).ok())
            .filter(|path| crate::library::is_backup_path(path) && path.ends_with(".tir"))
            .map(str::to_owned)
            .collect();
        drafts.sort();
        Ok(drafts)
    }

    /// The drafts among `incoming` that GitHub deleted, in name order.
    pub fn gone(&self, root: &Path, branch: &str) -> Result<Vec<String>, Error> {
        let tracking = tracking(branch);
        if self.commit_id(root, &tracking)?.is_none() || self.commit_id(root, "HEAD")?.is_none() {
            return Ok(Vec::new());
        }
        let deleted = self.run(
            root,
            &[
                "diff",
                "--name-only",
                "--no-renames",
                "--no-ext-diff",
                "--diff-filter=D",
                "-z",
                &format!("HEAD...{tracking}"),
                "--",
            ],
        )?;
        let mut drafts: Vec<String> = paths(&deleted)
            .filter_map(|path| std::str::from_utf8(path).ok())
            .filter(|path| crate::library::is_backup_path(path) && path.ends_with(".tir"))
            .map(str::to_owned)
            .collect();
        drafts.sort();
        Ok(drafts)
    }

    /// The commit Tir last heard GitHub's `branch` at, if it has heard one.
    pub fn heard(&self, root: &Path, branch: &str) -> Result<Option<String>, Error> {
        self.commit_id(root, &tracking(branch))
    }

    /// The commit HEAD names, if there is one yet.
    pub fn head(&self, root: &Path) -> Result<Option<String>, Error> {
        self.commit_id(root, "HEAD")
    }

    /// The newest commit both `a` and `b` descend from, if they share one.
    pub fn merge_base(&self, root: &Path, a: &str, b: &str) -> Result<Option<String>, Error> {
        match self.text(root, &["merge-base", "--", a, b]) {
            Ok(id) => Ok(Some(id)),
            Err(Error::Failed { code: Some(1), .. }) => Ok(None),
            Err(error) => Err(error),
        }
    }

    /// Every path whose content differs between the commits `from` and `to`,
    /// in path order, with its blob in each; with no `from`, every file `to`
    /// holds. Bytes are compared, never guessed renames. Refuses an entry
    /// `to` holds that is not a plain file, such as a link or a submodule.
    pub fn changes(&self, root: &Path, from: Option<&str>, to: &str) -> Result<Vec<Change>, Error> {
        let listed = match from {
            Some(from) => self.run(
                root,
                &[
                    "diff-tree",
                    "-r",
                    "-z",
                    "--raw",
                    "--no-renames",
                    "--no-abbrev",
                    from,
                    to,
                    "--",
                ],
            )?,
            None => self.run(root, &["ls-tree", "-r", "-z", "--full-tree", to])?,
        };
        let incomplete = || Error::Io("Git returned an incomplete list of changes.".into());
        let mut records = paths(&listed);
        let mut changes = Vec::new();
        while let Some(record) = records.next() {
            // `:OLD NEW OLD-ID NEW-ID STATUS` then the path, or for a tree
            // listing `MODE TYPE ID\tPATH` in one field.
            let (fields, path) = match from {
                Some(_) => (record, records.next().ok_or_else(incomplete)?),
                None => {
                    let tab = record
                        .iter()
                        .position(|&byte| byte == b'\t')
                        .ok_or_else(incomplete)?;
                    (&record[..tab], &record[tab + 1..])
                }
            };
            let path = std::str::from_utf8(path)
                .map_err(|_| not_a_library_file(&String::from_utf8_lossy(path)))?;
            let fields: Vec<&[u8]> = fields
                .strip_prefix(b":")
                .unwrap_or(fields)
                .split(|&byte| byte == b' ')
                .collect();
            let side = |mode: &[u8], id: &[u8]| -> Result<Option<String>, Error> {
                if mode.iter().all(|&byte| byte == b'0') {
                    return Ok(None);
                }
                // Tir writes no executable file: one would differ from
                // GitHub's at the next commit.
                if mode != b"100644" {
                    return Err(Error::Refused(format!(
                        "“{path}” on GitHub is not a plain file, so Tir brought nothing in."
                    )));
                }
                Ok(Some(String::from_utf8_lossy(id).into_owned()))
            };
            let (before, after) = match (from, fields.as_slice()) {
                (Some(_), [old_mode, new_mode, old_id, new_id, _status]) => {
                    // Only what `to` holds must be a plain file: what this
                    // library held is Tir's own.
                    let before = if old_mode.iter().all(|&byte| byte == b'0') {
                        None
                    } else {
                        Some(String::from_utf8_lossy(old_id).into_owned())
                    };
                    (before, side(new_mode, new_id)?)
                }
                (None, [mode, _kind, id]) => (None, side(mode, id)?),
                _ => return Err(incomplete()),
            };
            changes.push(Change {
                path: path.to_owned(),
                before,
                after,
            });
        }
        Ok(changes)
    }

    /// The blob of the plain file at `path` in `commit`, if it holds one.
    pub fn entry(&self, root: &Path, commit: &str, path: &str) -> Result<Option<String>, Error> {
        let literal = format!(":(literal){path}");
        let listed = self.run(root, &["ls-tree", "-z", commit, "--", &literal])?;
        for record in paths(&listed) {
            let Some(tab) = record.iter().position(|&byte| byte == b'\t') else {
                continue;
            };
            if &record[tab + 1..] != path.as_bytes() {
                continue;
            }
            let fields: Vec<&[u8]> = record[..tab].split(|&byte| byte == b' ').collect();
            return Ok(match fields.as_slice() {
                [b"100644", b"blob", id] => Some(String::from_utf8_lossy(id).into_owned()),
                _ => None,
            });
        }
        Ok(None)
    }

    /// The names of the entries of the folder `dir` in `commit`, or of its
    /// top with no `dir`; none when it holds no such folder.
    pub fn names(
        &self,
        root: &Path,
        commit: &str,
        dir: Option<&str>,
    ) -> Result<Vec<String>, Error> {
        let mut args = vec!["ls-tree", "-z", "--name-only", commit];
        let literal = dir.map(|dir| format!(":(literal){dir}/"));
        if let Some(literal) = &literal {
            args.extend(["--", literal]);
        }
        let listed = self.run(root, &args)?;
        Ok(paths(&listed)
            .filter_map(|path| std::str::from_utf8(path).ok())
            .map(|path| path.rsplit('/').next().unwrap_or(path).to_owned())
            .collect())
    }

    /// Whether the commit `a` is `b` or one `b` descends from.
    pub fn is_ancestor(&self, root: &Path, a: &str, b: &str) -> Result<bool, Error> {
        match self.run(root, &["merge-base", "--is-ancestor", a, b]) {
            Ok(_) => Ok(true),
            Err(Error::Failed { code: Some(1), .. }) => Ok(false),
            Err(error) => Err(error),
        }
    }

    /// The first newly added path Git would leave out under the plan's
    /// effective ignore rules. Tracked writes are unaffected by ignores.
    pub(crate) fn ignored_write(
        &self,
        root: &Path,
        writes: &[crate::library::Write],
    ) -> Result<Option<String>, Error> {
        let additions: Vec<_> = writes
            .iter()
            .filter(|write| write.was.is_none() && write.bytes.is_some())
            .map(|write| write.path.as_str())
            .collect();
        if additions.is_empty() {
            return Ok(None);
        }
        let mut command = self.command_in(root)?;
        let check = || -> io::Result<_> {
            let probe = IgnoreProbe::new(root)?;
            let input = probe.0.join("paths");
            let mut file = fs::File::create_new(&input)?;
            for &path in &additions {
                // No pathspec magic for a library path starting with a
                // colon. Preserve newlines and every other path byte.
                write!(file, "./{path}\0")?;
            }
            drop(file);
            command.stdin(fs::File::open(input)?);
            if let Some(ignore) = writes.iter().find(|write| write.path == ".gitignore") {
                // Only the root file may be replaced by a plan. Retain
                // nested rules and .git/info/exclude without changing
                // the real work tree.
                let work = probe.0.join("work");
                fs::create_dir(&work)?;
                if let Some(bytes) = &ignore.bytes {
                    fs::write(work.join(".gitignore"), bytes)?;
                }
                let mut dirs = HashSet::new();
                for path in additions {
                    for dir in Path::new(path).ancestors().skip(1) {
                        if dir.as_os_str().is_empty() || !dirs.insert(dir) {
                            continue;
                        }
                        let source = root.join(dir).join(".gitignore");
                        let dest = work.join(dir);
                        fs::create_dir_all(&dest)?;
                        match fs::symlink_metadata(&source) {
                            Ok(metadata) if metadata.is_file() => {
                                fs::copy(&source, dest.join(".gitignore"))?;
                            }
                            Ok(_) => {}
                            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                            Err(error) => return Err(error),
                        }
                    }
                }
                command.current_dir(&work).env("GIT_WORK_TREE", work);
            }
            Ok(probe)
        };
        let _probe = check().map_err(|error| Error::Io(error.to_string()))?;
        command.args([
            "-c",
            "core.ignorecase=false",
            "check-ignore",
            "--no-index",
            "--stdin",
            "-z",
        ]);
        let result = exec(command, LOCAL)?;
        match result.status.code() {
            Some(0) => paths(&result.stdout)
                .next()
                .and_then(|path| path.strip_prefix(b"./"))
                .and_then(|path| std::str::from_utf8(path).ok())
                .map(|path| Some(path.to_owned()))
                .ok_or_else(|| Error::Io("Git did not identify the ignored file.".into())),
            Some(1) => Ok(None),
            _ => Err(failed(&result)),
        }
    }

    /// Stages the combination as a commit with both histories as parents,
    /// but leaves it unpublished. Its tree must differ from `ours` in
    /// exactly the planned paths and bytes; Git can otherwise silently
    /// leave out a new ignored path or stage an unrelated change.
    pub(crate) fn commit_both(
        &self,
        root: &Path,
        ours: &str,
        theirs: &str,
        writes: &[crate::library::Write],
    ) -> Result<(String, Vec<Change>), Error> {
        self.stage(root)?;
        let tree = self.text(root, &["write-tree"])?;
        let changes = self.changes(root, Some(ours), &tree)?;
        let mismatch = |path: &str| {
            Error::Refused(format!(
                "Git’s staged copy of “{path}” differs from Tir’s combination plan. \
                 No combination was published."
            ))
        };
        let mut planned: HashMap<_, _> = writes
            .iter()
            .map(|write| (write.path.as_str(), write.bytes.as_deref()))
            .collect();
        for change in &changes {
            let Some(bytes) = planned.remove(change.path.as_str()) else {
                return Err(mismatch(&change.path));
            };
            match (&change.after, bytes) {
                (None, None) => {}
                (Some(id), Some(bytes)) if self.blob(root, id)?.as_slice() == bytes => {}
                _ => return Err(mismatch(&change.path)),
            }
        }
        if let Some(path) = planned.keys().min() {
            return Err(mismatch(path));
        }
        let message = format!(
            "{}, combined with the other computer's",
            message(changes.iter().map(|change| change.path.as_str()))
        );
        let mut command = self.command_in(root)?;
        self.apply_settings(
            self.command(root),
            &mut command,
            &[("user.name", "Tir"), ("user.email", "tir@localhost")],
            |scope, key| {
                matches!(scope, b"system" | b"global" | b"local")
                    && matches!(key, "user.name" | "user.email")
            },
        )?;
        command.args([
            "commit-tree",
            "--no-gpg-sign",
            &tree,
            "-p",
            ours,
            "-p",
            theirs,
            "-m",
            &message,
        ]);
        let made = output(command, LOCAL)?;
        Ok((String::from_utf8_lossy(&made).trim().to_owned(), changes))
    }

    /// Publishes a verified combination, once its commit ID is journaled.
    pub(crate) fn publish_combination(
        &self,
        root: &Path,
        branch: &str,
        ours: &str,
        made: &str,
    ) -> Result<(), Error> {
        let reference = format!("refs/heads/{branch}");
        self.run(
            root,
            &[
                "update-ref",
                "-m",
                "Tir: combined with GitHub",
                &reference,
                made,
                ours,
            ],
        )
        .map(drop)
    }

    /// The bytes of the blob `id`, as stored: no filter or conversion.
    pub fn blob(&self, root: &Path, id: &str) -> Result<Vec<u8>, Error> {
        if !object_id(id) {
            return Err(Error::Io(format!("“{id}” is not a blob")));
        }
        self.run(root, &["cat-file", "blob", id])
    }

    /// Check that an inbound transaction still owns this branch and that
    /// nothing besides its old or new index has been staged meanwhile.
    pub(crate) fn forward_position(
        &self,
        root: &Path,
        branch: &str,
        from: Option<&str>,
        to: &str,
    ) -> Result<(bool, bool), Error> {
        let reference = format!("refs/heads/{branch}");
        let head = self.head(root)?;
        let at_target = head.as_deref() == Some(to);
        if self.text(root, &["symbolic-ref", "-q", "HEAD"])? != reference
            || (!at_target && head.as_deref() != from)
        {
            return Err(Error::Refused(
                "The library’s branch moved while Tir was bringing in changes. \
                 Tir has kept the unfinished work and will not record it."
                    .into(),
            ));
        }
        // An absent index has no staging to preserve. Rebuild it from the
        // target after validating the work tree, as with an unborn branch.
        if matches!(
            fs::symlink_metadata(root.join(".git/index")),
            Err(error) if error.kind() == io::ErrorKind::NotFound
        ) {
            return Ok((at_target, false));
        }
        let index_at_target = self.index_matches(root, Some(to))?;
        if !index_at_target && !self.index_matches(root, from)? {
            return Err(Error::Refused(
                "The library’s index changed while Tir was bringing in changes. \
                 Tir has kept the unfinished work and will not record it."
                    .into(),
            ));
        }
        Ok((at_target, index_at_target))
    }

    fn index_matches(&self, root: &Path, commit: Option<&str>) -> Result<bool, Error> {
        let Some(commit) = commit else {
            return self
                .run(root, &["ls-files", "-z"])
                .map(|files| files.is_empty());
        };
        match self.run(
            root,
            &[
                "diff-index",
                "--cached",
                "--quiet",
                "--no-ext-diff",
                commit,
                "--",
            ],
        ) {
            Ok(_) => Ok(true),
            Err(Error::Failed { code: Some(1), .. }) => Ok(false),
            Err(error) => Err(error),
        }
    }

    /// Publish the branch and reconcile the index, leaving the work tree
    /// alone. An interrupted run may already have published the branch.
    pub fn move_branch(
        &self,
        root: &Path,
        branch: &str,
        from: Option<&str>,
        to: &str,
    ) -> Result<(), Error> {
        let (at_target, index_at_target) = self.forward_position(root, branch, from, to)?;
        let reference = format!("refs/heads/{branch}");
        if !at_target {
            self.run(
                root,
                &[
                    "-c",
                    "core.fsync=reference",
                    "-c",
                    "core.fsyncMethod=fsync",
                    "update-ref",
                    "--no-deref",
                    "-m",
                    "Tir: brought in changes from GitHub",
                    &reference,
                    to,
                    from.unwrap_or(""),
                ],
            )?;
        }
        if !index_at_target {
            // Import the exact stored spelling, without checking out a
            // file or letting reset reinterpret the current HEAD.
            self.run(
                root,
                &[
                    "-c",
                    "core.fsync=index",
                    "-c",
                    "core.fsyncMethod=fsync",
                    "read-tree",
                    "--reset",
                    to,
                ],
            )?;
        }
        let git_dir = root.join(".git");
        let reference = git_dir.join(reference);
        let mut parent = reference.parent().unwrap_or(&git_dir);
        while parent != git_dir {
            if parent.is_dir() {
                crate::files::sync_dir(parent).map_err(|error| Error::Io(error.to_string()))?;
            }
            parent = parent.parent().unwrap_or(&git_dir);
        }
        crate::files::sync_dir(&git_dir).map_err(|error| Error::Io(error.to_string()))
    }

    /// The drafts GitHub's `branch`, as Tir last heard it, lacks though a
    /// project record in it names them: GitHub can take a push whose
    /// snapshot leaves a draft out, as when the library's `.gitignore`
    /// ignores it. A project record Tir cannot read names nothing here.
    pub fn missing_drafts(&self, root: &Path, branch: &str) -> Result<Vec<MissingDraft>, Error> {
        #[derive(serde::Deserialize)]
        struct Record {
            format: String,
            #[serde(default)]
            name: String,
            drafts: Vec<Draft>,
        }
        #[derive(serde::Deserialize)]
        struct Draft {
            #[serde(default)]
            name: String,
            file: String,
        }
        let Some(tip) = self.commit_id(root, &tracking(branch))? else {
            return Ok(Vec::new());
        };
        let tree = self.run(root, &["ls-tree", "-r", "-z", "--full-tree", &tip])?;
        let mut files = HashSet::new();
        let mut records = Vec::new();
        for entry in paths(&tree) {
            // `MODE TYPE OBJECT\tPATH`
            let Some(tab) = entry.iter().position(|&byte| byte == b'\t') else {
                return Err(Error::Io("Git returned an incomplete file list.".into()));
            };
            let (Ok(info), Ok(path)) = (
                std::str::from_utf8(&entry[..tab]),
                std::str::from_utf8(&entry[tab + 1..]),
            ) else {
                continue;
            };
            let mut fields = info.split(' ');
            let (Some(mode), Some(object)) = (fields.next(), fields.nth(1)) else {
                return Err(Error::Io("Git returned an incomplete file list.".into()));
            };
            if !matches!(mode, "100644" | "100755") {
                continue;
            }
            match path.strip_suffix("/project.json") {
                Some(folder) if crate::library::is_backup_path(path) => {
                    records.push((folder, object));
                }
                _ => {
                    files.insert(path);
                }
            }
        }
        let mut missing = Vec::new();
        for (folder, object) in records {
            let text = self.run(root, &["cat-file", "blob", object])?;
            let Ok(record) = serde_json::from_slice::<Record>(&text) else {
                continue;
            };
            if record.format != "tir-project" {
                continue;
            }
            for draft in record.drafts {
                let path = format!("{folder}/drafts/{}", draft.file);
                if path.ends_with(".tir")
                    && crate::library::is_backup_path(&path)
                    && !files.contains(path.as_str())
                {
                    missing.push(MissingDraft {
                        project: if record.name.is_empty() {
                            folder.to_owned()
                        } else {
                            record.name.clone()
                        },
                        draft: if draft.name.is_empty() {
                            draft.file
                        } else {
                            draft.name
                        },
                        path,
                    });
                }
            }
        }
        Ok(missing)
    }

    /// Hears what GitHub's `branch` holds now, taking at most `limit`,
    /// without changing the work tree or the branch: only Tir's record of
    /// GitHub's branch moves.
    pub fn fetch(&self, root: &Path, branch: &str, limit: Duration) -> Result<(), Error> {
        let mut command = self.network(root)?;
        let refspec = format!("+refs/heads/{branch}:{}", tracking(branch));
        command.args([
            "fetch",
            "-q",
            "--no-write-fetch-head",
            "--refmap=",
            "--no-tags",
            "--no-recurse-submodules",
            REMOTE,
            &refspec,
        ]);
        match output(command, limit) {
            Ok(_) => Ok(()),
            // A repository with no commits yet has no branch to fetch.
            Err(Error::Failed { message, .. })
                if message
                    .starts_with(&format!("couldn't find remote ref refs/heads/{branch}")) =>
            {
                self.run(root, &["update-ref", "-d", &tracking(branch)])
                    .map(drop)
            }
            Err(error) => Err(error),
        }
    }

    /// Pushes `branch` to GitHub's branch of that name, only ever adding
    /// commits to it: never forced.
    pub fn push(&self, root: &Path, branch: &str, limit: Duration) -> Result<Pushed, Error> {
        let source = format!("refs/heads/{branch}");
        let Some(head) = self.commit_id(root, &source)? else {
            return Ok(Pushed::Done);
        };
        // A file deleted before HEAD is still sent in its original commit.
        // Audit all newly reachable commits, then push that exact tip.
        let known = self
            .commit_id(root, &tracking(branch))?
            .map(|id| format!("^{id}"));
        let mut history = vec![
            "log",
            "--format=",
            "--name-only",
            "--no-renames",
            "--diff-merges=first-parent",
            "--root",
            "-z",
            &head,
        ];
        history.extend(known.as_deref());
        let outgoing = self.run(root, &history)?;
        paths(&outgoing).try_for_each(|path| library_path(path).map(drop))?;
        let mut command = self.network(root)?;
        let refspec = format!("{head}:{source}");
        command.args([
            "push",
            "--porcelain",
            "--no-verify",
            "--no-follow-tags",
            "--no-recurse-submodules",
            REMOTE,
            &refspec,
        ]);
        let ran = exec(command, limit)?;
        let stdout = String::from_utf8_lossy(&ran.stdout);
        // `!` marks a refused ref, its reason last, in brackets.
        if let Some(refused) = stdout.lines().find(|line| line.starts_with('!')) {
            if refused.contains("(fetch first)") || refused.contains("(non-fast-forward)") {
                return Ok(Pushed::Behind);
            }
            let reason = refused.rsplit('\t').next().unwrap_or(refused).trim();
            return Err(Error::Failed {
                code: ran.status.code(),
                message: format!("GitHub refused the backup: {}", said(reason)),
            });
        }
        if !ran.status.success() {
            return Err(failed(&ran));
        }
        // Tir's record of GitHub's branch, which a push moves only when the
        // remote's configuration says to.
        self.run(root, &["update-ref", &tracking(branch), &head])?;
        Ok(Pushed::Done)
    }
}

fn config_entry(entry: &[u8]) -> (&str, Option<&[u8]>) {
    let mut fields = entry.splitn(2, |&byte| byte == b'\n');
    let key = std::str::from_utf8(fields.next().unwrap_or_default()).unwrap_or("");
    (key, fields.next())
}

fn set_config(command: &mut Command, index: usize, key: &str, value: &OsStr) {
    command
        .env(format!("GIT_CONFIG_KEY_{index}"), key)
        .env(format!("GIT_CONFIG_VALUE_{index}"), value);
}

fn local_setting(key: &str, value: Option<&[u8]>) -> bool {
    if key == "remote.origin.fetch" {
        // A successful push also uses this mapping to update a local ref.
        return value
            .and_then(|value| std::str::from_utf8(value).ok())
            .and_then(|value| value.strip_prefix('+').unwrap_or(value).split_once(':'))
            .is_some_and(|(from, to)| {
                matches!(
                    (from.strip_prefix("refs/heads/"), to.strip_prefix("refs/remotes/origin/")),
                    (Some(branch), Some(tracking)) if !branch.is_empty() && branch == tracking
                )
            });
    }
    matches!(
        key,
        "core.repositoryformatversion"
            | "core.filemode"
            | "core.bare"
            | "core.logallrefupdates"
            | "core.ignorecase"
            | "core.precomposeunicode"
            | "core.symlinks"
            | "extensions.objectformat"
            | "extensions.refstorage"
            | "remote.origin.url"
            | "remote.origin.pushurl"
            | "user.name"
            | "user.email"
            // Development builds before 1.0 recorded here whether only a
            // login could read the repository. Nothing reads it now, and git
            // gives it no meaning, so a library connected then still backs up.
            | "tir.private"
    ) || key
        .strip_prefix("branch.")
        .and_then(|key| key.rsplit_once('.'))
        .is_some_and(|(_, setting)| matches!(setting, "remote" | "merge"))
}

fn credential_setting(key: &str) -> bool {
    key.strip_prefix("credential.").is_some_and(|key| {
        matches!(
            key.rsplit('.').next(),
            Some("helper" | "username" | "usehttppath")
        )
    })
}

fn sandbox_rewrite(key: &str) -> bool {
    key.starts_with("url.") && key.ends_with(".insteadof")
}

fn wrong_destination() -> Error {
    Error::Refused(
        "Git configuration redirects this repository or gives it multiple addresses. \
         Use one GitHub address for both fetching and pushing."
            .into(),
    )
}

pub(crate) fn object_id(id: &str) -> bool {
    matches!(id.len(), 40 | 64) && id.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// A gitfile, link, or worktree's common directory can route operations out
/// of the library even when GIT_DIR is set.
fn git_dir(root: &Path) -> Result<bool, Error> {
    let dir = root.join(".git");
    match fs::symlink_metadata(&dir) {
        Ok(metadata) if metadata.is_dir() => {}
        Ok(_) => {
            return Err(Error::Refused(
                "The library's .git must be a directory, not a file or link.".into(),
            ));
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(Error::Io(error.to_string())),
    }
    match fs::symlink_metadata(dir.join("commondir")) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(true),
        Err(error) => Err(Error::Io(error.to_string())),
        Ok(_) => Err(Error::Refused(
            "The library's .git must not share another repository's storage.".into(),
        )),
    }
}

fn paths(bytes: &[u8]) -> impl Iterator<Item = &[u8]> {
    bytes
        .split(|&byte| byte == 0)
        .filter(|path| !path.is_empty())
}

fn not_a_library_file(path: &str) -> Error {
    Error::Refused(format!(
        "“{path}” is not a Tir file. Tir backs up only its own files."
    ))
}

fn library_path(path: &[u8]) -> Result<&str, Error> {
    let Ok(path) = std::str::from_utf8(path) else {
        return Err(not_a_library_file(&String::from_utf8_lossy(path)));
    };
    if path == ".gitignore" || crate::library::is_backup_path(path) {
        Ok(path)
    } else {
        Err(not_a_library_file(path))
    }
}

fn library_file_identity(root: &Path, path: &str) -> Result<Option<(u64, u64)>, Error> {
    match fs::symlink_metadata(root.join(path)) {
        Ok(metadata) if metadata.is_file() => Ok(Some((metadata.dev(), metadata.ino()))),
        Ok(_) => Err(not_a_library_file(path)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(Error::Io(error.to_string())),
    }
}

/// On a case-folding volume, a successful lookup need not have used the
/// spelling stored in the directory. Cache the shared folder lookups.
fn has_stored_spelling<'a>(
    root: &Path,
    path: &'a str,
    spellings: &mut HashMap<&'a str, bool>,
) -> io::Result<bool> {
    if let Some(&stored) = spellings.get(path) {
        return Ok(stored);
    }
    let (parent, name) = path.rsplit_once('/').unwrap_or(("", path));
    let mut stored = false;
    if parent.is_empty() || has_stored_spelling(root, parent, spellings)? {
        for entry in fs::read_dir(root.join(parent))? {
            if entry?.file_name() == name {
                stored = true;
                break;
            }
        }
    }
    spellings.insert(path, stored);
    Ok(stored)
}

/// A commit's message from the paths it changes: "Back up" and what they
/// belong to, projects by their folders' names.
fn message<'a>(paths: impl Iterator<Item = &'a str>) -> String {
    let mut projects: Vec<&str> = Vec::new();
    let mut dictionary = false;
    let mut library = false;
    for path in paths {
        match path.split_once('/') {
            Some((folder, _)) => {
                if !projects.contains(&folder) {
                    projects.push(folder);
                }
            }
            None if path == "dictionary.txt" => dictionary = true,
            None => library = true,
        }
    }
    projects.sort_unstable();
    let mut parts: Vec<String> = Vec::new();
    const NAMED: usize = 3;
    for project in projects.iter().take(NAMED) {
        parts.push((*project).to_owned());
    }
    if projects.len() > NAMED {
        let more = projects.len() - NAMED;
        parts.push(format!(
            "{more} more {}",
            if more == 1 { "project" } else { "projects" }
        ));
    }
    if dictionary {
        parts.push("the dictionary".into());
    }
    if library && parts.is_empty() {
        parts.push("the library".into());
    }
    match parts.split_last() {
        Some((last, [])) => format!("Back up {last}"),
        Some((last, rest)) => format!("Back up {} and {last}", rest.join(", ")),
        None => "Back up the library".into(),
    }
}

/// Tir's record of GitHub's `branch`.
fn tracking(branch: &str) -> String {
    format!("refs/remotes/{REMOTE}/{branch}")
}

/// How the branch stands against Tir's record of GitHub's.
#[derive(Debug, PartialEq)]
pub struct Standing {
    /// Commits GitHub has not had.
    pub waiting: u32,
    /// Commits GitHub has that the branch lacks.
    pub behind: u32,
    /// When Tir last saw GitHub's branch move, by its push or a fetch, in
    /// milliseconds since 1970; its newest commit's time if Tir has no
    /// record of that.
    pub backed_up: Option<f64>,
}

/// How much of a project or draft GitHub holds.
#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Coverage {
    /// No matching version or version at this path was found.
    None,
    /// It as it is here.
    All,
    /// A version exists at that path, but it does not match.
    Older,
    /// Tir could not check.
    Unknown,
}

/// What a path holds in two commits: its blob in each, `None` where the
/// path is absent, so an added path has no `before` and a deleted one no
/// `after`.
#[derive(serde::Serialize, Debug, PartialEq, Clone)]
pub struct Change {
    pub path: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

/// A draft a project record names that a snapshot lacks.
#[derive(Debug, PartialEq)]
pub struct MissingDraft {
    /// The project's and the draft's names, as the record gives them.
    pub project: String,
    pub draft: String,
    /// The draft's file, as `folder/drafts/file.tir`.
    pub path: String,
}

/// What a push did.
#[derive(Debug, PartialEq)]
pub enum Pushed {
    /// GitHub has every commit.
    Done,
    /// GitHub has commits the branch lacks, so it refused the push.
    Behind,
}

/// Whether `error` says GitHub could not be reached, as when this machine
/// is offline, rather than that it refused.
pub fn unreachable(error: &Error) -> bool {
    const SIGNS: &[&str] = &[
        "could not resolve",
        "temporary failure in name resolution",
        "name or service not known",
        "failed to connect",
        "could not connect",
        "couldn't connect",
        "network is unreachable",
        "no route to host",
        "connection timed out",
        "operation timed out",
        "timeout was reached",
        "connection refused",
        "connection reset",
        "connection closed",
        "recv failure",
    ];
    match error {
        Error::TimedOut => true,
        Error::Failed { message, .. } => {
            let message = message.to_lowercase();
            SIGNS.iter().any(|sign| message.contains(sign))
        }
        _ => false,
    }
}

/// An isolated work tree for querying proposed ignore rules with Git.
struct IgnoreProbe(PathBuf);

impl IgnoreProbe {
    fn new(root: &Path) -> io::Result<Self> {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        loop {
            let next = NEXT.fetch_add(1, Ordering::Relaxed);
            let path = root.join(format!(".git/tir-ignore-{}-{next}", std::process::id()));
            match fs::create_dir(&path) {
                Ok(()) => return Ok(Self(path)),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
                Err(error) => return Err(error),
            }
        }
    }
}

impl Drop for IgnoreProbe {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// A command that ran to its end.
struct Ran {
    status: std::process::ExitStatus,
    stdout: Vec<u8>,
    stderr: Vec<u8>,
}

fn failed(ran: &Ran) -> Error {
    Error::Failed {
        code: ran.status.code(),
        message: said(&String::from_utf8_lossy(&ran.stderr)),
    }
}

/// Runs `command` for at most `limit`; what it printed, or why it failed.
fn output(command: Command, limit: Duration) -> Result<Vec<u8>, Error> {
    let ran = exec(command, limit)?;
    if ran.status.success() {
        Ok(ran.stdout)
    } else {
        Err(failed(&ran))
    }
}

/// Runs `command` for at most `limit`, whether it succeeds or not.
fn exec(mut command: Command, limit: Duration) -> Result<Ran, Error> {
    let deadline = Instant::now() + limit;
    let mut child = command
        .process_group(0)
        .spawn()
        .map_err(|error| match error.kind() {
            io::ErrorKind::NotFound => Error::Missing,
            _ => Error::Io(error.to_string()),
        })?;
    let stdout = read_in_thread(child.stdout.take());
    let stderr = read_in_thread(child.stderr.take());
    let result = (|| {
        // Collect both pipes within the same deadline, before reaping Git:
        // a helper can still hold its pipes open after Git itself exits.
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
        .map_err(|error| Error::Io(error.to_string()))
}

/// Waits for `child` until `deadline`; leaves it unreaped on error.
fn wait(child: &mut Child, deadline: Instant) -> Result<std::process::ExitStatus, Error> {
    let mut pause = Duration::from_millis(1);
    loop {
        if let Some(status) = child
            .try_wait()
            .map_err(|error| Error::Io(error.to_string()))?
        {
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

/// What git said on failing, without its hints: the lines of `stderr` on
/// one line, "fatal: " and "error: " left out, and a full stop where a line
/// ends a sentence without one, before a line starting a new one.
fn said(stderr: &str) -> String {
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

/// Remove credentials, queries and fragments from URLs in Git's output.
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
pub mod tests {
    use super::*;
    use crate::files::tests::TempDir;
    use std::os::unix::fs::PermissionsExt;

    /// Git in a sandbox of `dir`'s, reading `dir/gitconfig`.
    pub fn sandboxed(dir: &TempDir) -> Git {
        Git::sandboxed(dir.0.join("gitconfig"))
    }

    /// The subjects of `root`'s commits, newest first.
    pub fn subjects(git: &Git, root: &Path) -> Vec<String> {
        match git.text(root, &["log", "--format=%s"]) {
            Ok(log) => log.lines().map(str::to_owned).collect(),
            // No commit yet.
            Err(Error::Failed { .. }) => Vec::new(),
            Err(error) => panic!("git log: {error}"),
        }
    }

    /// The paths `root`'s last commit holds.
    pub fn committed(git: &Git, root: &Path) -> Vec<String> {
        let tree = git
            .text(root, &["ls-tree", "-r", "--name-only", "HEAD"])
            .unwrap();
        tree.lines().map(str::to_owned).collect()
    }

    pub fn draft_fixture(words: &str, version: u64) -> String {
        format!(
            "{{\"format\": \"tir-draft\", \"version\": {version}, \
             \"titlePage\": {{\"title\": \"\", \"credit\": \"\", \"authors\": \"\", \
             \"source\": \"\", \"contact\": \"\", \"draftDate\": \"\", \"showDraftDate\": false}}, \
             \"elements\": [{{\"type\": \"action\", \"text\": {}}}]}}\n",
            serde_json::Value::String(words.into())
        )
    }

    pub fn project_fixture(name: &str, version: u64) -> String {
        let (project_id, draft_id) = if version >= 2 {
            (
                format!(", \"id\": {}", serde_json::Value::String(name.into())),
                ", \"id\": \"first\"",
            )
        } else {
            (String::new(), "")
        };
        format!(
            "{{\"format\": \"tir-project\", \"version\": {version}, \"name\": {}{project_id}, \
             \"activeDraft\": \"First Draft.tir\", \"drafts\": [\
             {{\"name\": \"First Draft\", \"file\": \"First Draft.tir\"{draft_id}}}]}}\n",
            serde_json::Value::String(name.into())
        )
    }

    /// A library in `parent`, holding "Salt Line".
    pub fn library_in(parent: &Path) -> PathBuf {
        let root = parent.join("Screenplays");
        fs::create_dir_all(root.join("Salt Line/drafts")).unwrap();
        fs::write(
            root.join("Salt Line/project.json"),
            project_fixture("Salt Line", 1),
        )
        .unwrap();
        fs::write(
            root.join("Salt Line/drafts/First Draft.tir"),
            draft_fixture("INT.", 1),
        )
        .unwrap();
        fs::write(root.join("Salt Line/drafts/First Draft.fountain"), "INT.\n").unwrap();
        root
    }

    fn library(dir: &TempDir) -> PathBuf {
        library_in(&dir.0)
    }

    #[test]
    fn makes_a_repository_that_records_only_tirs_files() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        assert_eq!(git.repository(&root), Ok(Repository::None));
        git.init(&root).unwrap();
        assert_eq!(git.repository(&root), Ok(Repository::Branch(BRANCH.into())));
        assert_eq!(fs::read_to_string(root.join(".gitignore")).unwrap(), IGNORE);
        // What a crash leaves, and what the writer puts in the library.
        fs::write(root.join("Salt Line/drafts/First Draft.tir.7-0.tmp"), "{").unwrap();
        fs::create_dir_all(root.join(".deleting.7-0.tmp/drafts")).unwrap();
        fs::write(root.join(".deleting.7-0.tmp/project.json"), "{}\n").unwrap();
        fs::write(root.join("Salt Line/research.pdf"), "%PDF").unwrap();
        // Hidden names Tir never gives, which its `.gitignore` lets through:
        // an editor's lock, another system's metadata, a hidden folder.
        fs::write(root.join("Salt Line/drafts/.#First Draft.tir"), "lock").unwrap();
        fs::write(root.join("Salt Line/drafts/._First Draft.tir"), "meta").unwrap();
        fs::create_dir_all(root.join(".old/drafts")).unwrap();
        fs::write(root.join(".old/project.json"), "{}\n").unwrap();
        fs::write(root.join(".old/drafts/First Draft.tir"), "{}\n").unwrap();
        fs::write(root.join("notes.txt"), "notes").unwrap();
        fs::write(root.join("dictionary.txt"), "Tomás\n").unwrap();
        assert!(git.changed(&root).unwrap());
        assert_eq!(
            git.commit(&root).unwrap().as_deref(),
            Some("Back up Salt Line and the dictionary")
        );
        assert_eq!(
            committed(&git, &root),
            [
                ".gitignore",
                "Salt Line/drafts/First Draft.fountain",
                "Salt Line/drafts/First Draft.tir",
                "Salt Line/project.json",
                "dictionary.txt",
            ]
        );
        assert!(!git.changed(&root).unwrap());
        assert_eq!(git.commit(&root), Ok(None));
        assert_eq!(subjects(&git, &root).len(), 1);
    }

    #[test]
    fn refuses_unrelated_files_without_rewriting_the_index() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        git.commit(&root).unwrap();
        let foreign = "Salt Line/research.pdf";
        fs::write(root.join(foreign), "%PDF").unwrap();
        fs::write(root.join(".gitignore"), "").unwrap();
        assert!(git.commit(&root).unwrap_err().to_string().contains(foreign));
        assert!(
            git.run(&root, &["diff", "--cached", "--name-only"])
                .unwrap()
                .is_empty()
        );
        fs::write(root.join(".gitignore"), IGNORE).unwrap();
        git.run(&root, &["add", "-f", "--", foreign]).unwrap();
        assert!(git.commit(&root).unwrap_err().to_string().contains(foreign));
        assert_eq!(
            git.text(&root, &["diff", "--cached", "--name-only"])
                .unwrap(),
            foreign
        );
        assert_eq!(subjects(&git, &root).len(), 1);
    }

    #[test]
    fn keeps_a_gitignore_already_there() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        fs::write(root.join(".gitignore"), "*.pdf\n").unwrap();
        git.init(&root).unwrap();
        assert_eq!(
            fs::read_to_string(root.join(".gitignore")).unwrap(),
            "*.pdf\n"
        );
    }

    #[test]
    fn commits_with_the_writers_name_when_git_has_one() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        git.commit(&root).unwrap();
        assert_eq!(
            git.text(&root, &["log", "-1", "--format=%an <%ae>"])
                .unwrap(),
            "Tir <tir@localhost>"
        );
        fs::write(
            dir.0.join("gitconfig"),
            "[user]\n\tname = Mara Ellison\n\temail = mara@example.com\n",
        )
        .unwrap();
        fs::write(root.join("Salt Line/drafts/First Draft.tir"), "{\"x\":1}\n").unwrap();
        assert_eq!(
            git.commit(&root).unwrap().as_deref(),
            Some("Back up Salt Line")
        );
        assert_eq!(
            git.text(&root, &["log", "-1", "--format=%an <%ae>"])
                .unwrap(),
            "Mara Ellison <mara@example.com>"
        );
    }

    #[test]
    fn runs_no_hook_and_signs_nothing() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        // A hook that would refuse every commit, and signing that cannot work.
        let hooks = dir.0.join("hooks");
        fs::create_dir(&hooks).unwrap();
        let hook = hooks.join("pre-commit");
        fs::write(&hook, "#!/bin/sh\nexit 1\n").unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        fs::write(
            dir.0.join("gitconfig"),
            format!(
                "[core]\n\thooksPath = {}\n[commit]\n\tgpgSign = true\n[gpg]\n\tprogram = /nonexistent/gpg\n",
                hooks.display()
            ),
        )
        .unwrap();
        assert!(git.commit(&root).unwrap().is_some());
    }

    #[test]
    fn backs_up_draft_bytes_without_ambient_filters_or_url_rewrites() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        let other = dir.0.join("other.git");
        elsewhere(&dir, &dir.0, &["init", "-q", "--bare", "other.git"]);
        let config = format!(
            "[filter \"draft\"]\n\tclean = /nonexistent/filter\n\trequired = true\n\
             [url \"{}\"]\n\tpushInsteadOf = {}\n",
            other.display(),
            bare.display(),
        );
        fs::write(dir.0.join("gitconfig"), config).unwrap();
        fs::create_dir_all(root.join(".git/info")).unwrap();
        fs::write(root.join(".git/info/attributes"), "*.tir filter=draft\n").unwrap();
        let draft = "{\"scene\":\"Salt Line\"}\n";
        edit(&root, draft);
        git.commit(&root).unwrap();
        let url = bare.to_str().unwrap();
        git.verify_destination(&root, url).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let id = format!("{BRANCH}:Salt Line/drafts/First Draft.tir");
        assert_eq!(elsewhere(&dir, &bare, &["show", &id]), draft.trim_end());
        assert_eq!(
            elsewhere(&dir, &bare, &["cat-file", "-s", &id]),
            draft.len().to_string()
        );
        assert_eq!(
            elsewhere(&dir, &other, &["rev-list", "--count", "--all"]),
            "0"
        );
    }

    #[test]
    fn refuses_repository_settings_that_widen_backups_authority() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        for (key, value, reported) in [
            (
                "remote.origin.receivepack",
                "/nonexistent/receive-pack",
                "remote.*.receivepack",
            ),
            (
                "credential.https://github.com.helper",
                "/nonexistent/helper",
                "credential.*.helper",
            ),
            ("include.path", "/nonexistent/config", "include.path"),
            (
                "remote.origin.fetch",
                "+refs/heads/*:refs/heads/mirror/*",
                "remote.*.fetch",
            ),
        ] {
            elsewhere(&dir, &root, &["config", key, value]);
            let error = git.push(&root, BRANCH, NETWORK).unwrap_err().to_string();
            assert!(error.contains(reported), "{error}");
            assert_eq!(
                elsewhere(&dir, &bare, &["rev-list", "--count", "--all"]),
                "0"
            );
            elsewhere(&dir, &root, &["config", "--unset", key]);
        }
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        assert_eq!(
            elsewhere(&dir, &bare, &["rev-list", "--count", "--all"]),
            "1"
        );
    }

    #[test]
    fn uses_the_trusted_https_credential_helper_chain_including_resets() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        let general = dir.0.join("general");
        let github = dir.0.join("github");
        fs::write(&general, "https://wrong:wrong@github.com\n").unwrap();
        fs::write(
            &github,
            "https://mara:fixture@github.com/mara/screenplays.git\n",
        )
        .unwrap();
        fs::write(
            dir.0.join("gitconfig"),
            format!(
                "[credential]\n\thelper = store --file={}\n[include]\n\tpath = github-login\n",
                general.display()
            ),
        )
        .unwrap();
        fs::write(
            dir.0.join("github-login"),
            format!(
                "[credential \"https://github.com\"]\n\thelper =\n\thelper = store --file={}\n\tuseHttpPath\n",
                github.display(),
            ),
        )
        .unwrap();
        let input = dir.0.join("request");
        fs::write(
            &input,
            "protocol=https\nhost=github.com\npath=mara/screenplays.git\n\n",
        )
        .unwrap();
        let mut command = git.network(&root).unwrap();
        command
            .args(["credential", "fill"])
            .stdin(fs::File::open(input).unwrap());
        let answer = String::from_utf8(output(command, LOCAL).unwrap()).unwrap();
        assert!(answer.lines().any(|line| line == "username=mara"));
        assert!(answer.lines().any(|line| line == "password=fixture"));
    }

    #[test]
    fn stays_in_the_library_inside_another_repository() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let outer = dir.0.join("outer");
        fs::create_dir(&outer).unwrap();
        git.run(&outer, &["init", "-q"]).unwrap();
        // A library inside another repository's work tree is no repository
        // until Tir makes it one of its own.
        let root = library_in(&outer);
        assert_eq!(git.repository(&root), Ok(Repository::None));
        git.init(&root).unwrap();
        git.commit(&root).unwrap();
        assert_eq!(subjects(&git, &root), ["Back up Salt Line"]);
        assert!(subjects(&git, &outer).is_empty());
        assert_eq!(
            git.text(&outer, &["status", "--porcelain"]).unwrap(),
            "?? Screenplays/"
        );
        // Whatever the environment names, each command names the library's
        // repository and nothing else's.
        let command = git.command(&root);
        let envs: Vec<_> = command.get_envs().collect();
        for name in ELSEWHERE {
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

    /// Git that is not there, as on a machine without git.
    pub fn missing(dir: &TempDir) -> Git {
        Git {
            program: dir.0.join("no-git-here"),
            sandbox: Some(dir.0.join("gitconfig")),
            folder_lock: None,
        }
    }

    #[test]
    fn reports_a_missing_git() {
        let dir = TempDir::new();
        let git = missing(&dir);
        let root = library(&dir);
        fs::create_dir(root.join(".git")).unwrap();
        assert_eq!(git.repository(&root), Err(Error::Missing));
        assert_eq!(git.commit(&root), Err(Error::Missing));
        assert_eq!(
            Error::Missing.to_string(),
            "Tir could not find git on this machine."
        );
    }

    #[test]
    fn reports_a_damaged_repository() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        git.commit(&root).unwrap();
        fs::remove_file(root.join(".git/HEAD")).unwrap();
        let Err(Error::Failed { message, .. }) = git.repository(&root) else {
            panic!("a repository without HEAD read as whole");
        };
        assert!(message.starts_with("not a git repository"), "{message}");
        // Git can follow gitfiles or symlinks; Tir must not do that.
        let other = dir.0.join("other");
        fs::create_dir(&other).unwrap();
        fs::write(
            other.join(".git"),
            format!("gitdir: {}\n", root.join(".git").display()),
        )
        .unwrap();
        assert!(matches!(git.repository(&other), Err(Error::Refused(_))));
        fs::remove_file(other.join(".git")).unwrap();
        std::os::unix::fs::symlink(root.join(".git"), other.join(".git")).unwrap();
        assert!(matches!(
            git.run(&other, &["status"]),
            Err(Error::Refused(_))
        ));
    }

    #[test]
    fn finds_a_detached_head_and_an_operation_under_way() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        git.commit(&root).unwrap();
        git.run(&root, &["checkout", "-q", "--detach"]).unwrap();
        assert_eq!(git.repository(&root), Ok(Repository::Detached));
        git.run(&root, &["checkout", "-q", BRANCH]).unwrap();
        let head = git.text(&root, &["rev-parse", "HEAD"]).unwrap();
        fs::write(root.join(".git/MERGE_HEAD"), format!("{head}\n")).unwrap();
        assert_eq!(git.repository(&root), Ok(Repository::Busy("merge")));
        fs::remove_file(root.join(".git/MERGE_HEAD")).unwrap();
        fs::create_dir(root.join(".git/rebase-merge")).unwrap();
        assert_eq!(git.repository(&root), Ok(Repository::Busy("rebase")));
        fs::remove_dir(root.join(".git/rebase-merge")).unwrap();
        fs::write(root.join(".git/SQUASH_MSG"), "Squashed\n").unwrap();
        assert_eq!(git.repository(&root), Ok(Repository::Busy("squash merge")));
        fs::remove_file(root.join(".git/SQUASH_MSG")).unwrap();
        // A stash popped over other changes leaves its conflict, and no file
        // in .git saying so.
        let draft = root.join("Salt Line/drafts/First Draft.tir");
        fs::write(&draft, "{\"stashed\":1}\n").unwrap();
        git.run(&root, &["stash", "-q"]).unwrap();
        fs::write(&draft, "{\"committed\":1}\n").unwrap();
        git.commit(&root).unwrap();
        assert!(git.run(&root, &["stash", "pop", "-q"]).is_err());
        assert_eq!(git.repository(&root), Ok(Repository::Conflicted));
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
    fn names_what_a_commit_backs_up() {
        let cases: [(&[&str], &str); 6] = [
            (&["Salt Line/drafts/First Draft.tir"], "Back up Salt Line"),
            (
                &[
                    "Salt Line/project.json",
                    "Low Tide/drafts/A.tir",
                    "Salt Line/drafts/A.tir",
                ],
                "Back up Low Tide and Salt Line",
            ),
            (&["dictionary.txt"], "Back up the dictionary"),
            (&[".gitignore"], "Back up the library"),
            (
                &[
                    "A/project.json",
                    "B/project.json",
                    "C/project.json",
                    "D/project.json",
                    "E/x",
                    "dictionary.txt",
                ],
                "Back up A, B, C, 2 more projects and the dictionary",
            ),
            (
                &["A/x", "B/x", "C/x", "D/x", ".gitignore"],
                "Back up A, B, C and 1 more project",
            ),
        ];
        for (paths, expected) in cases {
            assert_eq!(message(paths.iter().copied()), expected, "{paths:?}");
        }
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
        // Users that are no secret, and addresses with no login, stay.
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

    /// Runs git as on another machine, or to make a bare repository: in
    /// `cwd`, reading only `dir/gitconfig`, outside any library.
    pub fn elsewhere(dir: &TempDir, cwd: &Path, args: &[&str]) -> String {
        elsewhere_with(dir, cwd, &[], args)
    }

    /// `elsewhere`, with the environment `env` added.
    pub fn elsewhere_with(
        dir: &TempDir,
        cwd: &Path,
        env: &[(&str, &str)],
        args: &[&str],
    ) -> String {
        let mut command = Command::new("git");
        for name in ELSEWHERE {
            command.env_remove(name);
        }
        let output = command
            .current_dir(cwd)
            .env("GIT_CONFIG_GLOBAL", dir.0.join("gitconfig"))
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_ALLOW_PROTOCOL", "file")
            .env("LC_ALL", "C")
            .envs(env.iter().copied())
            .args([
                "-c",
                "user.name=Other",
                "-c",
                "user.email=other@example.com",
            ])
            .args(args)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8(output.stdout)
            .unwrap()
            .trim_end()
            .to_owned()
    }

    /// A bare repository standing for GitHub's, `dir/github.git`, empty.
    pub fn github(dir: &TempDir) -> PathBuf {
        let bare = dir.0.join("github.git");
        elsewhere(
            dir,
            &dir.0,
            &[
                "init",
                "-q",
                "--bare",
                "--initial-branch",
                BRANCH,
                "github.git",
            ],
        );
        bare
    }

    /// The library with one commit, connected to `remote`.
    fn connected(dir: &TempDir, git: &Git, remote: &Path) -> PathBuf {
        let root = library(dir);
        git.init(&root).unwrap();
        git.commit(&root).unwrap();
        git.run(&root, &["remote", "add", REMOTE, remote.to_str().unwrap()])
            .unwrap();
        root
    }

    fn edit(root: &Path, text: &str) {
        fs::write(root.join("Salt Line/drafts/First Draft.tir"), text).unwrap();
    }

    #[test]
    fn pushes_to_github_and_counts_what_waits() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        assert_eq!(git.remote(&root).unwrap(), Some(bare.display().to_string()));
        // Never pushed: every commit waits.
        let standing = git.standing(&root, BRANCH).unwrap();
        assert_eq!(
            (standing.waiting, standing.behind, standing.backed_up),
            (1, 0, None)
        );
        // GitHub's repository is empty: there is nothing to hear yet.
        git.fetch(&root, BRANCH, NETWORK).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let head = git.text(&root, &["rev-parse", "HEAD"]).unwrap();
        assert_eq!(elsewhere(&dir, &bare, &["rev-parse", BRANCH]), head);
        let standing = git.standing(&root, BRANCH).unwrap();
        assert_eq!((standing.waiting, standing.behind), (0, 0));
        // GitHub's branch moved just now.
        assert!(within_a_minute_of_now(standing.backed_up), "{standing:?}");
        edit(&root, "{\"two\":2}\n");
        git.commit(&root).unwrap();
        edit(&root, "{\"three\":3}\n");
        git.commit(&root).unwrap();
        assert_eq!(git.standing(&root, BRANCH).unwrap().waiting, 2);
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        assert_eq!(git.standing(&root, BRANCH).unwrap().waiting, 0);
        assert_eq!(
            elsewhere(&dir, &bare, &["rev-list", "--count", BRANCH]),
            "3"
        );
    }

    #[test]
    fn refuses_to_send_unrelated_files_deleted_from_the_current_tree() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        let foreign = "Salt Line/research.pdf";
        fs::write(root.join(foreign), "%PDF").unwrap();
        elsewhere(&dir, &root, &["add", "-f", foreign]);
        elsewhere(&dir, &root, &["commit", "-qm", "Local research"]);
        elsewhere(&dir, &root, &["rm", "-q", foreign]);
        elsewhere(&dir, &root, &["commit", "-qm", "Remove local research"]);
        assert!(!git.changed(&root).unwrap());
        assert!(
            git.push(&root, BRANCH, NETWORK)
                .unwrap_err()
                .to_string()
                .contains(foreign)
        );
        assert_eq!(
            elsewhere(&dir, &bare, &["rev-list", "--count", "--all"]),
            "0"
        );
    }

    #[test]
    fn a_github_ahead_refuses_the_push_and_nothing_is_merged() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        git.push(&root, BRANCH, NETWORK).unwrap();
        // The other machine pushes a change to the same draft.
        elsewhere(
            &dir,
            &dir.0,
            &["clone", "-q", bare.to_str().unwrap(), "laptop"],
        );
        let laptop = dir.0.join("laptop");
        edit(&laptop, "{\"laptop\":1}\n");
        elsewhere(&dir, &laptop, &["commit", "-q", "-am", "On the laptop"]);
        elsewhere(&dir, &laptop, &["push", "-q", "origin", BRANCH]);
        // This machine records its own change.
        edit(&root, "{\"desktop\":1}\n");
        git.commit(&root).unwrap();
        let head = git.text(&root, &["rev-parse", "HEAD"]).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Behind));
        // Once Tir has heard, it says so too.
        git.fetch(&root, BRANCH, NETWORK).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Behind));
        let standing = git.standing(&root, BRANCH).unwrap();
        assert_eq!((standing.waiting, standing.behind), (1, 1));
        // Nothing merged: the branch, the draft and GitHub are as they were.
        assert_eq!(git.text(&root, &["rev-parse", "HEAD"]).unwrap(), head);
        assert_eq!(
            fs::read_to_string(root.join("Salt Line/drafts/First Draft.tir")).unwrap(),
            "{\"desktop\":1}\n"
        );
        assert_eq!(
            elsewhere(&dir, &bare, &["log", "-1", "--format=%s", BRANCH]),
            "On the laptop"
        );
        assert!(!git.changed(&root).unwrap());
    }

    #[test]
    fn an_unreachable_github_fails_until_it_is_back() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        let away = dir.0.join("away.git");
        fs::rename(&bare, &away).unwrap();
        let error = git.push(&root, BRANCH, NETWORK).unwrap_err();
        assert!(
            matches!(&error, Error::Failed { message, .. } if message.contains("does not appear to be a git repository")),
            "{error:?}"
        );
        assert!(git.fetch(&root, BRANCH, NETWORK).is_err());
        assert_eq!(git.standing(&root, BRANCH).unwrap().waiting, 1);
        fs::rename(&away, &bare).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        assert_eq!(git.standing(&root, BRANCH).unwrap().waiting, 0);
    }

    #[test]
    fn tells_an_unreachable_github_from_a_refusal() {
        // What git says, with curl's and ssh's words, offline.
        let offline = [
            "unable to access 'https://github.com/you/screenplays.git/': Could not resolve host: github.com",
            "unable to access 'https://github.com/you/screenplays.git/': Failed to connect to github.com port 443 after 35 ms: Could not connect to server",
            "ssh: Could not resolve hostname github.com: Temporary failure in name resolution Could not read from remote repository.",
            "ssh: connect to host github.com port 22: Network is unreachable Could not read from remote repository.",
            "ssh: connect to host github.com port 22: Connection timed out Could not read from remote repository.",
        ];
        for message in offline {
            let error = Error::Failed {
                code: Some(128),
                message: message.into(),
            };
            assert!(unreachable(&error), "{message}");
        }
        assert!(unreachable(&Error::TimedOut));
        let refused = [
            "git@github.com: Permission denied (publickey). Could not read from remote repository.",
            "remote: Repository not found. repository 'https://github.com/you/screenplays.git/' not found",
            "could not read Username for 'https://github.com': terminal prompts disabled",
            "Host key verification failed. Could not read from remote repository.",
        ];
        for message in refused {
            let error = Error::Failed {
                code: Some(128),
                message: message.into(),
            };
            assert!(!unreachable(&error), "{message}");
        }
        assert!(!unreachable(&Error::Missing));
    }

    #[test]
    fn tells_how_much_of_a_project_or_draft_github_holds() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        let draft = "Salt Line/drafts/First Draft.tir";
        // Never pushed: none of it.
        assert_eq!(
            git.coverage(&root, BRANCH, "Salt Line/").unwrap(),
            Coverage::None
        );
        git.push(&root, BRANCH, NETWORK).unwrap();
        assert_eq!(
            git.coverage(&root, BRANCH, "Salt Line/").unwrap(),
            Coverage::All
        );
        assert_eq!(git.coverage(&root, BRANCH, draft).unwrap(), Coverage::All);
        // Saved since, recorded or not: an older version.
        edit(&root, "{\"later\":1}\n");
        assert_eq!(git.coverage(&root, BRANCH, draft).unwrap(), Coverage::Older);
        git.commit(&root).unwrap();
        assert_eq!(
            git.coverage(&root, BRANCH, "Salt Line/").unwrap(),
            Coverage::Older
        );
        git.push(&root, BRANCH, NETWORK).unwrap();
        assert_eq!(
            git.coverage(&root, BRANCH, "Salt Line/").unwrap(),
            Coverage::All
        );
        // Files backup never holds go with the project when it is deleted;
        // a write's leftover does not count.
        fs::write(root.join("Salt Line/research.pdf"), "%PDF").unwrap();
        assert_eq!(
            git.coverage(&root, BRANCH, "Salt Line/").unwrap(),
            Coverage::Older
        );
        fs::remove_file(root.join("Salt Line/research.pdf")).unwrap();
        fs::write(root.join("Salt Line/drafts/First Draft.123-1.tmp"), "{").unwrap();
        assert_eq!(
            git.coverage(&root, BRANCH, "Salt Line/").unwrap(),
            Coverage::All
        );
        fs::remove_file(root.join("Salt Line/drafts/First Draft.123-1.tmp")).unwrap();
        // A new draft not yet recorded leaves its project older.
        fs::write(root.join("Salt Line/drafts/Rewrite.tir"), "{\"new\":1}\n").unwrap();
        assert_eq!(
            git.coverage(&root, BRANCH, "Salt Line/").unwrap(),
            Coverage::Older
        );
        assert_eq!(
            git.coverage(&root, BRANCH, "Salt Line/drafts/Rewrite.tir")
                .unwrap(),
            Coverage::None
        );
        // A name with pattern characters is only itself.
        fs::create_dir_all(root.join("[Salt] Line/drafts")).unwrap();
        fs::write(root.join("[Salt] Line/project.json"), "{}\n").unwrap();
        assert_eq!(
            git.coverage(&root, BRANCH, "[Salt] Line/").unwrap(),
            Coverage::None
        );
        assert_eq!(git.coverage(&root, BRANCH, "S*/").unwrap(), Coverage::None);
    }

    #[test]
    fn finds_renamed_draft_bytes_only_in_known_remote_history() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        let original = "Salt Line/drafts/First Draft.tir";
        let renamed = "Salt Line/drafts/[Final] Rêwrite.tir";
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));

        // The name has never reached the remote, but the draft has.
        fs::rename(root.join(original), root.join(renamed)).unwrap();
        assert_eq!(git.coverage(&root, BRANCH, renamed), Ok(Coverage::All));

        // A local commit alone doesn't make edited bytes recoverable.
        fs::write(root.join(renamed), "{\"local\":1}\n").unwrap();
        git.commit(&root).unwrap();
        assert_eq!(git.coverage(&root, BRANCH, renamed), Ok(Coverage::None));
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));

        // The original is no longer at either path at the remote tip.
        fs::write(root.join(renamed), draft_fixture("INT.", 1)).unwrap();
        assert_eq!(git.coverage(&root, BRANCH, renamed), Ok(Coverage::All));
        fs::write(root.join(renamed), "{\"new\":1}\n").unwrap();
        assert_eq!(git.coverage(&root, BRANCH, renamed), Ok(Coverage::Older));

        // Identical bytes in another project are not evidence for this one.
        let other = "Tide Line/drafts/First Draft.tir";
        fs::create_dir_all(root.join("Tide Line/drafts")).unwrap();
        fs::write(root.join(other), draft_fixture("INT.", 1)).unwrap();
        assert_eq!(git.coverage(&root, BRANCH, other), Ok(Coverage::None));
    }

    /// Whether `time`, in milliseconds since 1970, is within a minute of now.
    fn within_a_minute_of_now(time: Option<f64>) -> bool {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs_f64()
            * 1000.0;
        time.is_some_and(|time| (now - time).abs() < 60_000.0)
    }

    #[test]
    fn says_when_github_last_moved_not_when_its_newest_commit_was_made() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        edit(&root, "{\"old\":1}\n");
        let old = [
            ("GIT_AUTHOR_DATE", "2020-01-01T00:00:00Z"),
            ("GIT_COMMITTER_DATE", "2020-01-01T00:00:00Z"),
        ];
        elsewhere_with(&dir, &root, &old, &["commit", "-qam", "Long ago"]);
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let standing = git.standing(&root, BRANCH).unwrap();
        assert!(within_a_minute_of_now(standing.backed_up), "{standing:?}");
        // No record of when it moved: the newest commit's time.
        fs::remove_dir_all(root.join(".git/logs")).unwrap();
        assert_eq!(
            git.standing(&root, BRANCH).unwrap().backed_up,
            Some(1_577_836_800_000.0)
        );
    }

    #[test]
    fn holds_no_commit_before_its_first_even_one_git_has() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        let tree = elsewhere(&dir, &root, &["write-tree"]);
        let made = elsewhere(&dir, &root, &["commit-tree", &tree, "-m", "Elsewhere"]);
        assert_eq!(git.holds(&root, &made), Ok(false));
    }

    #[test]
    fn a_ref_naming_a_missing_commit_is_damaged_not_absent() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let head = git.text(&root, &["rev-parse", "HEAD"]).unwrap();
        fs::remove_file(root.join(".git/objects").join(&head[..2]).join(&head[2..])).unwrap();
        assert!(git.head(&root).is_err());
        assert!(git.heard(&root, BRANCH).is_err());
        assert!(git.standing(&root, BRANCH).is_err());
        assert!(git.push(&root, BRANCH, NETWORK).is_err());
        assert!(git.coverage(&root, BRANCH, "Salt Line/").is_err());
        assert!(git.holds(&root, &head).is_err());
    }

    #[test]
    fn follows_githubs_branch_when_it_is_deleted_or_rewound() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        let first = git.text(&root, &["rev-parse", "HEAD"]).unwrap();
        edit(&root, "{\"two\":2}\n");
        git.commit(&root).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let head = git.text(&root, &["rev-parse", "HEAD"]).unwrap();
        let main = format!("refs/heads/{BRANCH}");
        // Deleted on GitHub: it holds none of the commits.
        elsewhere(&dir, &bare, &["update-ref", "-d", &main]);
        git.fetch(&root, BRANCH, NETWORK).unwrap();
        assert_eq!(git.commit_id(&root, &tracking(BRANCH)), Ok(None));
        let standing = git.standing(&root, BRANCH).unwrap();
        assert_eq!((standing.waiting, standing.behind), (2, 0));
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        assert_eq!(elsewhere(&dir, &bare, &["rev-parse", &main]), head);
        // Rewound on GitHub to the first commit: the second waits again.
        elsewhere(&dir, &bare, &["update-ref", &main, &first]);
        git.fetch(&root, BRANCH, NETWORK).unwrap();
        let standing = git.standing(&root, BRANCH).unwrap();
        assert_eq!((standing.waiting, standing.behind), (1, 0));
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        assert_eq!(elsewhere(&dir, &bare, &["rev-parse", &main]), head);
    }

    #[test]
    fn keeps_draft_dates_right_as_head_moves() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        let drafts = root.join("Salt Line/drafts");
        fs::write(drafts.join("Second.tir"), "{}\n").unwrap();
        let commit = |subject: &str, date: &str| {
            elsewhere(&dir, &root, &["add", "--all"]);
            elsewhere(&dir, &root, &["commit", "-qm", subject, "--date", date]);
        };
        commit("Drafts", "2020-01-01T00:00:00Z");
        let mut dates = DraftDates::default();
        // Each draft's date as listed, from a modification time later than
        // any commit.
        let listed = |dates: &mut DraftDates, files: &[&str]| {
            let mut edited = vec![2e12; files.len()];
            dates.prefer_committed(
                &git,
                &root,
                files
                    .iter()
                    .zip(edited.iter_mut())
                    .map(|(file, edited)| ("Salt Line", *file, edited)),
            );
            edited
        };
        let jan = 1_577_836_800_000.0;
        let feb = 1_580_515_200_000.0;
        let mar = 1_583_020_800_000.0;
        assert_eq!(
            listed(&mut dates, &["First Draft.tir", "Second.tir"]),
            [jan, jan]
        );
        // A date only the cache holds, for a draft never committed, stays
        // while HEAD moves on from it: only the new commits are walked.
        dates
            .commits
            .insert("Salt Line/drafts/Kept.tir".into(), Some(42.0));

        fs::write(drafts.join("First Draft.tir"), "{\"two\":2}\n").unwrap();
        commit("First", "2020-02-01T00:00:00Z");
        assert_eq!(
            listed(&mut dates, &["First Draft.tir", "Second.tir", "Kept.tir"]),
            [feb, jan, 42.0]
        );
        fs::write(drafts.join("Second.tir"), "{\"two\":2}\n").unwrap();
        fs::remove_file(drafts.join("First Draft.tir")).unwrap();
        commit("Second", "2020-03-01T00:00:00Z");
        // Made again since, not yet recorded: its own date, not the deleted one's.
        fs::write(drafts.join("First Draft.tir"), "{}\n").unwrap();
        assert_eq!(
            listed(&mut dates, &["First Draft.tir", "Second.tir", "Kept.tir"]),
            [2e12, mar, 42.0]
        );
        // HEAD moved to no descendant: the whole history again.
        elsewhere(&dir, &root, &["reset", "-q", "--hard", "HEAD~2"]);
        assert_eq!(
            listed(&mut dates, &["First Draft.tir", "Second.tir", "Kept.tir"]),
            [jan, jan, 2e12]
        );
    }

    #[test]
    fn walks_the_whole_history_after_a_walk_that_failed() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        let commit = |date: &str| {
            elsewhere(&dir, &root, &["add", "--all"]);
            elsewhere(&dir, &root, &["commit", "-qm", "Drafts", "--date", date]);
        };
        commit("2020-01-01T00:00:00Z");
        let head = git.text(&root, &["rev-parse", "HEAD"]).unwrap();
        // As a walk that failed or timed out leaves it for its HEAD.
        let mut dates = DraftDates {
            head,
            ..DraftDates::default()
        };
        fs::write(root.join("dictionary.txt"), "Harbour\n").unwrap();
        commit("2020-02-01T00:00:00Z");
        let mut edited = 2e12;
        dates.prefer_committed(
            &git,
            &root,
            std::iter::once(("Salt Line", "First Draft.tir", &mut edited)),
        );
        assert_eq!(edited, 1_577_836_800_000.0);
    }

    /// Git run through `script`, a shell script that ends by running git
    /// with the arguments it was given.
    pub fn wrapped(dir: &TempDir, script: &str) -> Git {
        let program = dir.0.join("wrapped-git");
        fs::write(&program, format!("#!/bin/sh\n{script}\nexec git \"$@\"\n")).unwrap();
        fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
        Git {
            program,
            sandbox: Some(dir.0.join("gitconfig")),
            folder_lock: None,
        }
    }
}
