use crate::{files, git, instance, library, settings};
use std::ffi::OsStr;
use std::fs::{self, DirBuilder, OpenOptions};
use std::io::{self, Write};
use std::os::unix::fs::{DirBuilderExt, MetadataExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

const STAGING: &str = ".tir-open-backup-";
const CHECKOUT: &str = "library";
const RECORD: &str = "library.inode";

pub(super) struct Destination {
    pub path: PathBuf,
    reuse: bool,
    folder: library::Folder,
    beside_library: Option<PathBuf>,
    _lock: Option<instance::Lock>,
}

impl Destination {
    pub fn choose(
        current: &Path,
        settings: &Path,
        pick: impl FnOnce() -> Result<Option<PathBuf>, String>,
    ) -> Result<Option<Self>, String> {
        let current = current.canonicalize().map_err(folder_error)?;
        let settings = settings.canonicalize().map_err(folder_error)?;
        let beside_library = current.parent().map(Path::to_path_buf);
        let reuse =
            !settings.starts_with(&current) && unused(&current, true).map_err(folder_error)?;
        let (path, lock, folder) = if reuse {
            let folder = library::Folder::of(&fs::metadata(&current).map_err(folder_error)?);
            (current, None, folder)
        } else {
            let Some(path) = pick()? else { return Ok(None) };
            if !fs::symlink_metadata(&path).is_ok_and(|metadata| metadata.is_dir()) {
                return Err("Choose a folder, not a link or a file.".into());
            }
            let path = path.canonicalize().map_err(folder_error)?;
            if current.starts_with(&path)
                || path.starts_with(&current)
                || settings.starts_with(&path)
            {
                return Err(
                    "Choose an empty folder separate from the current library and settings.".into(),
                );
            }
            if path.to_str().is_none() {
                return Err("Choose a folder with a readable name.".into());
            }
            let lock = instance::Lock::folder(&path).map_err(folder_error)?;
            let folder = lock.identity().map_err(folder_error)?;
            (path, Some(lock), folder)
        };
        let destination = Self {
            path,
            reuse,
            folder,
            beside_library,
            _lock: lock,
        };
        destination.check(&destination.path)?;
        Ok(Some(destination))
    }

    fn check(&self, path: &Path) -> Result<(), String> {
        if !same_folder(path, self.folder) || !unused(path, self.reuse).map_err(folder_error)? {
            return Err("The destination must be the same empty folder. Choose an empty folder and try again.".into());
        }
        Ok(())
    }
}

fn unused(path: &Path, allow_ignore: bool) -> io::Result<bool> {
    for entry in fs::read_dir(path)? {
        let entry = entry?;
        if !allow_ignore
            || entry.file_name() != ".gitignore"
            || !files::held(&entry.path(), |bytes| bytes == git::IGNORE.as_bytes())?
        {
            return Ok(false);
        }
    }
    Ok(true)
}

fn same_folder(path: &Path, folder: library::Folder) -> bool {
    fs::symlink_metadata(path)
        .is_ok_and(|metadata| metadata.is_dir() && library::Folder::of(&metadata) == folder)
}

pub(super) fn check_project_folders(root: &Path) -> Result<(), String> {
    for entry in fs::read_dir(root).map_err(folder_error)? {
        let entry = entry.map_err(folder_error)?;
        if entry.file_name() != ".git"
            && entry.file_type().map_err(folder_error)?.is_dir()
            && !entry.path().join("project.json").is_file()
        {
            return Err(format!(
                "The backup is missing the project record for “{}”.",
                entry.file_name().to_string_lossy()
            ));
        }
    }
    Ok(())
}

pub(super) struct Staged {
    directory: PathBuf,
    folder: library::Folder,
    directory_lock: instance::Lock,
    clone: Option<(instance::Lock, library::Folder)>,
    ours: bool,
}

impl Staged {
    pub fn new(destination: &Destination) -> Result<Self, String> {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let parent = destination
            .path
            .parent()
            .ok_or("Choose a folder, not a filesystem root.")?;
        remove_abandoned(parent);
        if let Some(beside_library) = destination.beside_library.as_deref()
            && beside_library != parent
        {
            remove_abandoned(beside_library);
        }
        let mut builder = DirBuilder::new();
        builder.mode(0o700);
        loop {
            let next = NEXT.fetch_add(1, Ordering::Relaxed);
            let directory = parent.join(format!("{STAGING}{}-{next}", std::process::id()));
            match builder.create(&directory) {
                Ok(()) => {
                    let directory_lock =
                        instance::Lock::folder(&directory).map_err(folder_error)?;
                    let folder = directory_lock.identity().map_err(folder_error)?;
                    let mut staged = Self {
                        directory,
                        folder,
                        directory_lock,
                        clone: None,
                        ours: true,
                    };
                    if fs::symlink_metadata(&staged.directory)
                        .map_err(folder_error)?
                        .mode()
                        & 0o077
                        != 0
                    {
                        return Err("This filesystem cannot keep the backup private. Choose a different folder.".into());
                    }
                    let checkout = staged.directory.join(CHECKOUT);
                    builder.create(&checkout).map_err(folder_error)?;
                    let lock = instance::Lock::folder(&checkout).map_err(folder_error)?;
                    let folder = lock.identity().map_err(folder_error)?;
                    staged.clone = Some((lock, folder));
                    let mut record = OpenOptions::new()
                        .write(true)
                        .create_new(true)
                        .open(staged.directory.join(RECORD))
                        .map_err(folder_error)?;
                    record
                        .write_all(folder.inode().to_string().as_bytes())
                        .and_then(|()| record.sync_all())
                        .and_then(|()| files::sync_dir(&staged.directory))
                        .map_err(folder_error)?;
                    return Ok(staged);
                }
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
                Err(error) => return Err(folder_error(error)),
            }
        }
    }

    pub fn git(&self, git: &git::Git) -> Result<git::Git, String> {
        self.directory_lock
            .share()
            .map(|lock| git.holding(lock))
            .map_err(folder_error)
    }

    pub fn library(&self) -> Result<PathBuf, String> {
        let clone = self.directory.join(CHECKOUT);
        if same_folder(&self.directory, self.folder)
            && self
                .clone
                .as_ref()
                .is_some_and(|(_, folder)| same_folder(&clone, *folder))
        {
            Ok(clone)
        } else {
            Err("The temporary backup folder changed. Nothing was opened.".into())
        }
    }

    pub fn install(
        mut self,
        destination: &Destination,
        config: &Path,
    ) -> Result<instance::Lock, String> {
        let clone = self.library()?;
        let clone_folder = self.clone.as_ref().expect("checked staged library").1;
        let path = &destination.path;
        destination.check(path)?;
        files::rename_exchange(&clone, path).map_err(folder_error)?;
        self.ours = false;
        let installed = if same_folder(path, clone_folder) {
            destination.check(&clone)
        } else {
            Err("The temporary backup folder changed. Nothing was opened.".into())
        }
        .and_then(|()| {
            files::sync_dir(path.parent().expect("checked destination parent"))
                .map_err(folder_error)?;
            if !destination.reuse {
                settings::open_library(config, path.to_str().expect("checked destination name"))
                    .map_err(|error| {
                        format!("Tir could not save the new library setting ({error}).")
                    })?;
            }
            Ok(())
        });
        if let Err(reason) = installed {
            let restored = if same_folder(&self.directory, self.folder) {
                files::rename_exchange(&clone, path)
            } else {
                Err(io::Error::other("the temporary backup folder moved"))
            };
            restored.map_err(|error| {
                format!("{reason} Tir could not put the original folder back. It is kept at {} ({error}).", clone.display())
            })?;
            self.ours = true;
            return Err(reason);
        }
        if same_folder(&self.directory, self.folder) && same_folder(&clone, destination.folder) {
            if destination.reuse
                && files::held(&clone.join(".gitignore"), |bytes| {
                    bytes == git::IGNORE.as_bytes()
                })
                .unwrap_or(false)
            {
                let _ = fs::remove_file(clone.join(".gitignore"));
            }
            if fs::remove_dir(clone).is_ok() {
                let _ = fs::remove_file(self.directory.join(RECORD));
                let _ = fs::remove_dir(&self.directory);
            }
        }
        Ok(self.clone.take().expect("checked staged library").0)
    }
}

impl Drop for Staged {
    fn drop(&mut self) {
        if self.ours && same_folder(&self.directory, self.folder) {
            if self.library().is_ok() {
                remove_staging(&self.directory);
            } else if self.clone.is_none() {
                let _ = fs::remove_dir(self.directory.join(CHECKOUT));
                let _ = fs::remove_dir(&self.directory);
            }
        }
    }
}

fn remove_abandoned(parent: &Path) {
    let Ok(entries) = fs::read_dir(parent) else {
        return;
    };
    for entry in entries.flatten() {
        if staging_name(&entry.file_name()) {
            remove_if_abandoned(&entry.path());
        }
    }
}

fn staging_name(name: &OsStr) -> bool {
    name.to_str()
        .and_then(|name| name.strip_prefix(STAGING))
        .and_then(|numbers| numbers.split_once('-'))
        .is_some_and(|(pid, next)| {
            [pid, next]
                .iter()
                .all(|number| !number.is_empty() && number.bytes().all(|b| b.is_ascii_digit()))
        })
}

fn remove_if_abandoned(directory: &Path) {
    if !fs::symlink_metadata(directory).is_ok_and(|metadata| metadata.is_dir())
        || !fs::read_dir(directory).is_ok_and(|mut entries| entries.next().is_some())
    {
        return;
    }
    let Ok(lock) = instance::Lock::folder(directory) else {
        return;
    };
    let Ok(folder) = lock.identity() else {
        return;
    };
    let checkout = directory.join(CHECKOUT);
    if files::held(&directory.join(RECORD), |bytes| {
        str::from_utf8(bytes)
            .ok()
            .and_then(|text| text.parse::<u64>().ok())
            .is_some_and(|inode| {
                same_folder(directory, folder)
                    && fs::symlink_metadata(&checkout)
                        .is_ok_and(|metadata| metadata.is_dir() && metadata.ino() == inode)
            })
    })
    .unwrap_or(false)
    {
        remove_staging(directory);
    }
}

fn remove_staging(directory: &Path) {
    if fs::remove_dir_all(directory.join(CHECKOUT)).is_ok() {
        let _ = fs::remove_file(directory.join(RECORD));
        let _ = fs::remove_dir(directory);
    }
}

fn folder_error(error: io::Error) -> String {
    format!("Tir could not use the destination folder ({error}).")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::tests::TempDir;

    #[test]
    fn refuses_to_install_or_remove_a_replacement_checkout() {
        let temp = TempDir::new();
        let root = temp.0.join("Screenplays");
        fs::create_dir(&root).unwrap();
        let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
            .unwrap()
            .unwrap();
        let stage = Staged::new(&destination).unwrap();
        let checkout = stage.library().unwrap();
        fs::rename(&checkout, checkout.with_file_name("moved")).unwrap();
        fs::create_dir(&checkout).unwrap();
        fs::write(checkout.join("keep.txt"), "keep this").unwrap();
        assert!(stage.install(&destination, &temp.0).is_err());
        assert_eq!(
            fs::read_to_string(checkout.join("keep.txt")).unwrap(),
            "keep this"
        );
        assert_eq!(fs::read_dir(root).unwrap().count(), 0);
    }

    #[test]
    fn the_next_open_keeps_what_tir_did_not_make_or_still_uses() {
        let temp = TempDir::new();
        let root = temp.0.join("Screenplays");
        fs::create_dir(&root).unwrap();
        let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
            .unwrap()
            .unwrap();
        let kept = left_when_tir_exited(&destination).join("library");
        fs::rename(&kept, temp.0.join("installed")).unwrap();
        fs::create_dir(&kept).unwrap();
        let shared = left_when_tir_exited(&destination);
        fs::write(shared.join("notes.txt"), "keep this").unwrap();
        let running = Staged::new(&destination).unwrap();
        let unrecorded = temp.0.join(".tir-open-backup-1-1/library");
        fs::create_dir_all(&unrecorded).unwrap();
        fs::write(unrecorded.join("notes.txt"), "keep this").unwrap();
        let unrelated = temp.0.join(".tir-open-backup-notes");
        fs::create_dir(&unrelated).unwrap();

        drop(Staged::new(&destination).unwrap());
        assert!(kept.is_dir());
        assert!(!shared.join("library").exists());
        assert_eq!(
            fs::read_to_string(shared.join("notes.txt")).unwrap(),
            "keep this"
        );
        assert!(running.library().is_ok());
        assert!(unrecorded.join("notes.txt").is_file());
        assert!(unrelated.is_dir());
    }

    #[test]
    fn the_next_open_keeps_lookalikes_without_a_matching_regular_record() {
        let temp = TempDir::new();
        let root = temp.0.join("Screenplays");
        fs::create_dir(&root).unwrap();
        let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
            .unwrap()
            .unwrap();

        let empty_checkout = temp.0.join(".tir-open-backup-1-1/library");
        fs::create_dir_all(&empty_checkout).unwrap();
        let missing_checkout = temp.0.join(".tir-open-backup-1-2");
        fs::create_dir(&missing_checkout).unwrap();
        fs::write(missing_checkout.join("library.inode"), "123").unwrap();
        let linked_record = temp.0.join(".tir-open-backup-1-3");
        let checkout = linked_record.join("library");
        fs::create_dir_all(&checkout).unwrap();
        fs::write(checkout.join("notes.txt"), "keep this").unwrap();
        let inode = fs::metadata(&checkout).unwrap().ino().to_string();
        let original = temp.0.join("notes.inode");
        fs::write(&original, inode).unwrap();
        std::os::unix::fs::symlink(&original, linked_record.join("library.inode")).unwrap();

        drop(Staged::new(&destination).unwrap());

        assert!(empty_checkout.is_dir());
        assert_eq!(
            fs::read_to_string(missing_checkout.join("library.inode")).unwrap(),
            "123"
        );
        assert_eq!(
            fs::read_to_string(checkout.join("notes.txt")).unwrap(),
            "keep this"
        );
    }

    #[test]
    fn an_open_elsewhere_removes_a_download_left_beside_the_library() {
        let temp = TempDir::new();
        let root = temp.0.join("Screenplays");
        fs::create_dir(&root).unwrap();
        let beside = Destination::choose(&root, &temp.0, || panic!("picker"))
            .unwrap()
            .unwrap();
        let left = left_when_tir_exited(&beside);
        drop(beside);
        fs::write(root.join("notes.txt"), "written since").unwrap();
        let elsewhere = temp.0.join("Elsewhere/From GitHub");
        fs::create_dir_all(&elsewhere).unwrap();
        let destination = Destination::choose(&root, &temp.0, || Ok(Some(elsewhere.clone())))
            .unwrap()
            .unwrap();
        drop(Staged::new(&destination).unwrap());
        assert!(!left.exists());
    }

    fn left_when_tir_exited(destination: &Destination) -> PathBuf {
        let mut stage = Staged::new(destination).unwrap();
        stage.ours = false;
        stage.directory.clone()
    }
}
