use crate::git::Git;
use crate::github::Anonymous;
use crate::instance::{self, Instance, Refused};
use crate::library::Library;
use crate::settings;
use std::ffi::OsString;
use std::io;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const TRIAL: &str = "TIR_CONFIG_DIR";
const DEFAULT_LIBRARY: &str = "Screenplays";
const TRIAL_GIT_CONFIG: &str = "gitconfig";
const TRIAL_ANONYMOUS_GIT_CONFIG: &str = "gitconfig-anonymous";

pub(crate) struct Paths {
    trial: Option<PathBuf>,
    settings: Result<PathBuf, String>,
    home: Option<PathBuf>,
}

impl Paths {
    pub(crate) fn find(app: &AppHandle) -> Self {
        let trial = trial_folder(std::env::var_os(TRIAL));
        let settings = match &trial {
            Some(folder) => Ok(folder.clone()),
            None => app
                .path()
                .app_config_dir()
                .map_err(|error| error.to_string()),
        };
        Paths {
            trial,
            settings,
            home: app.path().home_dir().ok(),
        }
    }

    pub(crate) fn claim(&self, library: &Library) -> Result<Instance, Refused> {
        let settings = self
            .settings
            .as_deref()
            .map_err(|error| Refused::Settings(io::Error::other(error.clone())))?;
        instance::claim(settings, library.root().ok())
    }

    pub(crate) fn library(&self) -> Library {
        let configured = self.settings.as_deref().ok().and_then(settings::library_in);
        let root = library_root(
            configured.as_deref(),
            self.home.as_deref(),
            self.trial.as_deref(),
        );
        Library::new(root, configured)
    }

    pub(crate) fn git(&self) -> Git {
        match &self.trial {
            Some(folder) => Git::sandboxed(folder.join(TRIAL_GIT_CONFIG)),
            None => Git::system(),
        }
    }

    pub(crate) fn anonymous(&self) -> Anonymous {
        match &self.trial {
            Some(folder) => {
                Anonymous::Sandboxed(Git::sandboxed(folder.join(TRIAL_ANONYMOUS_GIT_CONFIG)))
            }
            None => Anonymous::Api,
        }
    }

    pub(crate) fn shown(&self, root: &Path) -> String {
        shown(root, self.home.as_deref())
    }
}

fn trial_folder(variable: Option<OsString>) -> Option<PathBuf> {
    variable
        .filter(|folder| !folder.is_empty())
        .map(PathBuf::from)
        .map(|folder| std::path::absolute(&folder).unwrap_or(folder))
}

fn library_root(
    configured: Option<&str>,
    home: Option<&Path>,
    trial: Option<&Path>,
) -> Option<PathBuf> {
    let named = configured.and_then(|path| {
        let path = match path.strip_prefix('~') {
            Some("") => home?.to_path_buf(),
            Some(rest) => home?.join(rest.strip_prefix('/')?),
            None => PathBuf::from(path),
        };
        path.is_absolute().then_some(path)
    });
    named.or_else(|| Some(trial.or(home)?.join(DEFAULT_LIBRARY)))
}

