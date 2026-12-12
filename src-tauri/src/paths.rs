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
const DOWNLOADS: &str = "Downloads";
const TRIAL_GIT_CONFIG: &str = "gitconfig";
const TRIAL_ANONYMOUS_GIT_CONFIG: &str = "gitconfig-anonymous";

pub(crate) struct Paths {
    trial: Option<PathBuf>,
    settings: Result<PathBuf, String>,
    home: Option<PathBuf>,
    downloads: Option<PathBuf>,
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
        let home = app.path().home_dir().ok();
        let downloads = downloads_folder(
            app.path().download_dir().ok(),
            home.as_deref(),
            trial.as_deref(),
        );
        Paths {
            trial,
            settings,
            home,
            downloads,
        }
    }

    pub(crate) fn claim(&self, library: &Library) -> Result<Instance, Refused> {
        let settings = self
            .settings
            .as_deref()
            .map_err(|error| Refused::Settings(io::Error::other(error.clone())))?;
        instance::claim(settings, library.handle().root().ok())
    }

    pub(crate) fn library(&self) -> Library {
        let configured = self
            .settings
            .as_deref()
            .ok()
            .and_then(settings::configured_library);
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

    pub(crate) fn downloads(&self) -> Option<&Path> {
        self.downloads.as_deref()
    }

    pub(crate) fn shown(&self, path: &Path) -> String {
        shown(path, self.home.as_deref())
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

fn downloads_folder(
    configured: Option<PathBuf>,
    home: Option<&Path>,
    trial: Option<&Path>,
) -> Option<PathBuf> {
    match trial {
        Some(folder) => Some(folder.join(DOWNLOADS)),
        None => configured.or_else(|| Some(home?.join(DOWNLOADS))),
    }
}

fn shown(path: &Path, home: Option<&Path>) -> String {
    match home.and_then(|home| path.strip_prefix(home).ok()) {
        Some(rest) if rest.as_os_str().is_empty() => "~".into(),
        Some(rest) => format!("~/{}", rest.display()),
        None => path.display().to_string(),
    }
}

#[cfg(test)]
mod fixtures {
    use super::{DOWNLOADS, Paths};
    use crate::test_support::TempDir;
    use std::path::Path;

    impl Paths {
        pub(crate) fn trial(dir: &TempDir) -> Self {
            Paths {
                trial: Some(dir.0.clone()),
                settings: Ok(dir.0.clone()),
                home: None,
                downloads: Some(dir.0.join(DOWNLOADS)),
            }
        }

        pub(crate) fn at_home(home: &Path) -> Self {
            Paths {
                trial: None,
                settings: Ok(home.join(".config/tir")),
                home: Some(home.to_path_buf()),
                downloads: Some(home.join(DOWNLOADS)),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::transfer::NETWORK;
    use crate::github::{Seen, parse};
    use crate::test_support::{TempDir, github_with};

    #[test]
    fn a_trial_reaches_github_only_through_its_own_git_settings() {
        let dir = TempDir::new();
        github_with(&dir, &[("private", false), ("screenplays", true)]);
        let trial = Paths::trial(&dir);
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
    fn finds_the_downloads_folder_keeping_a_trials_exports_inside_the_trial() {
        let home = Path::new("/home/you");
        let trial = Path::new("/tmp/tir-trial");
        let configured = || Some(PathBuf::from("/srv/incoming"));
        assert_eq!(
            downloads_folder(configured(), Some(home), None),
            configured()
        );
        assert_eq!(
            downloads_folder(None, Some(home), None),
            Some(PathBuf::from("/home/you/Downloads"))
        );
        assert_eq!(
            downloads_folder(configured(), Some(home), Some(trial)),
            Some(PathBuf::from("/tmp/tir-trial/Downloads"))
        );
        assert_eq!(downloads_folder(None, None, None), None);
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
