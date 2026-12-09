use super::record::{ChangeTime, Stamp, Tree, checkout_tree, evidence};
use super::{CHECKOUT, RECORD, STAGING, open_entry, pinned, same_folder};
use crate::{files, instance, library};
use std::ffi::{OsStr, OsString};
use std::fs::{self, DirBuilder, File, Metadata};
use std::io::{self, Read};
use std::os::unix::fs::{DirBuilderExt, MetadataExt};
use std::path::{Path, PathBuf};

const DISPOSAL: &str = ".tir-cleanup-backup-";

pub(super) fn remove_abandoned(parent: &Path) {
    let Ok(entries) = fs::read_dir(parent) else {
        return;
    };
    for entry in entries.flatten() {
        if staging_name(&entry.file_name())
            && entry.file_type().is_ok_and(|kind| kind.is_dir())
            && let Ok(stage) = Stage::lock(entry.path())
        {
            stage.sweep();
        }
    }
}

fn staging_name(name: &OsStr) -> bool {
    name.to_str()
        .and_then(|name| name.strip_prefix(STAGING))
        .is_some_and(files::is_claim_tag)
}

pub(super) fn private_folder(
    beside: &Path,
    prefix: &str,
) -> io::Result<(PathBuf, library::Folder)> {
    let (path, ()) = files::claim_first_free(
        |tag| beside.with_file_name(format!("{prefix}{tag}")),
        |path| DirBuilder::new().mode(0o700).create(path),
    )?;
    let metadata = fs::symlink_metadata(&path)?;
    if !metadata.is_dir() || metadata.mode() & 0o077 != 0 {
        return Err(io::Error::other(
            "This filesystem cannot keep the backup private. Choose a different folder.",
        ));
    }
    Ok((path, library::Folder::of(&metadata)))
}

pub(super) struct Stage {
    pub(super) path: PathBuf,
    pub(super) folder: library::Folder,
    pub(super) lock: instance::Lock,
}

struct Recorded {
    stage: File,
    record: File,
    metadata: Metadata,
    tree: Tree,
}

impl Stage {
    pub(super) fn lock(path: PathBuf) -> io::Result<Self> {
        let lock = instance::Lock::folder(&path)?;
        let folder = lock.identity()?;
        Ok(Self { path, folder, lock })
    }

    pub(super) fn unmoved(&self) -> bool {
        same_folder(&self.path, self.folder)
    }

    pub(super) fn sweep(&self) {
        if let Ok(Some(recorded)) = self.recorded() {
            self.remove(recorded);
        }
    }

    fn recorded(&self) -> io::Result<Option<Recorded>> {
        let stage = self.lock.share()?;
        if !self.unmoved() || stage.metadata()?.mode() & 0o077 != 0 {
            return Ok(None);
        }
        let inside = pinned(&stage);
        let mut record = files::open_to_check(&inside.join(RECORD))?;
        let metadata = record.metadata()?;
        if !metadata.is_file() || metadata.nlink() != 1 {
            return Ok(None);
        }
        let checkout = open_entry(&inside.join(CHECKOUT))?;
        let tree = checkout_tree(&stage, &checkout)?;
        let expected = evidence(&stage, &metadata, &tree)?;
        if metadata.len() != expected.len() as u64 {
            return Ok(None);
        }
        let mut actual = vec![0; expected.len()];
        record.read_exact(&mut actual)?;
        if actual != expected
            || !Stamp::of(&metadata, ChangeTime::Compared).matches(&record.metadata()?)
        {
            return Ok(None);
        }
        Ok(Some(Recorded {
            stage,
            record,
            metadata,
            tree,
        }))
    }

    fn remove(&self, recorded: Recorded) {
        let Ok(mut cleanup) = Cleanup::new(&self.path) else {
            return;
        };
        files::race(&self.path);
        let inside = pinned(&recorded.stage);
        let record_path = inside.join(RECORD);
        let verified_record = Stamp::of(&recorded.metadata, ChangeTime::Compared);
        cleanup.claim(&self.path, |cleanup, claimed| {
            same_folder(claimed, self.folder)
                && fs::symlink_metadata(&record_path).is_ok_and(|now| verified_record.matches(&now))
                && cleanup.remove(&inside.join(CHECKOUT), &recorded.tree)
                && cleanup.remove_record(&record_path, &recorded.record, &recorded.metadata)
                && fs::remove_dir(claimed).is_ok()
        });
    }
}

pub(super) struct Cleanup {
    path: PathBuf,
    folder: File,
    next: usize,
}

impl Cleanup {
    pub(super) fn new(beside: &Path) -> io::Result<Self> {
        let (path, created) = private_folder(beside, DISPOSAL)?;
        let folder = open_entry(&path)?;
        if library::Folder::of(&folder.metadata()?) != created {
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
            let named = pinned(&self.folder).join(path.file_name().expect("named cleanup entry"));
            let _ = files::rename_noreplace(&claimed, &named);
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
        tree.stamp.matches(&metadata) && self.remove_entry(path, &file, &metadata, &tree.children)
    }

    pub(super) fn remove_record(
        &mut self,
        path: &Path,
        record: &File,
        verified: &Metadata,
    ) -> bool {
        self.remove_entry(path, record, verified, &[])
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
            .is_ok_and(|now| Stamp::of(metadata, ChangeTime::Compared).matches(&now))
        {
            return false;
        }
        self.claim(path, |cleanup, claimed| {
            if !fs::symlink_metadata(claimed)
                .is_ok_and(|now| Stamp::of(metadata, ChangeTime::Ignored).matches(&now))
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
