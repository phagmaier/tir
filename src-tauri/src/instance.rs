//! One Tir at a time for each settings directory and for each library: a
//! second Tir would show the same drafts, and whichever held the older
//! script would save it over the other's newer work. A trial run with its
//! own `TIR_CONFIG_DIR` has its own settings and, unless they name another,
//! its own library, and runs beside; one whose settings name a library
//! another Tir has open does not start.

use crate::library;
use std::fs::{self, File, TryLockError};
use std::io;
use std::os::unix::fs::MetadataExt;
use std::path::Path;
use std::sync::Mutex;

/// Held while Tir runs: locks (`flock`) on Tir's settings directory and on
/// its library's folder, which the system lets go when the process ends,
/// however it ends, or when Tir lets them go at closing, once its window
/// has gone and its last backup is over.
pub struct Instance {
    locks: Mutex<Vec<Lock>>,
    /// The library's folder as locked, if there is a library.
    library: Option<library::Folder>,
}

/// A folder Tir has locked, let go explicitly when dropped: a Git child
/// another thread has just forked holds a copy of the descriptor until it
/// execs, and closing ours alone would leave the lock with that copy.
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
    /// The library's folder Tir locked: commands and backup refuse another
    /// put at its path while Tir runs (`library::still_held`).
    pub fn library(&self) -> Option<library::Folder> {
        self.library
    }

    /// Lets another Tir start, once this one is done with the library.
    pub fn release(&self) {
        self.locks
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clear();
    }
}

/// Why this Tir may not run.
#[derive(Debug)]
pub enum Refused {
    /// Another Tir has the settings directory.
    SettingsOpen,
    /// Another Tir, with other settings, has the library.
    LibraryOpen,
    /// The settings directory could not be made or locked.
    Settings(io::Error),
    /// The library's folder could not be made or locked.
    Library(io::Error),
}

/// Locks the settings directory `settings`, then the library's folder
/// `library`, if there is one, making each if need be: the library is
/// made at launch, before its first project, so that it can be locked
/// (`library::make_library`). The lock is on the folder itself, so a path
/// through a link reaches the same lock, and nothing is written in it.
pub fn claim(settings: &Path, library: Option<&Path>) -> Result<Instance, Refused> {
    let settings = fs::create_dir_all(settings)
        .and_then(|()| File::open(settings))
        .map_err(Refused::Settings)?;
    if !lock(&settings).map_err(Refused::Settings)? {
        return Err(Refused::SettingsOpen);
    }
    let mut locks = vec![Lock(settings)];
    let mut held = None;
    if let Some(root) = library {
        let folder = library::make_library(root)
            .and_then(|()| File::open(root))
            .map_err(Refused::Library)?;
        held = Some(library::Folder::of(
            &folder.metadata().map_err(Refused::Library)?,
        ));
        // A library set to the settings directory is locked already: a
        // second lock on it would be refused as another Tir's.
        if !same(&folder, &locks[0].0).map_err(Refused::Library)? {
            if !lock(&folder).map_err(Refused::Library)? {
                return Err(Refused::LibraryOpen);
            }
            locks.push(Lock(folder));
        }
    }
    Ok(Instance {
        locks: Mutex::new(locks),
        library: held,
    })
}

/// Locks the folder `dir`; `false` when another Tir holds it.
fn lock(dir: &File) -> io::Result<bool> {
    match dir.try_lock() {
        Ok(()) => Ok(true),
        Err(TryLockError::WouldBlock) => Ok(false),
        Err(TryLockError::Error(error)) => Err(error),
    }
}

/// Whether `a` and `b` are one folder.
fn same(a: &File, b: &File) -> io::Result<bool> {
    let (a, b) = (a.metadata()?, b.metadata()?);
    Ok(a.dev() == b.dev() && a.ino() == b.ino())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TempDir;
    use std::os::unix::fs::symlink;

    // Two opens of one folder in one process exclude each other, as two
    // processes do (findings, "Desktop stack").

    #[test]
    fn one_tir_at_a_time_for_each_settings_directory() {
        let dir = TempDir::new();
        let settings = dir.0.join("dev.tir.desktop");
        let library = dir.0.join("Screenplays");
        let first = claim(&settings, Some(&library)).expect("the first Tir runs");
        assert!(matches!(
            claim(&settings, Some(&library)),
            Err(Refused::SettingsOpen)
        ));
        // A Git child forked by another thread holds a copy of the
        // descriptor until it execs; dropping must let go all the same.
        let inherited = first.locks.lock().unwrap()[0].0.try_clone().unwrap();
        drop(first);
        assert!(claim(&settings, Some(&library)).is_ok());
        drop(inherited);
        // Let go at closing, while the process runs on.
        let second = claim(&settings, Some(&library)).unwrap();
        second.release();
        assert!(claim(&settings, Some(&library)).is_ok());
    }

    #[test]
    fn one_tir_at_a_time_for_each_library_whatever_its_settings() {
        let dir = TempDir::new();
        let library = dir.0.join("Screenplays");
        let first = claim(&dir.0.join("one"), Some(&library)).expect("the first Tir runs");
        assert!(matches!(
            claim(&dir.0.join("two"), Some(&library)),
            Err(Refused::LibraryOpen)
        ));
        // The same folder, named through a link.
        let link = dir.0.join("Linked");
        symlink(&library, &link).unwrap();
        assert!(matches!(
            claim(&dir.0.join("three"), Some(&link)),
            Err(Refused::LibraryOpen)
        ));
        // Refused, the second let its settings go.
        drop(claim(&dir.0.join("two"), Some(&dir.0.join("Other"))).expect("its own library"));
        // A trial run with its own library runs beside.
        let beside = claim(&dir.0.join("trial"), Some(&dir.0.join("trial/Screenplays")))
            .expect("a library of its own");
        drop(first);
        let second = claim(&dir.0.join("two"), Some(&library)).expect("the library let go");
        // A fork can keep a copy of the open file description until exec.
        let inherited = second.locks.lock().unwrap()[1].0.try_clone().unwrap();
        second.release();
        assert!(claim(&dir.0.join("three"), Some(&link)).is_ok());
        drop(inherited);
        drop(beside);
    }

    #[test]
    fn makes_the_library_to_lock_it() {
        let dir = TempDir::new();
        let library = dir.0.join("Writing/Tir");
        let _running = claim(&dir.0.join("settings"), Some(&library)).unwrap();
        assert!(library.is_dir());
        assert_eq!(fs::read_dir(&library).unwrap().count(), 0);
        // With no home folder there is no library to lock.
        assert!(claim(&dir.0.join("homeless"), None).is_ok());
    }

    #[test]
    fn a_library_set_to_the_settings_directory_is_locked_once() {
        let dir = TempDir::new();
        let settings = dir.0.join("settings");
        let _running = claim(&settings, Some(&settings)).expect("not taken for another Tir");
        assert!(matches!(
            claim(&dir.0.join("other"), Some(&settings)),
            Err(Refused::LibraryOpen)
        ));
    }

    #[test]
    fn refuses_a_library_that_is_no_folder() {
        let dir = TempDir::new();
        let file = dir.0.join("Screenplays");
        fs::write(&file, "").unwrap();
        assert!(matches!(
            claim(&dir.0.join("settings"), Some(&file)),
            Err(Refused::Library(_))
        ));
        // Its settings directory is let go.
        assert!(claim(&dir.0.join("settings"), None).is_ok());
    }
}
