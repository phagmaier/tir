use super::config::{credential_setting, sandbox_rewrite};
use super::runner::{exec, failed, output, said};
use super::{Error, Git, REMOTE, library_path, paths, tracking};
use std::path::Path;
use std::process::Command;
use std::time::{Duration, Instant};

pub const NETWORK: Duration = Duration::from_secs(120);

const UNATTENDED_SSH: &str = "ssh -o BatchMode=yes -o ConnectTimeout=20";

#[derive(Debug, PartialEq)]
pub enum Pushed {
    Done,
    Behind,
}

pub struct DefaultBranch {
    pub name: String,
    pub tip: String,
}

impl Git {
    fn network(&self, root: &Path) -> Result<Command, Error> {
        self.network_with(self.command_in(root)?, self.command(root))
    }

    fn network_with(&self, mut command: Command, query: Command) -> Result<Command, Error> {
        command
            .env("GIT_ASKPASS", "")
            .env("SSH_ASKPASS_REQUIRE", "never")
            .env("GCM_INTERACTIVE", "never")
            .env("GIT_SSH_COMMAND", UNATTENDED_SSH)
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

    pub fn branch_tips(
        &self,
        root: &Path,
        url: &str,
        limit: Duration,
    ) -> Result<Vec<String>, Error> {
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
            .map(|(tip, _)| tip.to_owned())
            .collect())
    }

    pub fn prepare_backup(&self, root: &Path, url: &str) -> Result<(), Error> {
        self.init_repository(root)?;
        self.connect(root, url)
    }

    pub fn download_backup(&self, root: &Path) -> Result<DefaultBranch, Error> {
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
        Ok(DefaultBranch {
            name: branch.to_owned(),
            tip,
        })
    }

    pub fn checkout_backup(&self, root: &Path, branch: &DefaultBranch) -> Result<(), Error> {
        self.run(
            root,
            &[
                "symbolic-ref",
                "HEAD",
                &format!("refs/heads/{}", branch.name),
            ],
        )?;
        self.run(root, &["reset", "--hard", &branch.tip]).map(drop)
    }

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
            Err(Error::Failed { message, .. }) if no_such_remote_branch(&message, branch) => self
                .run(root, &["update-ref", "-d", &tracking(branch)])
                .map(drop),
            Err(error) => Err(error),
        }
    }

    pub fn push(&self, root: &Path, branch: &str, limit: Duration) -> Result<Pushed, Error> {
        let source = format!("refs/heads/{branch}");
        let Some(head) = self.commit_id(root, &source)? else {
            return Ok(Pushed::Done);
        };
        self.check_outgoing_history(root, branch, &head)?;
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
        if let Some(refused) = refused_ref(&stdout) {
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
        self.run(root, &["update-ref", &tracking(branch), &head])?;
        Ok(Pushed::Done)
    }

    fn check_outgoing_history(&self, root: &Path, branch: &str, head: &str) -> Result<(), Error> {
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
            head,
        ];
        history.extend(known.as_deref());
        let outgoing = self.run(root, &history)?;
        paths(&outgoing).try_for_each(|path| library_path(path).map(drop))
    }
}

fn no_such_remote_branch(message: &str, branch: &str) -> bool {
    message.starts_with(&format!("couldn't find remote ref refs/heads/{branch}"))
}

fn refused_ref(porcelain: &str) -> Option<&str> {
    porcelain.lines().find(|line| line.starts_with('!'))
}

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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::BRANCH;
    use crate::git::fixtures::{connected, edit, library, within_a_minute_of_now};
    use crate::git::runner::LOCAL;
    use crate::test_support::{TempDir, elsewhere, github, sandboxed};
    use std::fs;

    #[test]
    fn pushes_to_github_and_counts_what_waits() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        assert_eq!(git.remote(&root).unwrap(), Some(bare.display().to_string()));
        let standing = git.standing(&root, BRANCH).unwrap();
        assert_eq!(
            (standing.waiting, standing.behind, standing.backed_up),
            (1, 0, None)
        );
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let head = git.text(&root, &["rev-parse", "HEAD"]).unwrap();
        assert_eq!(elsewhere(&dir, &bare, &["rev-parse", BRANCH]), head);
        let standing = git.standing(&root, BRANCH).unwrap();
        assert_eq!((standing.waiting, standing.behind), (0, 0));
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
    fn hears_no_branch_from_an_empty_github() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        elsewhere(&dir, &root, &["update-ref", &tracking(BRANCH), "HEAD"]);
        git.fetch(&root, BRANCH, NETWORK).unwrap();
        assert_eq!(git.heard(&root, BRANCH), Ok(None));
    }

    #[test]
    fn a_push_records_githubs_branch_without_a_fetch_mapping() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = connected(&dir, &git, &bare);
        elsewhere(&dir, &root, &["config", "--unset", "remote.origin.fetch"]);
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        assert_eq!(git.heard(&root, BRANCH), git.head(&root));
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
        elsewhere(
            &dir,
            &dir.0,
            &["clone", "-q", bare.to_str().unwrap(), "laptop"],
        );
        let laptop = dir.0.join("laptop");
        edit(&laptop, "{\"laptop\":1}\n");
        elsewhere(&dir, &laptop, &["commit", "-q", "-am", "On the laptop"]);
        elsewhere(&dir, &laptop, &["push", "-q", "origin", BRANCH]);
        edit(&root, "{\"desktop\":1}\n");
        git.commit(&root).unwrap();
        let head = git.text(&root, &["rev-parse", "HEAD"]).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Behind));
        git.fetch(&root, BRANCH, NETWORK).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Behind));
        let standing = git.standing(&root, BRANCH).unwrap();
        assert_eq!((standing.waiting, standing.behind), (1, 1));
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
        elsewhere(&dir, &bare, &["update-ref", "-d", &main]);
        git.fetch(&root, BRANCH, NETWORK).unwrap();
        assert_eq!(git.commit_id(&root, &tracking(BRANCH)), Ok(None));
        let standing = git.standing(&root, BRANCH).unwrap();
        assert_eq!((standing.waiting, standing.behind), (2, 0));
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        assert_eq!(elsewhere(&dir, &bare, &["rev-parse", &main]), head);
        elsewhere(&dir, &bare, &["update-ref", &main, &first]);
        git.fetch(&root, BRANCH, NETWORK).unwrap();
        let standing = git.standing(&root, BRANCH).unwrap();
        assert_eq!((standing.waiting, standing.behind), (1, 0));
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        assert_eq!(elsewhere(&dir, &bare, &["rev-parse", &main]), head);
    }
}
