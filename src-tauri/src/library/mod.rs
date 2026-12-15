pub(crate) mod apply;
pub(crate) mod commands;
pub(crate) mod dictionary;
mod draft;
#[cfg(test)]
mod fixtures;
pub(crate) mod listing;
pub(crate) mod names;
mod project;
pub(crate) mod versions;

use crate::error::Error;
use crate::files::{self, Identity};
use crate::git::dates::DraftDates;
use std::collections::HashMap;
use std::fs;
use std::hash::{DefaultHasher, Hasher};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

const PROJECT: &str = "project.json";
const DRAFTS: &str = "drafts";
const DRAFT: &str = ".tir";
const COPY: &str = ".fountain";

pub(crate) const PROJECT_FORMAT_NAME: &str = "tir-project";

pub(crate) struct Library {
    handle: Handle,
    configured: Option<String>,
    known: Mutex<HashMap<(String, String), u64>>,
    draft_dates: Mutex<DraftDates>,
    versions: Mutex<versions::Recorded>,
}

impl Library {
    pub(crate) fn new(root: Option<PathBuf>, configured: Option<String>) -> Self {
        Library {
            handle: Handle::new(root, None),
            configured,
            known: Mutex::default(),
            draft_dates: Mutex::default(),
            versions: Mutex::default(),
        }
    }

    pub(crate) fn hold(&mut self, folder: Identity) {
        self.handle.held = Some(folder);
    }

    pub(crate) fn handle(&self) -> &Handle {
        &self.handle
    }

    pub(crate) fn configured(&self) -> Option<&str> {
        self.configured.as_deref()
    }

    pub(crate) fn finish_commands(&self) {
        drop(self.handle.one_at_a_time());
    }

    fn known(&self) -> MutexGuard<'_, HashMap<(String, String), u64>> {
        crate::lock(&self.known)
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

#[derive(Clone)]
pub(crate) struct Handle {
    root: Result<PathBuf, String>,
    held: Option<Identity>,
    busy: Arc<Mutex<()>>,
}

impl Handle {
    pub(crate) fn new(root: Option<PathBuf>, held: Option<Identity>) -> Self {
        Handle {
            root: root
                .ok_or_else(|| "Tir could not find the home folder, where the library is.".into()),
            held,
            busy: Arc::default(),
        }
    }

    pub(crate) fn root(&self) -> Result<&Path, Error> {
        self.root
            .as_deref()
            .map_err(|problem| Error::Other(problem.clone()))
    }

    pub(crate) fn checked_root(&self) -> Result<&Path, Error> {
        let root = self.root()?;
        if let Some(held) = self.held {
            still_held(root, held)?;
        }
        Ok(root)
    }

    pub(crate) fn one_at_a_time(&self) -> MutexGuard<'_, ()> {
        crate::lock(&self.busy)
    }
}

fn still_held(root: &Path, held: Identity) -> Result<(), Error> {
    if fs::metadata(root).is_ok_and(|now| Identity::of(&now) == held) {
        return Ok(());
    }
    Err(Error::Changed(format!(
        "The library folder {} is not the one Tir opened: it was moved, replaced or deleted \
         while Tir was open. Tir will not read or write it until you close Tir and open it again.",
        root.display()
    )))
}

fn taken(path: &Path, error: io::Error) -> Error {
    if error.kind() != io::ErrorKind::AlreadyExists {
        return error.into();
    }
    already_in_library(path)
}

fn already_in_library(path: &Path) -> Error {
    Error::Taken(format!(
        "“{}” is already in the library.",
        files::shown_name(path)
    ))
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
    fn refuses_a_library_folder_put_in_place_of_the_one_tir_holds() {
        let trial = Trial::new();
        let held = Identity::of(&fs::metadata(&trial.root).unwrap());
        still_held(&trial.root, held).unwrap();
        let aside = trial.dir.0.join("Screenplays.old");
        fs::rename(&trial.root, &aside).unwrap();
        fs::create_dir(&trial.root).unwrap();
        let error = still_held(&trial.root, held).unwrap_err();
        assert!(matches!(error, Error::Changed(_)), "{error}");
        fs::remove_dir(&trial.root).unwrap();
        assert!(matches!(
            still_held(&trial.root, held),
            Err(Error::Changed(_))
        ));
    }

    #[test]
    fn the_library_reached_through_a_link_is_the_folder_tir_holds() {
        let trial = Trial::new();
        let held = Identity::of(&fs::metadata(&trial.root).unwrap());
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
