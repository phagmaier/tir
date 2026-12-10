mod record;
mod sweep;
#[cfg(test)]
mod tests;

use crate::files::{self, Identity};
use crate::{git, instance, settings};
use record::{Footprint, checkout_tree, evidence};
use std::fs::{self, DirBuilder, File, OpenOptions};
use std::io::{self, Seek, Write};
use std::os::fd::AsRawFd;
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use sweep::{Cleanup, Stage, private_folder, remove_abandoned};

const STAGING: &str = ".tir-open-backup-";
const CHECKOUT: &str = "library";
const RECORD: &str = "checkout.v1";
const STAGE_CHANGED: &str = "The temporary backup folder changed. Nothing was opened.";

pub(crate) struct Destination {
    pub(crate) path: PathBuf,
    place: Place,
    folder: Identity,
    beside_library: Option<PathBuf>,
}

enum Place {
    UnusedLibrary,
    Chosen { _lock: instance::Lock },
}

impl Place {
    fn allows(&self, entry: &fs::DirEntry) -> io::Result<bool> {
        Ok(match self {
            Place::UnusedLibrary => {
                entry.file_name() == ".gitignore"
                    && files::held(&entry.path(), is_tirs_ignore_file)?
            }
            Place::Chosen { .. } => false,
        })
    }
}

impl Destination {
    pub(crate) fn choose(
        current: &Path,
        settings: &Path,
        pick: impl FnOnce() -> Result<Option<PathBuf>, String>,
    ) -> Result<Option<Self>, String> {
        let current = current.canonicalize().map_err(folder_error)?;
        let settings = settings.canonicalize().map_err(folder_error)?;
        let beside_library = current.parent().map(Path::to_path_buf);
        let destination = if !settings.starts_with(&current)
            && unused(&current, &Place::UnusedLibrary).map_err(folder_error)?
        {
            let folder = Identity::of(&fs::metadata(&current).map_err(folder_error)?);
            Self {
                path: current,
                place: Place::UnusedLibrary,
                folder,
                beside_library,
            }
        } else {
            let Some(path) = pick()? else { return Ok(None) };
            Self::chosen(path, &current, &settings, beside_library)?
        };
        destination.check(&destination.path)?;
        Ok(Some(destination))
    }

    fn chosen(
        path: PathBuf,
        current: &Path,
        settings: &Path,
        beside_library: Option<PathBuf>,
    ) -> Result<Self, String> {
        if !fs::symlink_metadata(&path).is_ok_and(|metadata| metadata.is_dir()) {
            return Err("Choose a folder, not a link or a file.".into());
        }
        let path = path.canonicalize().map_err(folder_error)?;
        if current.starts_with(&path) || path.starts_with(current) || settings.starts_with(&path) {
            return Err(
                "Choose an empty folder separate from the current library and settings.".into(),
            );
        }
        if path.to_str().is_none() {
            return Err("Choose a folder with a readable name.".into());
        }
        let lock = instance::Lock::folder(&path).map_err(folder_error)?;
        let folder = lock.identity().map_err(folder_error)?;
        Ok(Self {
            path,
            place: Place::Chosen { _lock: lock },
            folder,
            beside_library,
        })
    }

    fn check(&self, path: &Path) -> Result<(), String> {
        if !same_folder(path, self.folder) || !unused(path, &self.place).map_err(folder_error)? {
            return Err("The destination must be the same empty folder. Choose an empty folder and try again.".into());
        }
        Ok(())
    }

    fn take_in(&self, download: Identity, swapped_out: &Path, config: &Path) -> Result<(), String> {
        if !same_folder(&self.path, download) {
            return Err(STAGE_CHANGED.into());
        }
        self.check(swapped_out)?;
        files::sync_dir(self.path.parent().expect("checked destination parent"))
            .map_err(folder_error)?;
        if let Place::Chosen { .. } = self.place {
            settings::open_library(
                config,
                self.path.to_str().expect("checked destination name"),
            )
            .map_err(|error| format!("Tir could not save the new library setting ({error})."))?;
        }
        Ok(())
    }
}

fn unused(path: &Path, place: &Place) -> io::Result<bool> {
    for entry in fs::read_dir(path)? {
        if !place.allows(&entry?)? {
            return Ok(false);
        }
    }
    Ok(true)
}

fn is_tirs_ignore_file(bytes: &[u8]) -> bool {
    bytes == git::ignore::IGNORE.as_bytes()
}

fn same_folder(path: &Path, folder: Identity) -> bool {
    fs::symlink_metadata(path)
        .is_ok_and(|metadata| metadata.is_dir() && Identity::of(&metadata) == folder)
}

pub(crate) fn check_project_folders(root: &Path) -> Result<(), String> {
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

pub(crate) enum Phase<'a> {
    Prepared,
    Downloaded {
        branch: &'a str,
    },
    CheckedOut {
        branch: &'a str,
        tracked: &'a [PathBuf],
    },
}

pub(crate) struct Staged {
    stage: Stage,
    download: Option<Download>,
}

struct Download {
    lock: instance::Lock,
    folder: Identity,
    record: File,
}

