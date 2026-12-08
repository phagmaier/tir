//! Reading and writing Tir's files (architecture, "Writing files"): the
//! settings file, the library and exports. A write never leaves a file damaged.

use std::ffi::CString;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};

/// Replaces the file at `path` with `bytes`. They go to a temporary file
/// beside it, new to this write, which is synced and then renamed over the
/// old file, and the directory is synced so the rename itself reaches the
/// disk: the file is always whole, old or new. A write that fails removes
/// its temporary file; an error syncing the directory comes after the
/// rename, with the new file in place.
pub fn replace(path: &Path, bytes: &[u8]) -> io::Result<()> {
    replace_with(path, |file| file.write_all(bytes))
}

/// `replace`, with `write` filling the temporary file.
pub(crate) fn replace_with(
    path: &Path,
    write: impl FnOnce(&mut File) -> io::Result<()>,
) -> io::Result<()> {
    publish_with(path, write)?;
    sync_parent(path)
}

/// Like `replace`, with a check after the temporary file has been synced,
/// just before publication. A failed check leaves the destination alone.
pub(crate) fn replace_checked(
    path: &Path,
    bytes: &[u8],
    check: impl FnOnce() -> io::Result<()>,
) -> io::Result<()> {
    write_temporary(
        path,
        |file| file.write_all(bytes),
        |temporary, _| {
            check()?;
            fs::rename(temporary, path)
        },
    )?;
    sync_parent(path)
}

/// Replaces `path` like `replace`, but only while it is a file of its own
/// whose bytes `holds` accepts; otherwise it stays as it is and the error
/// is `changed()`. The check runs once the new file is synced, just before
/// publication. Where the volume can swap two names in one step
/// (`RENAME_EXCHANGE`), the file swapped out is checked again, and one that
/// another program put there since the check is swapped back; elsewhere a
/// file put there in that moment is replaced unseen.
pub(crate) fn replace_if(
    path: &Path,
    bytes: &[u8],
    holds: impl Fn(&[u8]) -> bool,
    changed: impl Fn() -> io::Error,
) -> io::Result<()> {
    publish_if(path, bytes, holds, changed)?;
    sync_parent(path)
}

/// `replace_if`, leaving the directory sync to the caller. An error means
/// the file at `path` was not replaced, or says where its bytes were kept.
pub(crate) fn publish_if(
    path: &Path,
    bytes: &[u8],
    holds: impl Fn(&[u8]) -> bool,
    changed: impl Fn() -> io::Error,
) -> io::Result<()> {
    let (temporary, mut file) = create_temporary(path)?;
    let checked = file
        .write_all(bytes)
        .and_then(|()| file.sync_all())
        .and_then(|()| match held(path, &holds)? {
            true => Ok(()),
            false => Err(changed()),
        });
    if let Err(error) = checked {
        let _ = fs::remove_file(&temporary);
        return Err(error);
    }
    race(path);
    match rename_exchange(&temporary, path) {
        Ok(()) => {}
        Err(error) if rename_noreplace_unsupported(&error) => {
            return fs::rename(&temporary, path).inspect_err(|_| {
                let _ = fs::remove_file(&temporary);
            });
        }
        Err(error) => {
            let _ = fs::remove_file(&temporary);
            // Gone since the check.
            return Err(match error.kind() {
                io::ErrorKind::NotFound => changed(),
                _ => error,
            });
        }
    }
    // `temporary` names what was at `path`, which goes only if it is what
    // was checked.
    if held(&temporary, &holds).unwrap_or(false) {
        let _ = fs::remove_file(&temporary);
        return Ok(());
    }
    if let Err(error) = rename_exchange(&temporary, path) {
        return Err(io::Error::new(
            error.kind(),
            format!(
                "“{}” changed on disk while Tir was writing it, and Tir could not put that \
                 version back: it is kept as “{}” ({error})",
                name(path),
                name(&temporary)
            ),
        ));
    }
    remove_temporary(&temporary, &file);
    Err(changed())
}

/// Whether `path` is a file of its own whose bytes `holds` accepts. A
/// missing file, a link or anything but a file holds nothing.
pub(crate) fn held(path: &Path, holds: impl Fn(&[u8]) -> bool) -> io::Result<bool> {
    let mut file = match OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
    {
        Ok(file) => file,
        Err(error)
            if error.kind() == io::ErrorKind::NotFound
                || error.raw_os_error() == Some(libc::ELOOP) =>
        {
            return Ok(false);
        }
        Err(error) => return Err(error),
    };
    if !file.metadata()?.is_file() {
        return Ok(false);
    }
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes)?;
    Ok(holds(&bytes))
}

