use crate::library;
use std::fs::{self, File, TryLockError};
use std::io;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub struct Instance {
    settings: PathBuf,
    locks: Mutex<Vec<Lock>>,
    library: Option<library::Folder>,
}

pub(crate) struct Lock(File);

impl Drop for Lock {
    fn drop(&mut self) {
        let _ = self.0.unlock();
    }
}

impl Lock {
    pub(crate) fn folder(path: &Path) -> io::Result<Self> {
        let folder = File::open(path)?;
        if !folder.metadata()?.is_dir() {
            return Err(io::Error::other("Choose a folder."));
        }
        if !lock(&folder)? {
            return Err(io::Error::other("Another Tir has this folder open."));
        }
        Ok(Self(folder))
    }

    pub(crate) fn identity(&self) -> io::Result<library::Folder> {
        self.0
            .metadata()
            .map(|metadata| library::Folder::of(&metadata))
    }

    pub(crate) fn share(&self) -> io::Result<File> {
        self.0.try_clone()
    }
}

impl Instance {
    pub fn settings(&self) -> &Path {
        &self.settings
    }

    pub fn library(&self) -> Option<library::Folder> {
        self.library
    }

    pub fn release(&self) {
        self.locks
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clear();
    }
}

#[derive(Debug)]
pub enum Refused {
    SettingsOpen,
    LibraryOpen(PathBuf),
    Settings(io::Error),
    Library(PathBuf, io::Error),
}

pub fn claim(settings: &Path, library: Option<&Path>) -> Result<Instance, Refused> {
    let settings_folder = fs::create_dir_all(settings)
        .and_then(|()| File::open(settings))
        .map_err(Refused::Settings)?;
    if !lock(&settings_folder).map_err(Refused::Settings)? {
        return Err(Refused::SettingsOpen);
    }
    let mut locks = vec![Lock(settings_folder)];
    let mut held = None;
    if let Some(root) = library {
        let refused = |error| Refused::Library(root.to_path_buf(), error);
        let folder = library::make_library(root)
            .and_then(|()| File::open(root))
            .map_err(refused)?;
        held = Some(library::Folder::of(&folder.metadata().map_err(refused)?));
        if !same_folder(&folder, &locks[0].0).map_err(refused)? {
            if !lock(&folder).map_err(refused)? {
                return Err(Refused::LibraryOpen(root.to_path_buf()));
            }
            locks.push(Lock(folder));
        }
    }
    Ok(Instance {
        settings: settings.to_path_buf(),
        locks: Mutex::new(locks),
        library: held,
    })
}

fn lock(dir: &File) -> io::Result<bool> {
    match dir.try_lock() {
        Ok(()) => Ok(true),
        Err(TryLockError::WouldBlock) => Ok(false),
        Err(TryLockError::Error(error)) => Err(error),
    }
}