impl Staged {
    pub(crate) fn new(destination: &Destination) -> Result<Self, String> {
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
        let (directory, folder) =
            private_folder(&destination.path, STAGING).map_err(folder_error)?;
        files::race(&directory);
        Self::prepare(directory, folder).map_err(folder_error)
    }

    fn prepare(directory: PathBuf, folder: Identity) -> io::Result<Self> {
        let stage = Stage::lock(directory)?;
        if stage.folder != folder {
            return Err(io::Error::other("the temporary backup folder changed"));
        }
        let held = stage.lock.share()?;
        let inside = pinned(&held);
        let checkout = inside.join(CHECKOUT);
        DirBuilder::new().mode(0o700).create(&checkout)?;
        let lock = instance::Lock::folder(&checkout)?;
        let checkout_folder = lock.identity()?;
        let record = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(inside.join(RECORD))?;
        let mut staged = Self {
            stage,
            download: Some(Download {
                lock,
                folder: checkout_folder,
                record,
            }),
        };
        staged.record(&Footprint::default());
        Ok(staged)
    }

    pub(crate) fn checkpoint(&mut self, after: Phase) {
        self.record(&Footprint::after(after));
    }

    fn record(&mut self, footprint: &Footprint) {
        let _ = self.write_record(footprint);
    }

    fn write_record(&mut self, footprint: &Footprint) -> io::Result<()> {
        let download = self.download.as_mut().expect("a staged download");
        let stage = self.stage.lock.share()?;
        let checkout = download.lock.share()?;
        let tree = checkout_tree(&stage, &checkout)?;
        if !tree.fits(Path::new(""), footprint) {
            return Ok(());
        }
        let evidence = evidence(&stage, &download.record.metadata()?, &tree)?;
        download.record.rewind()?;
        download.record.set_len(0)?;
        download.record.write_all(&evidence)?;
        download.record.sync_all()?;
        stage.sync_all()
    }

    pub(crate) fn git(&self, git: &git::Git) -> Result<git::Git, String> {
        self.stage
            .lock
            .share()
            .map(|lock| git.holding(lock))
            .map_err(folder_error)
    }

    pub(crate) fn library(&self) -> Result<PathBuf, String> {
        let checkout = self.stage.path.join(CHECKOUT);
        let in_place = self.stage.unmoved()
            && self
                .download
                .as_ref()
                .is_some_and(|download| same_folder(&checkout, download.folder));
        if in_place {
            Ok(checkout)
        } else {
            Err(STAGE_CHANGED.into())
        }
    }

    pub(crate) fn install(
        mut self,
        destination: &Destination,
        config: &Path,
    ) -> Result<instance::Lock, String> {
        let checkout = self.library()?;
        destination.check(&destination.path)?;
        files::rename_exchange(&checkout, &destination.path).map_err(folder_error)?;
        let download = self.download.take().expect("checked staged library");
        let swapped_out = checkout;
        if let Err(reason) = destination.take_in(download.folder, &swapped_out, config) {
            self.put_back(&swapped_out, destination, &reason)?;
            self.download = Some(download);
            return Err(reason);
        }
        self.clean_up(&swapped_out, destination, &download.record);
        Ok(download.lock)
    }

    fn put_back(
        &self,
        swapped_out: &Path,
        destination: &Destination,
        reason: &str,
    ) -> Result<(), String> {
        let restored = if self.stage.unmoved() {
            files::rename_exchange(swapped_out, &destination.path)
        } else {
            Err(io::Error::other("the temporary backup folder moved"))
        };
        restored.map_err(|error| {
            format!(
                "{reason} Tir could not put the original folder back. It is kept at {} ({error}).",
                swapped_out.display()
            )
        })
    }

    fn clean_up(&self, swapped_out: &Path, destination: &Destination, record: &File) {
        if !self.stage.unmoved() || !same_folder(swapped_out, destination.folder) {
            return;
        }
        let ignore_file = swapped_out.join(".gitignore");
        if matches!(destination.place, Place::UnusedLibrary)
            && files::known_held(&ignore_file, is_tirs_ignore_file)
        {
            let _ = fs::remove_file(ignore_file);
        }
        if fs::remove_dir(swapped_out).is_ok() {
            if let Ok(mut cleanup) = Cleanup::new(&self.stage.path)
                && let Ok(metadata) = record.metadata()
            {
                cleanup.remove_record(&self.stage.path.join(RECORD), record, &metadata);
            }
            let _ = fs::remove_dir(&self.stage.path);
        }
    }
}

impl Drop for Staged {
    fn drop(&mut self) {
        if self.download.is_some() {
            self.stage.sweep();
        }
    }
}

fn pinned(file: &File) -> PathBuf {
    PathBuf::from(format!("/proc/self/fd/{}", file.as_raw_fd()))
}

fn open_entry(path: &Path) -> io::Result<File> {
    OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_PATH | libc::O_NOFOLLOW)
        .open(path)
}

fn folder_error(error: io::Error) -> String {
    format!("Tir could not use the destination folder ({error}).")
}