fn name(path: &Path) -> String {
    path.file_name()
        .unwrap_or(path.as_os_str())
        .to_string_lossy()
        .into_owned()
}

/// Replaces `path` like `replace`, but leaves the directory sync to the
/// caller. An error means the new file has not been published.
pub(crate) fn publish(path: &Path, bytes: &[u8]) -> io::Result<()> {
    publish_with(path, |file| file.write_all(bytes))
}

/// `publish`, with `write` filling the temporary file.
pub(crate) fn publish_with(
    path: &Path,
    write: impl FnOnce(&mut File) -> io::Result<()>,
) -> io::Result<()> {
    write_temporary(path, write, |temporary, _| fs::rename(temporary, path))
}

/// Publishes a complete new file without replacing even a symlink at `path`.
/// The temporary file is on the same filesystem. A name that appears
/// while it is being written is still protected.
pub fn create_new(path: &Path, bytes: &[u8]) -> io::Result<()> {
    create_new_with(path, |file| file.write_all(bytes))
}

fn create_new_with(path: &Path, write: impl FnOnce(&mut File) -> io::Result<()>) -> io::Result<()> {
    write_temporary(path, write, |temporary, file| {
        if !is_open_file(temporary, file)? {
            return Err(io::Error::other(
                "the temporary export file changed before publication",
            ));
        }
        publish_new(temporary, path)
    })?;
    sync_parent(path)
}

/// Moves an entry without replacing even an empty directory or a symlink.
pub(crate) fn rename_noreplace(temporary: &Path, path: &Path) -> io::Result<()> {
    // RENAME_NOREPLACE rejects an existing destination entry, even a symlink.
    renameat2(temporary, path, libc::RENAME_NOREPLACE)
}

/// Swaps the entries `a` and `b` in one step: each name then holds what the
/// other held. Both must be there.
pub(crate) fn rename_exchange(a: &Path, b: &Path) -> io::Result<()> {
    #[cfg(test)]
    if tests::no_exchange() {
        return Err(io::Error::from_raw_os_error(libc::EINVAL));
    }
    renameat2(a, b, libc::RENAME_EXCHANGE)
}

fn renameat2(from: &Path, to: &Path, flags: libc::c_uint) -> io::Result<()> {
    let from = CString::new(from.as_os_str().as_bytes())?;
    let to = CString::new(to.as_os_str().as_bytes())?;
    // SAFETY: Both pointers come from C strings that stay live through the call.
    let result = unsafe {
        libc::renameat2(
            libc::AT_FDCWD,
            from.as_ptr(),
            libc::AT_FDCWD,
            to.as_ptr(),
            flags,
        )
    };
    if result == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

pub(crate) fn rename_noreplace_unsupported(error: &io::Error) -> bool {
    // Linux can report EINVAL for a filesystem that lacks a rename flag.
    matches!(
        error.raw_os_error(),
        Some(libc::ENOSYS | libc::EINVAL | libc::EOPNOTSUPP)
    )
}

fn publish_new(temporary: &Path, path: &Path) -> io::Result<()> {
    match rename_noreplace(temporary, path) {
        Err(error) if rename_noreplace_unsupported(&error) => {}
        result => return result,
    }
    // A hard link preserves the no-replace guarantee on these volumes.
    fs::hard_link(temporary, path).map_err(|error| match error.raw_os_error() {
        Some(libc::ENOSYS | libc::EOPNOTSUPP | libc::EPERM) => io::Error::new(
            io::ErrorKind::Unsupported,
            format!(
                "this folder does not allow atomic export without replacing existing files; \
                 choose a different folder ({error})"
            ),
        ),
        _ => error,
    })?;
    fs::remove_file(temporary)
}

fn sync_parent(path: &Path) -> io::Result<()> {
    match path.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => sync_dir(parent),
        _ => sync_dir(Path::new(".")),
    }
}

fn write_temporary(
    path: &Path,
    write: impl FnOnce(&mut File) -> io::Result<()>,
    publish: impl FnOnce(&Path, &File) -> io::Result<()>,
) -> io::Result<()> {
    let (temporary, mut file) = create_temporary(path)?;
    let written = write(&mut file)
        .and_then(|()| file.sync_all())
        .and_then(|()| publish(&temporary, &file));
    if let Err(error) = written {
        // Leave nothing of this write beside the destination.
        remove_temporary(&temporary, &file);
        return Err(error);
    }
    Ok(())
}

fn is_open_file(path: &Path, file: &File) -> io::Result<bool> {
    let entry = fs::symlink_metadata(path)?;
    let open = file.metadata()?;
    Ok((entry.dev(), entry.ino()) == (open.dev(), open.ino()))
}

