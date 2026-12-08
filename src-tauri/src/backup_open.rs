use crate::{files, git, instance, library, settings};
use serde::Serialize;
use std::collections::BTreeSet;
use std::ffi::{CString, OsStr, OsString};
use std::fs::{self, DirBuilder, File, Metadata, OpenOptions};
use std::io::{self, Read, Seek, Write};
use std::os::fd::AsRawFd;
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

const STAGING: &str = ".tir-open-backup-";
const CHECKOUT: &str = "library";
const RECORD: &str = "checkout.v1";
const DISPOSAL: &str = ".tir-cleanup-backup-";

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
    record: File,
    ours: bool,
}

impl Staged {
    pub fn new(destination: &Destination) -> Result<Self, String> {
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
        let (directory, folder) = private_folder(parent, STAGING).map_err(folder_error)?;
        files::race(&directory);
        Self::prepare(directory, folder).map_err(folder_error)
    }

    fn prepare(directory: PathBuf, folder: library::Folder) -> io::Result<Self> {
        let directory_lock = instance::Lock::folder(&directory)?;
        if directory_lock.identity()? != folder {
            return Err(io::Error::other("the temporary backup folder changed"));
        }
        let stage = directory_lock.share()?;
        let inside = pinned(&stage);
        let checkout = inside.join(CHECKOUT);
        DirBuilder::new().mode(0o700).create(&checkout)?;
        let lock = instance::Lock::folder(&checkout)?;
        let checkout_folder = lock.identity()?;
        let record = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(inside.join(RECORD))?;
        let mut staged = Self {
            directory,
            folder,
            directory_lock,
            clone: Some((lock, checkout_folder)),
            record,
            ours: true,
        };
        let _ = staged.write_checkpoint(&Footprint::default());
        Ok(staged)
    }

    pub fn checkpoint(&mut self, branch: Option<&str>, tracked: Option<&[u8]>) {
        let _ = self.write_checkpoint(&Footprint::for_backup(branch, tracked));
    }

    fn write_checkpoint(&mut self, footprint: &Footprint) -> io::Result<()> {
        let stage = self.directory_lock.share()?;
        let checkout = self.clone.as_ref().expect("created checkout").0.share()?;
        let tree = checkout_tree(&stage, &checkout)?;
        if !tree.fits(Path::new(""), footprint) {
            return Ok(());
        }
        let evidence = evidence(&stage, &self.record.metadata()?, &tree)?;
        self.record.rewind()?;
        self.record.set_len(0)?;
        self.record.write_all(&evidence)?;
        self.record.sync_all()?;
        stage.sync_all()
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
                if let Ok(mut cleanup) = Cleanup::new(&self.directory) {
                    cleanup.remove_record(&self.directory.join(RECORD), &self.record);
                }
                let _ = fs::remove_dir(&self.directory);
            }
        }
        Ok(self.clone.take().expect("checked staged library").0)
    }
}

impl Drop for Staged {
    fn drop(&mut self) {
        if self.ours {
            let _ = sweep(&self.directory, &self.directory_lock);
        }
    }
}