fn shown(root: &Path, home: Option<&Path>) -> String {
    match home.and_then(|home| root.strip_prefix(home).ok()) {
        Some(rest) if rest.as_os_str().is_empty() => "~".into(),
        Some(rest) => format!("~/{}", rest.display()),
        None => root.display().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::transfer::NETWORK;
    use crate::github::{Seen, parse};
    use crate::test_support::{TempDir, elsewhere};
    use std::fs;

    #[test]
    fn a_trial_reaches_github_only_through_its_own_git_settings() {
        let dir = TempDir::new();
        let trial = Paths {
            trial: Some(dir.0.clone()),
            settings: Ok(dir.0.clone()),
            home: None,
        };
        let private = dir.0.join("remotes/mara");
        let public = dir.0.join("public/mara");
        fs::create_dir_all(&private).unwrap();
        fs::create_dir_all(&public).unwrap();
        elsewhere(&dir, &private, &["init", "-q", "--bare", "private.git"]);
        elsewhere(&dir, &public, &["init", "-q", "--bare", "screenplays.git"]);
        fs::write(
            dir.0.join("gitconfig"),
            format!(
                "[url \"{}/\"]\n\tinsteadOf = git@github.com:\n",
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
        let address = |pasted| parse(pasted).unwrap();
        assert!(
            trial
                .git()
                .branch_tips(&dir.0, "git@github.com:mara/private.git", NETWORK)
                .is_ok()
        );
        let anonymous = trial.anonymous();
        assert_eq!(
            anonymous.sees(
                &dir.0,
                &address("git@github.com:mara/screenplays.git"),
                NETWORK
            ),
            Seen::Public
        );
        assert_eq!(
            anonymous.sees(&dir.0, &address("git@github.com:mara/private.git"), NETWORK),
            Seen::Nothing
        );
    }

    #[test]
    fn a_trial_folder_is_made_absolute_so_its_library_can_be_found_and_synced() {
        let relative = trial_folder(Some("trial".into())).unwrap();
        assert!(relative.is_absolute());
        assert!(relative.ends_with("trial"));
        assert_eq!(
            trial_folder(Some("/tmp/tir-trial".into())),
            Some(PathBuf::from("/tmp/tir-trial"))
        );
    }

    #[test]
    fn an_empty_or_missing_trial_folder_is_no_trial() {
        assert_eq!(trial_folder(Some("".into())), None);
        assert_eq!(trial_folder(None), None);
    }

    #[test]
    fn finds_the_library() {
        let home = Path::new("/home/you");
        let trial = Path::new("/tmp/tir-trial");
        assert_eq!(
            library_root(None, Some(home), None),
            Some(PathBuf::from("/home/you/Screenplays"))
        );
        assert_eq!(
            library_root(None, Some(home), Some(trial)),
            Some(PathBuf::from("/tmp/tir-trial/Screenplays"))
        );
        assert_eq!(
            library_root(Some("/srv/scripts"), Some(home), Some(trial)),
            Some(PathBuf::from("/srv/scripts"))
        );
        assert_eq!(
            library_root(Some("~/Scripts/Tir"), Some(home), None),
            Some(PathBuf::from("/home/you/Scripts/Tir"))
        );
        assert_eq!(
            library_root(Some("~"), Some(home), None),
            Some(PathBuf::from("/home/you"))
        );
        for unplaceable in ["Scripts", "", "~other/Scripts", "./Scripts"] {
            assert_eq!(
                library_root(Some(unplaceable), Some(home), None),
                Some(PathBuf::from("/home/you/Screenplays")),
                "{unplaceable}"
            );
        }
        assert_eq!(
            library_root(Some("~/Scripts"), None, Some(trial)),
            Some(PathBuf::from("/tmp/tir-trial/Screenplays"))
        );
        assert_eq!(library_root(None, None, None), None);
    }

    #[test]
    fn shows_the_library_from_the_home_folder() {
        let home = Path::new("/home/you");
        let shown_in = |root: &str, home| shown(Path::new(root), home);
        assert_eq!(
            shown_in("/home/you/Screenplays", Some(home)),
            "~/Screenplays"
        );
        assert_eq!(
            shown_in("/home/you/Scripts/Tir", Some(home)),
            "~/Scripts/Tir"
        );
        assert_eq!(shown_in("/home/you", Some(home)), "~");
        assert_eq!(
            shown_in("/home/young/Screenplays", Some(home)),
            "/home/young/Screenplays"
        );
        assert_eq!(
            shown_in("/tmp/tir-trial/Screenplays", Some(home)),
            "/tmp/tir-trial/Screenplays"
        );
        assert_eq!(
            shown_in("/home/you/Screenplays", None),
            "/home/you/Screenplays"
        );
    }
}