fn same_folder(a: &File, b: &File) -> io::Result<bool> {
    let (a, b) = (a.metadata()?, b.metadata()?);
    Ok(a.dev() == b.dev() && a.ino() == b.ino())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TempDir;
    use std::os::unix::fs::symlink;

    fn copy_a_forked_child_holds(instance: &Instance, lock: usize) -> File {
        instance.locks.lock().unwrap()[lock].0.try_clone().unwrap()
    }

    #[test]
    fn one_tir_at_a_time_for_each_settings_directory() {
        let dir = TempDir::new();
        let settings = dir.0.join("dev.tir.desktop");
        let library = dir.0.join("Screenplays");
        let _first = claim(&settings, Some(&library)).expect("the first Tir runs");
        assert!(matches!(
            claim(&settings, Some(&library)),
            Err(Refused::SettingsOpen)
        ));
    }

    #[test]
    fn dropping_lets_go_though_a_forked_child_holds_a_copy_of_the_lock() {
        let dir = TempDir::new();
        let settings = dir.0.join("dev.tir.desktop");
        let library = dir.0.join("Screenplays");
        let first = claim(&settings, Some(&library)).unwrap();
        let inherited = copy_a_forked_child_holds(&first, 0);
        drop(first);
        assert!(claim(&settings, Some(&library)).is_ok());
        drop(inherited);
    }

    #[test]
    fn releasing_at_closing_lets_go_while_the_process_runs_on() {
        let dir = TempDir::new();
        let settings = dir.0.join("dev.tir.desktop");
        let library = dir.0.join("Screenplays");
        let first = claim(&settings, Some(&library)).unwrap();
        let inherited = copy_a_forked_child_holds(&first, 1);
        first.release();
        assert!(claim(&settings, Some(&library)).is_ok());
        assert!(claim(&dir.0.join("other"), Some(&library)).is_ok());
        drop(inherited);
    }

    #[test]
    fn one_tir_at_a_time_for_each_library_whatever_its_settings() {
        let dir = TempDir::new();
        let library = dir.0.join("Screenplays");
        let _first = claim(&dir.0.join("one"), Some(&library)).expect("the first Tir runs");
        assert!(matches!(
            claim(&dir.0.join("two"), Some(&library)),
            Err(Refused::LibraryOpen(refused)) if refused == library
        ));
    }

    #[test]
    fn a_library_reached_through_a_link_is_the_same_lock() {
        let dir = TempDir::new();
        let library = dir.0.join("Screenplays");
        let _first = claim(&dir.0.join("one"), Some(&library)).unwrap();
        let link = dir.0.join("Linked");
        symlink(&library, &link).unwrap();
        assert!(matches!(
            claim(&dir.0.join("two"), Some(&link)),
            Err(Refused::LibraryOpen(_))
        ));
    }

    #[test]
    fn a_tir_refused_the_library_lets_its_settings_go() {
        let dir = TempDir::new();
        let library = dir.0.join("Screenplays");
        let _first = claim(&dir.0.join("one"), Some(&library)).unwrap();
        assert!(claim(&dir.0.join("two"), Some(&library)).is_err());
        assert!(claim(&dir.0.join("two"), Some(&dir.0.join("Other"))).is_ok());
    }

    #[test]
    fn a_trial_with_its_own_library_runs_beside() {
        let dir = TempDir::new();
        let _first = claim(&dir.0.join("one"), Some(&dir.0.join("Screenplays"))).unwrap();
        assert!(claim(&dir.0.join("trial"), Some(&dir.0.join("trial/Screenplays"))).is_ok());
    }

    #[test]
    fn makes_the_library_to_lock_it_and_writes_nothing_in_it() {
        let dir = TempDir::new();
        let library = dir.0.join("Writing/Tir");
        let _running = claim(&dir.0.join("settings"), Some(&library)).unwrap();
        assert!(library.is_dir());
        assert_eq!(fs::read_dir(&library).unwrap().count(), 0);
    }

    #[test]
    fn claims_the_settings_alone_without_a_library() {
        let dir = TempDir::new();
        let running = claim(&dir.0.join("settings"), None).unwrap();
        assert_eq!(running.library(), None);
    }

    #[test]
    fn a_library_set_to_the_settings_directory_is_locked_once() {
        let dir = TempDir::new();
        let settings = dir.0.join("settings");
        let _running = claim(&settings, Some(&settings)).expect("not taken for another Tir");
        assert!(matches!(
            claim(&dir.0.join("other"), Some(&settings)),
            Err(Refused::LibraryOpen(_))
        ));
    }

    #[test]
    fn refuses_a_library_that_is_no_folder_and_lets_its_settings_go() {
        let dir = TempDir::new();
        let file = dir.0.join("Screenplays");
        fs::write(&file, "").unwrap();
        assert!(matches!(
            claim(&dir.0.join("settings"), Some(&file)),
            Err(Refused::Library(refused, _)) if refused == file
        ));
        assert!(claim(&dir.0.join("settings"), None).is_ok());
    }
}