fn remove_temporary(path: &Path, file: &File) {
    // Do not remove something else that was put at our old temporary name.
    if is_open_file(path, file).unwrap_or(false) {
        let _ = fs::remove_file(path);
    }
}

/// Where a test lets another program change `path`: in the moment after
/// Tir last checked it and before the step that commits Tir's change to
/// it (`tests::racing`). Nothing happens outside tests.
pub(crate) fn race(path: &Path) {
    #[cfg(test)]
    tests::race(path);
    #[cfg(not(test))]
    let _ = path;
}

/// Syncs the directory `dir`, so that a file made, renamed or removed in it
/// stays so after a crash.
pub fn sync_dir(dir: &Path) -> io::Result<()> {
    File::open(dir)?.sync_all()
}

/// Creates `NAME.<pid>-<n>.tmp` beside `path`, with the first `n` free.
/// Requests mode `0600`; filesystems without Unix modes use their mount
/// permissions. A temporary file Tir did not make is never opened,
/// replaced or removed.
fn create_temporary(path: &Path) -> io::Result<(PathBuf, File)> {
    let name = path
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no file name"))?;
    let pid = std::process::id();
    for n in 0..=u32::MAX {
        let mut temporary = name.to_owned();
        temporary.push(format!(".{pid}-{n}.tmp"));
        let temporary = path.with_file_name(temporary);
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&temporary)
        {
            Ok(file) => return Ok((temporary, file)),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "no free temporary file name",
    ))
}

