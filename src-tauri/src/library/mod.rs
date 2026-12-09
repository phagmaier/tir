pub(crate) mod apply;
pub(crate) mod commands;
pub(crate) mod dictionary;
mod draft;
#[cfg(test)]
mod fixtures;
pub(crate) mod listing;
pub(crate) mod names;
mod project;

use crate::files;
use crate::git::tree::DraftDates;
use std::collections::HashMap;
use std::fs;
use std::hash::{DefaultHasher, Hasher};
use std::io;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};

const PROJECT: &str = "project.json";
const DRAFTS: &str = "drafts";
const DRAFT: &str = ".tir";
const COPY: &str = ".fountain";

pub(crate) struct Library {
    root: Result<PathBuf, String>,
    held: OnceLock<Folder>,
    configured: Option<String>,
    busy: Arc<Mutex<()>>,
    known: Mutex<HashMap<(String, String), u64>>,
    draft_dates: Mutex<DraftDates>,
}

impl Library {
    pub(crate) fn new(root: Option<PathBuf>, configured: Option<String>) -> Self {
        Library {
            root: root
                .ok_or_else(|| "Tir could not find the home folder, where the library is.".into()),
            held: OnceLock::new(),
            configured,
            busy: Arc::default(),
            known: Mutex::default(),
            draft_dates: Mutex::default(),
        }
    }

    pub(crate) fn root(&self) -> Result<&Path, &str> {
        self.root.as_deref().map_err(String::as_str)
    }

    pub(crate) fn hold(&self, folder: Folder) {
        let _ = self.held.set(folder);
    }

    pub(crate) fn busy(&self) -> Arc<Mutex<()>> {
        self.busy.clone()
    }

    pub(crate) fn configured(&self) -> Option<&str> {
        self.configured.as_deref()
    }

    pub(crate) fn finish_commands(&self) {
        drop(self.busy.lock());
    }

    fn known(&self) -> MutexGuard<'_, HashMap<(String, String), u64>> {
        self.known
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn holds(&self, folder: &str, draft: &str) -> Option<u64> {
        self.known()
            .get(&(folder.to_owned(), draft.to_owned()))
            .copied()
    }

    fn saw(&self, folder: &str, draft: &str, text: &str) {
        self.known().insert(
            (folder.to_owned(), draft.to_owned()),
            fingerprint(text.as_bytes()),
        );
    }

    fn moved(&self, folder: &str, draft: &str, to: &str) {
        let mut known = self.known();
        if let Some(text) = known.remove(&(folder.to_owned(), draft.to_owned())) {
            known.insert((folder.to_owned(), to.to_owned()), text);
        }
    }

    fn forget(&self, folder: &str, draft: &str) {
        self.known().remove(&(folder.to_owned(), draft.to_owned()));
    }

    fn moved_project(&self, folder: &str, to: Option<&str>) {
        let mut known = self.known();
        let drafts: Vec<_> = known
            .keys()
            .filter(|(project, _)| project == folder)
            .cloned()
            .collect();
        for key in drafts {
            if let Some(text) = known.remove(&key)
                && let Some(to) = to
            {
                known.insert((to.to_owned(), key.1), text);
            }
        }
    }
}

fn fingerprint(text: &[u8]) -> u64 {
    let mut hasher = DefaultHasher::new();
    hasher.write(text);
    hasher.finish()
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Folder {
    device: u64,
    inode: u64,
}

impl Folder {
    pub(crate) fn of(metadata: &fs::Metadata) -> Self {
        Folder {
            device: metadata.dev(),
            inode: metadata.ino(),
        }
    }
}

pub(crate) fn still_held(root: &Path, held: Folder) -> io::Result<()> {
    if fs::metadata(root).is_ok_and(|now| Folder::of(&now) == held) {
        return Ok(());
    }
    Err(io::Error::other(Changed(format!(
        "The library folder {} is not the one Tir opened: it was moved, replaced or deleted \
         while Tir was open. Tir will not read or write it until you close Tir and open it again.",
        root.display()
    ))))
}

pub(crate) fn root(
    configured: Option<&str>,
    home: Option<&Path>,
    sandbox: Option<&Path>,
) -> Option<PathBuf> {
    let named = configured.and_then(|path| {
        let path = match path.strip_prefix('~') {
            Some("") => home?.to_path_buf(),
            Some(rest) => home?.join(rest.strip_prefix('/')?),
            None => PathBuf::from(path),
        };
        path.is_absolute().then_some(path)
    });
    named.or_else(|| Some(sandbox.or(home)?.join("Screenplays")))
}

pub(crate) fn shown(root: &Path, home: Option<&Path>) -> String {
    match home.and_then(|home| root.strip_prefix(home).ok()) {
        Some(rest) if rest.as_os_str().is_empty() => "~".into(),
        Some(rest) => format!("~/{}", rest.display()),
        None => root.display().to_string(),
    }
}

#[derive(Debug)]
struct Changed(String);

impl std::fmt::Display for Changed {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Changed {}

fn changed(error: &io::Error) -> bool {
    error.get_ref().is_some_and(|inner| inner.is::<Changed>())
}

fn refused(message: String) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message)
}

fn taken(path: &Path, error: io::Error) -> io::Error {
    if error.kind() != io::ErrorKind::AlreadyExists {
        return error;
    }
    already_in_library(path)
}