fn remove_abandoned(parent: &Path) {
    let Ok(entries) = fs::read_dir(parent) else {
        return;
    };
    for entry in entries.flatten() {
        if staging_name(&entry.file_name())
            && entry.file_type().is_ok_and(|kind| kind.is_dir())
            && let Ok(lock) = instance::Lock::folder(&entry.path())
        {
            let _ = sweep(&entry.path(), &lock);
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

fn private_folder(parent: &Path, prefix: &str) -> io::Result<(PathBuf, library::Folder)> {
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    let mut builder = DirBuilder::new();
    builder.mode(0o700);
    loop {
        let next = NEXT.fetch_add(1, Ordering::Relaxed);
        let path = parent.join(format!("{prefix}{}-{next}", std::process::id()));
        match builder.create(&path) {
            Ok(()) => {
                let metadata = fs::symlink_metadata(&path)?;
                if metadata.is_dir() && metadata.mode() & 0o077 == 0 {
                    return Ok((path, library::Folder::of(&metadata)));
                }
                return Err(io::Error::other(
                    "This filesystem cannot keep the backup private. Choose a different folder.",
                ));
            }
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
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

#[derive(PartialEq, Serialize)]
struct Stamp {
    identity: (u64, u64),
    mode: u32,
    len: u64,
    modified: (i64, i64),
    changed: Option<(i64, i64)>,
}

impl Stamp {
    fn of(metadata: &Metadata, check_ctime: bool) -> Self {
        Self {
            identity: (metadata.dev(), metadata.ino()),
            mode: metadata.mode(),
            len: metadata.len(),
            modified: (metadata.mtime(), metadata.mtime_nsec()),
            changed: check_ctime.then(|| (metadata.ctime(), metadata.ctime_nsec())),
        }
    }
}

#[derive(Default)]
struct Footprint {
    files: BTreeSet<PathBuf>,
    dirs: BTreeSet<PathBuf>,
    objects: bool,
}

impl Footprint {
    fn for_backup(branch: Option<&str>, tracked: Option<&[u8]>) -> Self {
        let mut footprint = Self::default();
        for path in [".git/HEAD", ".git/config"] {
            footprint.file(Path::new(path));
        }
        footprint.dirs.extend(
            [
                ".git/objects/info",
                ".git/objects/pack",
                ".git/refs/heads",
                ".git/refs/tags",
            ]
            .map(PathBuf::from),
        );
        footprint.dirs.insert(PathBuf::from(".git/objects"));
        footprint.dirs.insert(PathBuf::from(".git/refs"));
        if let Some(branch) = branch {
            footprint.objects = true;
            for prefix in [".git/refs/remotes/origin", ".git/logs/refs/remotes/origin"] {
                footprint.file(&Path::new(prefix).join(branch));
            }
            if tracked.is_some() {
                footprint.file(&Path::new(".git/refs/heads").join(branch));
                footprint.file(&Path::new(".git/logs/refs/heads").join(branch));
                for path in [".git/ORIG_HEAD", ".git/index", ".git/logs/HEAD"] {
                    footprint.file(Path::new(path));
                }
            }
        }
        for name in tracked
            .unwrap_or_default()
            .split(|&byte| byte == 0)
            .filter(|name| !name.is_empty())
        {
            footprint.file(Path::new(OsStr::from_bytes(name)));
        }
        footprint
    }

    fn file(&mut self, path: &Path) {
        self.files.insert(path.to_owned());
        self.dirs
            .extend(path.ancestors().skip(1).map(Path::to_path_buf));
    }

    fn contains(&self, path: &Path, directory: bool) -> bool {
        if if directory {
            self.dirs.contains(path)
        } else {
            self.files.contains(path)
        } {
            return true;
        }
        self.objects
            && path.strip_prefix(".git/objects").is_ok_and(|path| {
                let bytes = path.as_os_str().as_bytes();
                let hex = |name: &[u8]| {
                    name.iter()
                        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(b))
                };
                if directory {
                    bytes.len() == 2 && hex(bytes)
                } else if let Some(pack) = bytes.strip_prefix(b"pack/pack-") {
                    [b".pack".as_slice(), b".idx", b".rev"]
                        .iter()
                        .any(|suffix| {
                            pack.strip_suffix(*suffix)
                                .is_some_and(|id| id.len() == 40 && hex(id))
                        })
                } else {
                    bytes.len() == 41 && bytes[2] == b'/' && hex(&bytes[..2]) && hex(&bytes[3..])
                }
            })
    }
}

#[derive(Serialize)]
struct Tree {
    stamp: Stamp,
    children: Vec<(OsString, Tree)>,
}

impl Tree {
    fn read(file: &File, device: u64, checkout: bool) -> io::Result<Self> {
        let metadata = file.metadata()?;
        let mut children = Vec::new();
        if metadata.dev() != device {
            return Err(io::Error::other("the download crosses filesystems"));
        }
        if metadata.is_dir() {
            for item in fs::read_dir(pinned(file))? {
                let item = item?;
                children.push((
                    item.file_name(),
                    Self::read(&open_entry(&item.path())?, device, false)?,
                ));
            }
            children.sort_unstable_by(|(a, _), (b, _)| a.cmp(b));
        } else if !metadata.is_file() || metadata.nlink() != 1 {
            return Err(io::Error::other(
                "the download contains an unverified entry",
            ));
        }
        let stamp = Stamp::of(&metadata, !checkout);
        if Stamp::of(&file.metadata()?, !checkout) != stamp {
            return Err(io::Error::other("the download changed during verification"));
        }
        Ok(Self { stamp, children })
    }

    fn fits(&self, path: &Path, footprint: &Footprint) -> bool {
        self.children.iter().all(|(name, tree)| {
            let path = path.join(name);
            let directory = tree.stamp.mode & libc::S_IFMT == libc::S_IFDIR;
            footprint.contains(&path, directory) && tree.fits(&path, footprint)
        })
    }
}

fn checkout_tree(stage: &File, checkout: &File) -> io::Result<Tree> {
    if !checkout.metadata()?.is_dir() {
        return Err(io::Error::other("the checkout is not a folder"));
    }
    Tree::read(checkout, stage.metadata()?.dev(), true)
}

fn evidence(stage: &File, record: &Metadata, tree: &Tree) -> io::Result<Vec<u8>> {
    let stage = stage.metadata()?;
    Ok(serde_json::to_vec(&(
        stage.dev(),
        stage.ino(),
        record.dev(),
        record.ino(),
        tree,
    ))?)
}

fn sweep(directory: &Path, lock: &instance::Lock) -> io::Result<()> {
    let stage = lock.share()?;
    let folder = lock.identity()?;
    if !same_folder(directory, folder) || stage.metadata()?.mode() & 0o077 != 0 {
        return Ok(());
    }
    let inside = pinned(&stage);
    let mut record = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(inside.join(RECORD))?;
    let metadata = record.metadata()?;
    if !metadata.is_file() || metadata.nlink() != 1 {
        return Ok(());
    }
    let checkout = open_entry(&inside.join(CHECKOUT))?;
    let tree = checkout_tree(&stage, &checkout)?;
    let expected = evidence(&stage, &metadata, &tree)?;
    if metadata.len() != expected.len() as u64 {
        return Ok(());
    }
    let mut actual = vec![0; expected.len()];
    record.read_exact(&mut actual)?;
    if actual != expected || Stamp::of(&metadata, true) != Stamp::of(&record.metadata()?, true) {
        return Ok(());
    }
    let mut cleanup = Cleanup::new(directory)?;
    files::race(directory);
    let record_path = inside.join(RECORD);
    let verified_record = Stamp::of(&metadata, true);
    cleanup.claim(directory, |cleanup, claimed| {
        if !same_folder(claimed, folder)
            || !fs::symlink_metadata(&record_path)
                .is_ok_and(|now| Stamp::of(&now, true) == verified_record)
            || !cleanup.remove(&inside.join(CHECKOUT), &tree)
            || !cleanup.remove_entry(&record_path, &record, &metadata, &[])
        {
            return false;
        }
        fs::remove_dir(claimed).is_ok()
    });
    Ok(())
}

struct Cleanup {
    path: PathBuf,
    folder: File,
    next: usize,
}

impl Cleanup {
    fn new(stage: &Path) -> io::Result<Self> {
        let mut template = CString::new(
            stage
                .with_file_name(format!("{DISPOSAL}XXXXXX"))
                .as_os_str()
                .as_bytes(),
        )?
        .into_bytes_with_nul();
        if unsafe { libc::mkdtemp(template.as_mut_ptr().cast()) }.is_null() {
            return Err(io::Error::last_os_error());
        }
        template.pop();
        let path = PathBuf::from(OsString::from_vec(template));
        let created = fs::symlink_metadata(&path)?;
        let folder = open_entry(&path)?;
        let held = folder.metadata()?;
        if !created.is_dir()
            || created.mode() & 0o077 != 0
            || library::Folder::of(&created) != library::Folder::of(&held)
        {
            return Err(io::Error::other("the private removal directory changed"));
        }
        Ok(Self {
            path,
            folder,
            next: 0,
        })
    }

    fn claim(&mut self, path: &Path, use_entry: impl FnOnce(&mut Self, &Path) -> bool) -> bool {
        let claimed = pinned(&self.folder).join(self.next.to_string());
        self.next += 1;
        if files::rename_noreplace(path, &claimed).is_err() {
            return false;
        }
        if use_entry(self, &claimed) {
            return true;
        }
        if files::rename_noreplace(&claimed, path).is_err() {
            let description =
                pinned(&self.folder).join(path.file_name().expect("named cleanup entry"));
            let _ = files::rename_noreplace(&claimed, &description);
        }
        false
    }

    fn remove(&mut self, path: &Path, tree: &Tree) -> bool {
        let Ok(file) = open_entry(path) else {
            return false;
        };
        let Ok(metadata) = file.metadata() else {
            return false;
        };
        if Stamp::of(&metadata, tree.stamp.changed.is_some()) != tree.stamp {
            return false;
        }
        self.remove_entry(path, &file, &metadata, &tree.children)
    }

    fn remove_entry(
        &mut self,
        path: &Path,
        file: &File,
        metadata: &Metadata,
        children: &[(OsString, Tree)],
    ) -> bool {
        if !file
            .metadata()
            .is_ok_and(|now| Stamp::of(&now, true) == Stamp::of(metadata, true))
        {
            return false;
        }
        self.claim(path, |cleanup, claimed| {
            if !fs::symlink_metadata(claimed)
                .is_ok_and(|now| Stamp::of(&now, false) == Stamp::of(metadata, false))
            {
                return false;
            }
            if metadata.is_dir() {
                let inside = pinned(file);
                for (name, tree) in children {
                    if !cleanup.remove(&inside.join(name), tree) {
                        return false;
                    }
                }
                same_folder(claimed, library::Folder::of(metadata))
                    && fs::remove_dir(claimed).is_ok()
            } else {
                fs::remove_file(claimed).is_ok()
            }
        })
    }

    fn remove_record(&mut self, path: &Path, record: &File) {
        if let Ok(metadata) = record.metadata() {
            self.remove_entry(path, record, &metadata, &[]);
        }
    }
}

impl Drop for Cleanup {
    fn drop(&mut self) {
        if self
            .folder
            .metadata()
            .is_ok_and(|metadata| same_folder(&self.path, library::Folder::of(&metadata)))
        {
            let _ = fs::remove_dir(&self.path);
        }
    }
}

fn folder_error(error: io::Error) -> String {
    format!("Tir could not use the destination folder ({error}).")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::tests::TempDir;
    use std::time::{Duration, SystemTime};

    #[test]
    fn failed_preparation_keeps_unrecorded_folders() {
        for foreign in [CHECKOUT, RECORD] {
            let temp = TempDir::new();
            let root = temp.0.join("Screenplays");
            fs::create_dir(&root).unwrap();
            let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
                .unwrap()
                .unwrap();

            files::tests::racing(
                move |path| {
                    fs::create_dir(path.join(foreign)).unwrap();
                },
                || assert!(Staged::new(&destination).is_err()),
            );

            let stage = fs::read_dir(&temp.0)
                .unwrap()
                .map(|entry| entry.unwrap())
                .find(|entry| staging_name(&entry.file_name()))
                .unwrap()
                .path();
            assert!(stage.join(foreign).is_dir());
            assert!(stage.join(CHECKOUT).is_dir());
        }
    }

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
    fn the_next_open_keeps_a_checkout_or_stage_replaced_after_verification() {
        for replace_checkout in [false, true] {
            let temp = TempDir::new();
            let root = temp.0.join("Screenplays");
            fs::create_dir(&root).unwrap();
            let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
                .unwrap()
                .unwrap();
            let stage = left_when_tir_exited(&destination);
            let replaced = if replace_checkout {
                stage.join("library")
            } else {
                stage.clone()
            };
            let moved = temp.0.join("moved");
            files::tests::racing(
                {
                    let (stage, replaced, moved) = (stage.clone(), replaced.clone(), moved.clone());
                    move |path| {
                        if path == stage {
                            fs::rename(&replaced, &moved).unwrap();
                            let checkout = if replace_checkout {
                                replaced.clone()
                            } else {
                                replaced.join("library")
                            };
                            fs::create_dir_all(&checkout).unwrap();
                            fs::write(checkout.join("notes.txt"), "keep replacement").unwrap();
                        }
                    }
                },
                || drop(Staged::new(&destination).unwrap()),
            );
            assert!(moved.is_dir());
            assert_eq!(
                fs::read_to_string(stage.join("library/notes.txt")).unwrap(),
                "keep replacement"
            );
        }
    }

    #[test]
    fn the_next_open_keeps_a_copied_or_edited_checkpoint() {
        for copy_before_sweep in [false, true] {
            let temp = TempDir::new();
            let root = temp.0.join("Screenplays");
            fs::create_dir(&root).unwrap();
            let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
                .unwrap()
                .unwrap();
            let stage = left_when_tir_exited(&destination);
            let record = stage.join(RECORD);
            let expected = if copy_before_sweep {
                let moved = temp.0.join("original");
                fs::rename(&record, &moved).unwrap();
                fs::copy(&moved, &record).unwrap();
                drop(Staged::new(&destination).unwrap());
                fs::read(moved).unwrap()
            } else {
                files::tests::racing(
                    move |path| {
                        if path == stage {
                            fs::write(path.join(RECORD), "keep the edit").unwrap();
                        }
                    },
                    || drop(Staged::new(&destination).unwrap()),
                );
                b"keep the edit".to_vec()
            };
            assert_eq!(fs::read(&record).unwrap(), expected);
            assert!(record.with_file_name(CHECKOUT).is_dir());
        }
    }

    #[test]
    fn the_next_open_keeps_a_checkout_with_an_edited_file() {
        for edit in [false, true] {
            let temp = TempDir::new();
            let root = temp.0.join("Screenplays");
            fs::create_dir(&root).unwrap();
            let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
                .unwrap()
                .unwrap();
            let mut staged = Staged::new(&destination).unwrap();
            let draft = staged.library().unwrap().join("First Draft.tir");
            fs::write(&draft, "draft").unwrap();
            staged.checkpoint(Some("main"), Some(b"First Draft.tir\0"));
            staged.ours = false;
            let stage = staged.directory.clone();
            drop(staged);
            if edit {
                fs::write(&draft, "edits").unwrap();
                File::options()
                    .write(true)
                    .open(&draft)
                    .unwrap()
                    .set_modified(SystemTime::now() + Duration::from_secs(60))
                    .unwrap();
            }

            drop(Staged::new(&destination).unwrap());

            assert_eq!(stage.exists(), edit);
            if edit {
                assert_eq!(fs::read_to_string(draft).unwrap(), "edits");
            }
        }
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
        let (missing_checkout, _) = private_folder(&temp.0, STAGING).unwrap();
        fs::write(missing_checkout.join(RECORD), "incomplete").unwrap();
        let (legacy, _) = private_folder(&temp.0, STAGING).unwrap();
        let checkout = legacy.join(CHECKOUT);
        fs::create_dir(&checkout).unwrap();
        fs::write(checkout.join("notes.txt"), "keep this").unwrap();
        let inode = fs::metadata(&checkout).unwrap().ino().to_string();
        fs::write(legacy.join("library.inode"), inode).unwrap();
        let linked_stage = left_when_tir_exited(&destination);
        let linked_record = linked_stage.join(RECORD);
        let original = temp.0.join("original-checkpoint");
        fs::rename(&linked_record, &original).unwrap();
        std::os::unix::fs::symlink(&original, &linked_record).unwrap();

        drop(Staged::new(&destination).unwrap());

        assert!(empty_checkout.is_dir());
        assert_eq!(
            fs::read_to_string(missing_checkout.join(RECORD)).unwrap(),
            "incomplete"
        );
        assert_eq!(
            fs::read_to_string(checkout.join("notes.txt")).unwrap(),
            "keep this"
        );
        assert!(linked_stage.join(CHECKOUT).is_dir());
        assert!(linked_record.is_symlink());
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
