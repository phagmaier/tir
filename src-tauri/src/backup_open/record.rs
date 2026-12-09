use super::{Phase, open_entry, pinned};
use serde::Serialize;
use std::collections::BTreeSet;
use std::ffi::{OsStr, OsString};
use std::fs::{self, File, Metadata};
use std::io;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

#[derive(Clone, Copy)]
pub(super) enum ChangeTime {
    Compared,
    Ignored,
}

#[derive(PartialEq, Serialize)]
pub(super) struct Stamp {
    identity: (u64, u64),
    mode: u32,
    len: u64,
    modified: (i64, i64),
    changed: Option<(i64, i64)>,
}

impl Stamp {
    pub(super) fn of(metadata: &Metadata, change_time: ChangeTime) -> Self {
        Self {
            identity: (metadata.dev(), metadata.ino()),
            mode: metadata.mode(),
            len: metadata.len(),
            modified: (metadata.mtime(), metadata.mtime_nsec()),
            changed: match change_time {
                ChangeTime::Compared => Some((metadata.ctime(), metadata.ctime_nsec())),
                ChangeTime::Ignored => None,
            },
        }
    }

    pub(super) fn matches(&self, metadata: &Metadata) -> bool {
        let change_time = match self.changed {
            Some(_) => ChangeTime::Compared,
            None => ChangeTime::Ignored,
        };
        *self == Self::of(metadata, change_time)
    }

    fn is_folder(&self) -> bool {
        self.mode & libc::S_IFMT == libc::S_IFDIR
    }
}

#[derive(Default)]
pub(super) struct Footprint {
    files: BTreeSet<PathBuf>,
    folders: BTreeSet<PathBuf>,
    objects: Option<GitObjects>,
}

impl Footprint {
    pub(super) fn after(phase: Phase) -> Self {
        let mut footprint = Self::default();
        for path in [".git/HEAD", ".git/config"] {
            footprint.add_file(Path::new(path));
        }
        footprint.folders.extend(
            [
                ".git/objects",
                ".git/objects/info",
                ".git/objects/pack",
                ".git/refs",
                ".git/refs/heads",
                ".git/refs/tags",
            ]
            .map(PathBuf::from),
        );
        match phase {
            Phase::Prepared => {}
            Phase::Downloaded { branch } => footprint.add_download(branch),
            Phase::CheckedOut { branch, tracked } => {
                footprint.add_download(branch);
                footprint.add_checkout(branch, tracked);
            }
        }
        footprint
    }

    fn add_download(&mut self, branch: &str) {
        self.objects = Some(GitObjects);
        for prefix in [".git/refs/remotes/origin", ".git/logs/refs/remotes/origin"] {
            self.add_file(&Path::new(prefix).join(branch));
        }
    }

    fn add_checkout(&mut self, branch: &str, tracked: &[u8]) {
        for prefix in [".git/refs/heads", ".git/logs/refs/heads"] {
            self.add_file(&Path::new(prefix).join(branch));
        }
        for path in [".git/ORIG_HEAD", ".git/index", ".git/logs/HEAD"] {
            self.add_file(Path::new(path));
        }
        for name in tracked
            .split(|&byte| byte == 0)
            .filter(|name| !name.is_empty())
        {
            self.add_file(Path::new(OsStr::from_bytes(name)));
        }
    }

    fn add_file(&mut self, path: &Path) {
        self.files.insert(path.to_owned());
        self.folders
            .extend(path.ancestors().skip(1).map(Path::to_path_buf));
    }

    fn holds_file(&self, path: &Path) -> bool {
        self.files.contains(path) || self.objects.is_some_and(|objects| objects.hold_file(path))
    }

    fn holds_folder(&self, path: &Path) -> bool {
        self.folders.contains(path)
            || self
                .objects
                .is_some_and(|objects| objects.hold_folder(path))
    }
}

#[derive(Clone, Copy)]
struct GitObjects;

impl GitObjects {
    fn hold_file(self, path: &Path) -> bool {
        Self::inside(path).is_some_and(|name| {
            if let Some(pack) = name.strip_prefix(b"pack/pack-") {
                [b".pack".as_slice(), b".idx", b".rev"]
                    .iter()
                    .any(|suffix| {
                        pack.strip_suffix(*suffix)
                            .is_some_and(|id| id.len() == 40 && lowercase_hex(id))
                    })
            } else {
                name.len() == 41
                    && name[2] == b'/'
                    && lowercase_hex(&name[..2])
                    && lowercase_hex(&name[3..])
            }
        })
    }

    fn hold_folder(self, path: &Path) -> bool {
        Self::inside(path).is_some_and(|name| name.len() == 2 && lowercase_hex(name))
    }

    fn inside(path: &Path) -> Option<&[u8]> {
        path.strip_prefix(".git/objects")
            .ok()
            .map(|path| path.as_os_str().as_bytes())
    }
}

fn lowercase_hex(name: &[u8]) -> bool {
    name.iter()
        .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
}

#[derive(Serialize)]
pub(super) struct Tree {
    pub(super) stamp: Stamp,
    pub(super) children: Vec<(OsString, Tree)>,
}

impl Tree {
    fn read(file: &File, device: u64, change_time: ChangeTime) -> io::Result<Self> {
        let metadata = file.metadata()?;
        let mut children = Vec::new();
        if metadata.dev() != device {
            return Err(io::Error::other("the download crosses filesystems"));
        }
        if metadata.is_dir() {
            for item in fs::read_dir(pinned(file))? {
                let item = item?;
                let entry = open_entry(&item.path())?;
                children.push((
                    item.file_name(),
                    Self::read(&entry, device, ChangeTime::Compared)?,
                ));
            }
            children.sort_unstable_by(|(a, _), (b, _)| a.cmp(b));
        } else if !metadata.is_file() || metadata.nlink() != 1 {
            return Err(io::Error::other(
                "the download contains an unverified entry",
            ));
        }
        let stamp = Stamp::of(&metadata, change_time);
        if !stamp.matches(&file.metadata()?) {
            return Err(io::Error::other("the download changed during verification"));
        }
        Ok(Self { stamp, children })
    }

    pub(super) fn fits(&self, path: &Path, footprint: &Footprint) -> bool {
        self.children.iter().all(|(name, tree)| {
            let path = path.join(name);
            let held = if tree.stamp.is_folder() {
                footprint.holds_folder(&path)
            } else {
                footprint.holds_file(&path)
            };
            held && tree.fits(&path, footprint)
        })
    }
}

pub(super) fn checkout_tree(stage: &File, checkout: &File) -> io::Result<Tree> {
    if !checkout.metadata()?.is_dir() {
        return Err(io::Error::other("the checkout is not a folder"));
    }
    Tree::read(checkout, stage.metadata()?.dev(), ChangeTime::Ignored)
}

pub(super) fn evidence(stage: &File, record: &Metadata, tree: &Tree) -> io::Result<Vec<u8>> {
    let stage = stage.metadata()?;
    Ok(serde_json::to_vec(&(
        stage.dev(),
        stage.ino(),
        record.dev(),
        record.ino(),
        tree,
    ))?)
}
