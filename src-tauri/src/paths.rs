use crate::git::Git;
use crate::github::Anonymous;
use crate::instance::{self, Instance, Refused};
use crate::library::Library;
use crate::library_move;
use crate::settings;
use std::ffi::OsString;
use std::io;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const TRIAL: &str = "TIR_CONFIG_DIR";
const SCREENPLAYS: &str = "Screenplays";
const DOWNLOADS: &str = "Downloads";
const TRIAL_GIT_CONFIG: &str = "gitconfig";
const TRIAL_ANONYMOUS_GIT_CONFIG: &str = "gitconfig-anonymous";

pub(crate) struct Paths {
    trial: Option<PathBuf>,
    settings: Result<PathBuf, String>,
    home: Option<PathBuf>,
    documents: Option<PathBuf>,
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
            documents: app.path().document_dir().ok(),
            downloads,
        }
    }

    pub(crate) fn open(&self) -> Result<(Library, Instance), Refused> {
        let settings = self
            .settings
            .as_deref()
            .map_err(|error| Refused::Settings(io::Error::other(error.clone())))?;
        let claim = instance::claim_settings(settings)?;
        library_move::settle(claim.settings(), || self.resolved_library())
            .map_err(Refused::Move)?;
        self.record_the_default(claim.settings());
        let library = self.library();
        let instance = claim.library(library.handle().root().ok())?;
        Ok((library, instance))
    }

    fn record_the_default(&self, settings: &Path) {
        if self.trial.is_some() {
            return;
        }
        let (None, Some(root)) = self.configured() else {
            return;
        };
        let Some(root) = root.to_str() else {
            return;
        };
        if let Err(error) = settings::record_library(settings, root) {
            eprintln!("Tir could not record the library's folder in its settings: {error}");
        }
    }

    fn library(&self) -> Library {
        let (configured, root) = self.configured();
        Library::new(root, configured)
    }

    pub(crate) fn resolved_library(&self) -> Option<PathBuf> {
        self.configured().1
    }

    fn configured(&self) -> (Option<String>, Option<PathBuf>) {
        let configured = self
            .settings
            .as_deref()
            .ok()
            .and_then(settings::configured_library);
        let root = library_root(
            configured.as_deref(),
            self.home.as_deref(),
            self.trial.as_deref(),
            self.documents.as_deref(),
        );
        (configured, root)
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

pub(crate) fn refuse_debug_build_outside_a_trial() {
    if opens_the_writers_library(cfg!(debug_assertions), std::env::var_os(TRIAL)) {
        eprintln!(
            "Set {TRIAL} to a trial folder: without it, a debug build opens your real library. See Isolated native trial in docs/development.md."
        );
        std::process::exit(1);
    }
}

fn opens_the_writers_library(debug_build: bool, trial: Option<OsString>) -> bool {
    debug_build && trial_folder(trial).is_none()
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
    documents: Option<&Path>,
) -> Option<PathBuf> {
    let named = configured.and_then(|path| {
        let path = match path.strip_prefix('~') {
            Some("") => home?.to_path_buf(),
            Some(rest) => home?.join(rest.strip_prefix('/')?),
            None => PathBuf::from(path),
        };
        path.is_absolute().then_some(path)
    });
    if named.is_some() {
        return named;
    }
    if let Some(trial) = trial {
        return Some(trial.join(SCREENPLAYS));
    }
    if let Some(home) = home {
        let previous = home.join(SCREENPLAYS);
        if !matches!(previous.symlink_metadata(), Err(e) if e.kind() == io::ErrorKind::NotFound) {
            return Some(previous);
        }
    }
    match documents {
        Some(folder) if Some(folder) != home => Some(folder.join("Tir")),
        _ => Some(home?.join("Documents/Tir")),
    }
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
                documents: None,
                downloads: Some(dir.0.join(DOWNLOADS)),
            }
        }

        pub(crate) fn at_home(home: &Path) -> Self {
            Paths {
                trial: None,
                settings: Ok(home.join(".config/tir")),
                home: Some(home.to_path_buf()),
                documents: None,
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
    fn only_a_debug_build_without_a_trial_folder_is_kept_from_the_writers_library() {
        assert!(opens_the_writers_library(true, None));
        assert!(opens_the_writers_library(true, Some("".into())));
        assert!(!opens_the_writers_library(
            true,
            Some("/tmp/tir-trial".into())
        ));
        assert!(!opens_the_writers_library(false, None));
    }

    #[test]
    fn opens_a_new_library_under_documents_without_creating_screenplays() {
        let dir = TempDir::new();
        let mut paths = Paths::at_home(&dir.0);
        let documents = dir.0.join("My Documents");
        paths.documents = Some(documents.clone());
        let _opened = paths.open().unwrap();
        assert!(documents.join("Tir").is_dir());
        assert!(!dir.0.join("Screenplays").exists());
    }

    #[test]
    fn falls_back_to_documents_when_the_desktop_has_no_separate_documents_folder() {
        let dir = TempDir::new();
        let mut paths = Paths::at_home(&dir.0);
        for documents in [None, Some(dir.0.clone())] {
            paths.documents = documents;
            assert_eq!(
                paths.library().handle().root().unwrap(),
                dir.0.join("Documents/Tir")
            );
        }
    }

    #[test]
    fn keeps_the_previous_library_in_place_unless_settings_choose_another() {
        let dir = TempDir::new();
        let paths = Paths::at_home(&dir.0);
        let previous = dir.0.join("Screenplays");
        std::fs::create_dir(&previous).unwrap();
        let (library, _instance) = paths.open().unwrap();
        assert_eq!(library.handle().root().unwrap(), previous);
        assert!(!dir.0.join("Documents").exists());
        settings::open_library(paths.settings.as_ref().unwrap(), "~/Scripts/Tir").unwrap();
        assert_eq!(
            paths.library().handle().root().unwrap(),
            dir.0.join("Scripts/Tir")
        );
    }

    #[test]
    fn a_library_chosen_by_default_stays_chosen_when_screenplays_appears_later() {
        let dir = TempDir::new();
        let paths = Paths::at_home(&dir.0);
        let chosen = dir.0.join("Documents/Tir");
        {
            let (library, _instance) = paths.open().unwrap();
            assert_eq!(library.handle().root().unwrap(), chosen);
            assert_eq!(library.configured(), chosen.to_str());
        }
        std::fs::create_dir(dir.0.join("Screenplays")).unwrap();
        let (library, _instance) = paths.open().unwrap();
        assert_eq!(library.handle().root().unwrap(), chosen);
    }

    #[test]
    fn a_previous_library_is_recorded_with_its_places_and_other_settings() {
        let dir = TempDir::new();
        let paths = Paths::at_home(&dir.0);
        let settings = paths.settings.clone().unwrap();
        std::fs::create_dir_all(&settings).unwrap();
        settings::write(
            &settings,
            "{\"format\": \"tir-settings\", \"version\": 1, \"zoom\": 1.25, \"places\": [\
             {\"draft\": \"a\"}, {\"library\": \"/elsewhere\", \"draft\": \"b\"}]}\n",
        )
        .unwrap();
        let previous = dir.0.join("Screenplays");
        std::fs::create_dir(&previous).unwrap();
        let (library, _instance) = paths.open().unwrap();
        let previous = previous.to_str().unwrap();
        assert_eq!(library.configured(), Some(previous));
        let recorded: serde_json::Value =
            serde_json::from_str(&settings::read(&settings).unwrap().unwrap()).unwrap();
        assert_eq!(
            recorded,
            serde_json::json!({
                "format": "tir-settings",
                "version": 1,
                "zoom": 1.25,
                "library": previous,
                "places": [
                    {"library": previous, "draft": "a"},
                    {"library": "/elsewhere", "draft": "b"},
                ],
            })
        );
    }

    #[test]
    fn settings_tir_cannot_read_are_left_as_they_are_at_launch() {
        let dir = TempDir::new();
        let paths = Paths::at_home(&dir.0);
        let settings = paths.settings.clone().unwrap();
        std::fs::create_dir_all(&settings).unwrap();
        let unreadable = "{\"format\": \"tir-settings\", \"zoom\": ";
        settings::write(&settings, unreadable).unwrap();
        let (library, _instance) = paths.open().unwrap();
        assert_eq!(
            library.handle().root().unwrap(),
            dir.0.join("Documents/Tir")
        );
        assert_eq!(library.configured(), None);
        assert_eq!(
            settings::read(&settings).unwrap().as_deref(),
            Some(unreadable)
        );
    }

    #[test]
    fn finds_the_library() {
        let dir = TempDir::new();
        let home = dir.0.as_path();
        let trial = Path::new("/tmp/tir-trial");
        assert_eq!(
            library_root(None, Some(home), Some(trial), None),
            Some(PathBuf::from("/tmp/tir-trial/Screenplays"))
        );
        assert_eq!(
            library_root(Some("/srv/scripts"), Some(home), Some(trial), None),
            Some(PathBuf::from("/srv/scripts"))
        );
        assert_eq!(
            library_root(Some("~"), Some(home), None, None),
            Some(home.to_path_buf())
        );
        for unplaceable in ["Scripts", "", "~other/Scripts", "./Scripts"] {
            assert_eq!(
                library_root(Some(unplaceable), Some(home), None, None),
                Some(home.join("Documents/Tir")),
                "{unplaceable}"
            );
        }
        assert_eq!(
            library_root(Some("~/Scripts"), None, Some(trial), None),
            Some(PathBuf::from("/tmp/tir-trial/Screenplays"))
        );
        assert_eq!(library_root(None, None, None, None), None);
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