fn already_in_library(path: &Path) -> io::Error {
    io::Error::new(
        io::ErrorKind::AlreadyExists,
        format!("“{}” is already in the library.", files::shown_name(path)),
    )
}

enum Checked<E> {
    Unchanged(PathBuf),
    PutBack(E),
    NotPutBack { aside: PathBuf, error: io::Error },
}

fn set_aside_and_check<E>(
    path: &Path,
    set_aside: impl FnOnce(&Path) -> io::Result<PathBuf>,
    changed: impl FnOnce(&Path) -> io::Result<Option<E>>,
) -> io::Result<Checked<E>> {
    files::race(path);
    let aside = set_aside(path)?;
    let Some(why) = changed(&aside)? else {
        return Ok(Checked::Unchanged(aside));
    };
    Ok(match files::move_new(&aside, path) {
        Ok(()) => Checked::PutBack(why),
        Err(error) => Checked::NotPutBack { aside, error },
    })
}

pub(crate) fn make_library(root: &Path) -> io::Result<()> {
    let mut missing = Vec::new();
    let mut dir = root;
    while fs::symlink_metadata(dir).is_err() {
        missing.push(dir);
        match dir.parent() {
            Some(parent) => dir = parent,
            None => break,
        }
    }
    fs::create_dir_all(root)?;
    for dir in missing.into_iter().rev() {
        if let Some(parent) = dir.parent() {
            files::sync_dir(parent)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::fixtures::*;
    use std::os::unix::fs::symlink;

    #[test]
    fn finds_the_library() {
        let home = Path::new("/home/you");
        let sandbox = Path::new("/tmp/tir-trial");
        assert_eq!(
            root(None, Some(home), None),
            Some(PathBuf::from("/home/you/Screenplays"))
        );
        assert_eq!(
            root(None, Some(home), Some(sandbox)),
            Some(PathBuf::from("/tmp/tir-trial/Screenplays"))
        );
        assert_eq!(
            root(Some("/srv/scripts"), Some(home), Some(sandbox)),
            Some(PathBuf::from("/srv/scripts"))
        );
        assert_eq!(
            root(Some("~/Scripts/Tir"), Some(home), None),
            Some(PathBuf::from("/home/you/Scripts/Tir"))
        );
        assert_eq!(
            root(Some("~"), Some(home), None),
            Some(PathBuf::from("/home/you"))
        );
        for unplaceable in ["Scripts", "", "~other/Scripts", "./Scripts"] {
            assert_eq!(
                root(Some(unplaceable), Some(home), None),
                Some(PathBuf::from("/home/you/Screenplays")),
                "{unplaceable}"
            );
        }
        assert_eq!(
            root(Some("~/Scripts"), None, Some(sandbox)),
            Some(PathBuf::from("/tmp/tir-trial/Screenplays"))
        );
        assert_eq!(root(None, None, None), None);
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

    #[test]
    fn refuses_a_library_folder_put_in_place_of_the_one_tir_holds() {
        let trial = Trial::new();
        let held = Folder::of(&fs::metadata(&trial.root).unwrap());
        still_held(&trial.root, held).unwrap();
        let aside = trial.dir.0.join("Screenplays.old");
        fs::rename(&trial.root, &aside).unwrap();
        fs::create_dir(&trial.root).unwrap();
        let error = still_held(&trial.root, held).unwrap_err();
        assert!(changed(&error), "{error}");
        fs::remove_dir(&trial.root).unwrap();
        assert!(changed(&still_held(&trial.root, held).unwrap_err()));
    }

    #[test]
    fn the_library_reached_through_a_link_is_the_folder_tir_holds() {
        let trial = Trial::new();
        let held = Folder::of(&fs::metadata(&trial.root).unwrap());
        let aside = trial.dir.0.join("Screenplays.old");
        fs::rename(&trial.root, &aside).unwrap();
        symlink(&aside, &trial.root).unwrap();
        still_held(&trial.root, held).unwrap();
    }

    #[test]
    fn remembers_what_each_draft_held_as_drafts_and_projects_move() {
        let library = Library::new(None, None);
        library.saw("Salt Line", "First Draft.tir", FIRST);
        library.saw("Salt Line", "Rewrite.tir", REWRITE);
        library.saw("Low Tide", "First Draft.tir", REWRITE);
        let first = Some(fingerprint(FIRST.as_bytes()));
        let rewrite = Some(fingerprint(REWRITE.as_bytes()));
        assert_eq!(library.holds("Salt Line", "First Draft.tir"), first);
        assert_eq!(library.holds("Salt Line", "Gone.tir"), None);
        library.moved("Salt Line", "Rewrite.tir", "Second.tir");
        assert_eq!(library.holds("Salt Line", "Rewrite.tir"), None);
        assert_eq!(library.holds("Salt Line", "Second.tir"), rewrite);
        library.moved_project("Salt Line", Some("Salt"));
        assert_eq!(library.holds("Salt Line", "First Draft.tir"), None);
        assert_eq!(library.holds("Salt", "First Draft.tir"), first);
        assert_eq!(library.holds("Salt", "Second.tir"), rewrite);
        assert_eq!(library.holds("Low Tide", "First Draft.tir"), rewrite);
        library.forget("Salt", "Second.tir");
        assert_eq!(library.holds("Salt", "Second.tir"), None);
        library.moved_project("Salt", None);
        assert_eq!(library.holds("Salt", "First Draft.tir"), None);
        assert_eq!(library.holds("Low Tide", "First Draft.tir"), rewrite);
    }
}
