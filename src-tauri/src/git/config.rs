use super::runner::{LOCAL, QUICK, none_on_exit_one, output};
use super::{Error, Git, REMOTE, io_failure, paths};
use std::ffi::OsStr;
use std::os::unix::ffi::OsStrExt;
use std::path::Path;
use std::process::Command;
use std::{fs, io};

impl Git {
    pub(super) fn check_local_config(&self, root: &Path) -> Result<(), Error> {
        let file = root.join(".git/config");
        match fs::symlink_metadata(&file) {
            Ok(metadata) if metadata.is_file() => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
            Err(error) => return Err(io_failure(error)),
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

    pub(super) fn apply_settings(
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

    pub(super) fn command_with_settings(
        &self,
        root: &Path,
        defaults: &[(&str, &str)],
        use_key: impl Fn(&[u8], &str) -> bool,
    ) -> Result<Command, Error> {
        let mut command = self.command_in(root)?;
        self.apply_settings(self.command(root), &mut command, defaults, use_key)?;
        Ok(command)
    }

    fn destination(&self, root: &Path, args: &[&str]) -> Result<String, Error> {
        let mut command = if self.sandbox.is_some() {
            self.command_with_settings(root, &[], |scope, key| {
                scope == b"global" && sandbox_rewrite(key)
            })?
        } else {
            self.command_in(root)?
        };
        command.args(args);
        output(command, LOCAL).map(|bytes| {
            let text = String::from_utf8_lossy(&bytes);
            text.strip_suffix('\n').unwrap_or(&text).to_owned()
        })
    }

    fn config(&self, root: &Path, key: &str) -> Result<Option<String>, Error> {
        none_on_exit_one(self.text(root, &["config", "--get", key]))
    }

    pub fn remote(&self, root: &Path) -> Result<Option<String>, Error> {
        self.config(root, &format!("remote.{REMOTE}.url"))
    }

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
}

fn fetches_each_branch_to_its_tracking_ref(value: Option<&[u8]>) -> bool {
    value
        .and_then(|value| std::str::from_utf8(value).ok())
        .and_then(|value| value.strip_prefix('+').unwrap_or(value).split_once(':'))
        .is_some_and(|(from, to)| {
            matches!(
                (from.strip_prefix("refs/heads/"), to.strip_prefix("refs/remotes/origin/")),
                (Some(branch), Some(tracking)) if !branch.is_empty() && branch == tracking
            )
        })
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
        return fetches_each_branch_to_its_tracking_ref(value);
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
            | "tir.private"
    ) || key
        .strip_prefix("branch.")
        .and_then(|key| key.rsplit_once('.'))
        .is_some_and(|(_, setting)| matches!(setting, "remote" | "merge"))
}

pub(super) fn credential_setting(key: &str) -> bool {
    key.strip_prefix("credential.").is_some_and(|key| {
        matches!(
            key.rsplit('.').next(),
            Some("helper" | "username" | "usehttppath")
        )
    })
}

pub(super) fn sandbox_rewrite(key: &str) -> bool {
    key.starts_with("url.") && key.ends_with(".insteadof")
}

fn wrong_destination() -> Error {
    Error::Refused(
        "Git configuration redirects this repository or gives it multiple addresses. \
         Use one GitHub address for both fetching and pushing."
            .into(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::BRANCH;
    use crate::git::fixtures::{connected, edit, library};
    use crate::git::transfer::{NETWORK, Pushed};
    use crate::test_support::{TempDir, elsewhere, github, sandboxed};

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
    fn connecting_another_address_forgets_what_was_heard_from_the_old_one() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let bare = github(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        git.commit(&root).unwrap();
        git.connect(&root, bare.to_str().unwrap()).unwrap();
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        assert!(git.heard(&root, BRANCH).unwrap().is_some());
        let other = dir.0.join("other.git");
        elsewhere(&dir, &dir.0, &["init", "-q", "--bare", "other.git"]);
        git.connect(&root, other.to_str().unwrap()).unwrap();
        assert_eq!(git.heard(&root, BRANCH), Ok(None));
        assert_eq!(git.standing(&root, BRANCH).unwrap().waiting, 1);
    }
}