/// The file's text. Bytes that are not UTF-8 are refused, as
/// `io::ErrorKind::InvalidData`, rather than replaced: a draft or script
/// read with replacement characters would be saved with them.
pub fn read_text(path: &Path) -> io::Result<String> {
    String::from_utf8(fs::read(path)?)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "not UTF-8 text"))
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// A new directory under the system's temporary directory, removed on drop.
    pub struct TempDir(pub PathBuf);

    impl TempDir {
        pub fn new() -> Self {
            static NEXT: AtomicUsize = AtomicUsize::new(0);
            let n = NEXT.fetch_add(1, Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!("tir-test-{}-{n}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            TempDir(dir)
        }

        pub fn names(&self) -> Vec<String> {
            let mut names: Vec<_> = fs::read_dir(&self.0)
                .unwrap()
                .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                .collect();
            names.sort();
            names
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// Another program's change to a path, made at `race`.
    type Racer = Box<dyn FnMut(&Path)>;

    thread_local! {
        /// What another program does in this test's thread at `race`.
        static RACER: std::cell::RefCell<Option<Racer>> = const { std::cell::RefCell::new(None) };
        /// Whether this test's thread acts as on a volume that cannot swap names.
        static NO_EXCHANGE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    }

    /// Runs `run` with `racer` called at each `race`, with the path Tir is
    /// about to commit a change to, as another program would act then.
    pub fn racing<T>(racer: impl FnMut(&Path) + 'static, run: impl FnOnce() -> T) -> T {
        RACER.set(Some(Box::new(racer)));
        let result = run();
        RACER.set(None);
        result
    }

    pub(super) fn race(path: &Path) {
        // Taken out while it runs, so that its own writes do not race.
        if let Some(mut racer) = RACER.take() {
            racer(path);
            RACER.set(Some(racer));
        }
    }

    /// Runs `run` as on a volume without `RENAME_EXCHANGE`, which refuses
    /// the flag with `EINVAL`.
    pub fn without_exchange<T>(run: impl FnOnce() -> T) -> T {
        NO_EXCHANGE.set(true);
        let result = run();
        NO_EXCHANGE.set(false);
        result
    }

    pub(super) fn no_exchange() -> bool {
        NO_EXCHANGE.get()
    }

    fn refused() -> io::Error {
        io::Error::other("changed")
    }

    /// Another program's new file in place of the old, as `git pull` writes one.
    fn theirs(path: &Path) {
        fs::remove_file(path).unwrap();
        fs::write(path, b"theirs\n").unwrap();
    }

    #[test]
    fn replaces_only_what_it_checked() {
        let dir = TempDir::new();
        let path = dir.0.join("draft.tir");
        fs::write(&path, b"seen\n").unwrap();
        replace_if(&path, b"saved\n", |held| held == b"seen\n", refused).unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"saved\n");
        // Changed before the check: refused, the file as it is.
        theirs(&path);
        let error = replace_if(&path, b"again\n", |held| held == b"saved\n", refused);
        assert_eq!(error.unwrap_err().to_string(), "changed");
        assert_eq!(fs::read(&path).unwrap(), b"theirs\n");
        // Gone, or a link: nothing to check, so nothing written.
        fs::remove_file(&path).unwrap();
        assert!(replace_if(&path, b"again\n", |_| true, refused).is_err());
        std::os::unix::fs::symlink(dir.0.join("elsewhere"), &path).unwrap();
        assert!(replace_if(&path, b"again\n", |_| true, refused).is_err());
        assert!(fs::symlink_metadata(&path).unwrap().is_symlink());
        assert_eq!(dir.names(), ["draft.tir"]);
    }

    #[test]
    fn swaps_back_a_file_another_program_put_there_after_the_check() {
        let dir = TempDir::new();
        let path = dir.0.join("draft.tir");
        fs::write(&path, b"seen\n").unwrap();
        let error = racing(theirs, || {
            replace_if(&path, b"saved\n", |held| held == b"seen\n", refused)
        });
        assert_eq!(error.unwrap_err().to_string(), "changed");
        assert_eq!(fs::read(&path).unwrap(), b"theirs\n");
        assert_eq!(dir.names(), ["draft.tir"]);
        // What it accepts may stand in place of what it checked.
        racing(
            |path| fs::write(path, b"theirs\n").unwrap(),
            || replace_if(&path, b"saved\n", |held| held == b"theirs\n", refused),
        )
        .unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"saved\n");
        assert_eq!(dir.names(), ["draft.tir"]);
    }

    #[test]
    fn without_exchange_only_the_moment_after_the_check_is_unguarded() {
        let dir = TempDir::new();
        let path = dir.0.join("draft.tir");
        fs::write(&path, b"seen\n").unwrap();
        without_exchange(|| {
            theirs(&path);
            let error = replace_if(&path, b"saved\n", |held| held == b"seen\n", refused);
            assert_eq!(error.unwrap_err().to_string(), "changed");
            assert_eq!(fs::read(&path).unwrap(), b"theirs\n");
            replace_if(&path, b"saved\n", |held| held == b"theirs\n", refused).unwrap();
            assert_eq!(fs::read(&path).unwrap(), b"saved\n");
            // The race that remains: a file put there after the check is replaced.
            racing(theirs, || {
                replace_if(&path, b"again\n", |held| held == b"saved\n", refused)
            })
            .unwrap();
            assert_eq!(fs::read(&path).unwrap(), b"again\n");
        });
        assert_eq!(dir.names(), ["draft.tir"]);
    }

    /// A draft file's worth of text, about 200 KB as a 120-page draft is,
    /// with accents, an emoji and the escapes a draft holds.
    fn draft_text(words: &str) -> String {
        let line = format!(
            "    {{\"type\":\"action\",\"text\":\"{words} Tomás, große straße, 🌊, \\u2028 \\\"quoted\\\"\"}},\n"
        );
        format!(
            "{{\n  \"format\": \"tir-draft\",\n  \"elements\": [\n{}  ]\n}}\n",
            line.repeat(2000)
        )
    }

    #[test]
    fn replaces_a_file_and_reads_it_back_identical() {
        let dir = TempDir::new();
        let path = dir.0.join("Salt Line.tir");
        let first = draft_text("The gate is locked.");
        replace(&path, first.as_bytes()).unwrap();
        assert_eq!(read_text(&path).unwrap(), first);
        let second = draft_text("The gate stands open.");
        replace(&path, second.as_bytes()).unwrap();
        assert_eq!(read_text(&path).unwrap(), second);
        assert_eq!(dir.names(), ["Salt Line.tir"]);
    }

    #[test]
    fn replacing_a_private_file_keeps_it_private() {
        use std::os::unix::fs::PermissionsExt;

        let dir = TempDir::new();
        let path = dir.0.join("draft.tir");
        fs::write(&path, b"old\n").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        replace_with(&path, |file| {
            assert_eq!(file.metadata()?.permissions().mode() & 0o077, 0);
            file.write_all(b"new\n")
        })
        .unwrap();
        assert_eq!(fs::metadata(&path).unwrap().permissions().mode() & 0o077, 0);
    }

    #[test]
    fn a_write_that_fails_part_way_leaves_the_old_file_whole() {
        let dir = TempDir::new();
        let path = dir.0.join("draft.tir");
        let old = draft_text("The gate is locked.");
        replace(&path, old.as_bytes()).unwrap();
        let new = draft_text("The gate stands open.");
        let error = replace_with(&path, |file| {
            file.write_all(&new.as_bytes()[..new.len() / 2])?;
            Err(io::Error::other("no space left on device"))
        })
        .unwrap_err();
        assert_eq!(error.to_string(), "no space left on device");
        assert_eq!(read_text(&path).unwrap(), old);
        assert_eq!(dir.names(), ["draft.tir"]);
    }

    #[test]
    fn a_rename_that_fails_leaves_nothing_beside_the_file() {
        let dir = TempDir::new();
        // A directory where the file should go: the rename over it fails.
        let path = dir.0.join("draft.tir");
        fs::create_dir(&path).unwrap();
        assert!(replace(&path, b"{}\n").is_err());
        assert!(path.is_dir());
        assert_eq!(dir.names(), ["draft.tir"]);
    }

    #[test]
    fn a_tmp_file_tir_did_not_make_survives_a_replace() {
        let dir = TempDir::new();
        let path = dir.0.join("draft.tir");
        replace(&path, b"old\n").unwrap();
        let candidate = format!("draft.tir.{}-0.tmp", std::process::id());
        let theirs = dir.0.join(&candidate);
        fs::write(&theirs, b"someone else's notes\n").unwrap();
        replace(&path, b"new\n").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"new\n");
        assert_eq!(fs::read(&theirs).unwrap(), b"someone else's notes\n");
        assert_eq!(dir.names(), ["draft.tir", &candidate]);
    }

    #[test]
    fn export_publication_refuses_a_name_taken_during_the_write() {
        let dir = TempDir::new();
        let path = dir.0.join("Harbour.fountain");
        let export = b"INT. HARBOUR OFFICE - NIGHT\n\nThe tide is in.\n";
        let error = create_new_with(&path, |file| {
            file.write_all(export)?;
            assert!(!path.exists());
            fs::write(&path, b"The tide is out.\n")
        })
        .unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read(&path).unwrap(), b"The tide is out.\n");
        assert_eq!(dir.names(), ["Harbour.fountain"]);

        let new_path = dir.0.join("Harbour - Export.fountain");
        create_new(&new_path, export).unwrap();
        assert_eq!(fs::read(new_path).unwrap(), export);
        assert_eq!(
            dir.names(),
            ["Harbour - Export.fountain", "Harbour.fountain"]
        );
    }

    #[test]
    fn export_refuses_to_publish_something_that_replaced_its_temporary_file() {
        for directory in [false, true] {
            let dir = TempDir::new();
            let path = dir.0.join("Harbour.fountain");
            let moved = dir.0.join("moved");
            let error = create_new_with(&path, |file| {
                file.write_all(b"The ferry is late.\n")?;
                let temporary = dir.0.join(&dir.names()[0]);
                fs::rename(&temporary, &moved)?;
                if directory {
                    fs::create_dir(&temporary)?;
                    fs::write(temporary.join("marker"), b"someone else's file")
                } else {
                    fs::write(temporary, b"someone else's file")
                }
            })
            .unwrap_err();
            assert!(error.to_string().contains("changed before publication"));
            assert!(!path.exists());
            let temporary = dir.0.join(&dir.names()[0]);
            let other = if directory {
                temporary.join("marker")
            } else {
                temporary
            };
            assert_eq!(fs::read(other).unwrap(), b"someone else's file");
            assert_eq!(fs::read(&moved).unwrap(), b"The ferry is late.\n");
        }
    }

    #[test]
    fn export_publication_leaves_no_file_after_a_partial_write() {
        let dir = TempDir::new();
        let path = dir.0.join("Harbour.fountain");
        let error = create_new_with(&path, |file| {
            file.write_all(b"partial export")?;
            Err(io::Error::from_raw_os_error(libc::ENOSPC))
        })
        .unwrap_err();
        assert_eq!(error.raw_os_error(), Some(libc::ENOSPC));
        assert!(dir.names().is_empty());
    }

    #[test]
    fn refuses_text_that_is_not_utf8() {
        let dir = TempDir::new();
        let path = dir.0.join("Salt Line.fountain");
        // "Tomás" as Windows-1252 writes it.
        fs::write(&path, b"INT. HARBOUR - NIGHT\n\nTom\xe1s waits.\n").unwrap();
        assert_eq!(
            read_text(&path).unwrap_err().kind(),
            io::ErrorKind::InvalidData
        );
        fs::write(&path, "\u{feff}Tomás waits.\r\n").unwrap();
        assert_eq!(read_text(&path).unwrap(), "\u{feff}Tomás waits.\r\n");
        assert_eq!(
            read_text(&dir.0.join("missing.fountain"))
                .unwrap_err()
                .kind(),
            io::ErrorKind::NotFound
        );
    }
}
