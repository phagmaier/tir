use std::ffi::CString;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) struct Identity {
    device: u64,
    inode: u64,
}

impl Identity {
    pub(crate) fn of(metadata: &fs::Metadata) -> Self {
        Identity {
            device: metadata.dev(),
            inode: metadata.ino(),
        }
    }
}

pub(crate) fn replace(path: &Path, bytes: &[u8]) -> io::Result<()> {
    replace_with(path, |file| file.write_all(bytes))
}

fn replace_with(path: &Path, write: impl FnOnce(&mut File) -> io::Result<()>) -> io::Result<()> {
    publish_with(path, write)?;
    sync_parent(path)
}

pub(crate) fn replace_checked<E: From<io::Error>>(
    path: &Path,
    bytes: &[u8],
    check: impl FnOnce() -> Result<(), E>,
) -> Result<(), E> {
    write_temporary(
        path,
        |file| file.write_all(bytes),
        |temporary, _| -> Result<(), E> {
            check()?;
            Ok(fs::rename(temporary, path)?)
        },
    )?;
    Ok(sync_parent(path)?)
}

pub(crate) fn replace_if<E: From<io::Error>>(
    path: &Path,
    bytes: &[u8],
    holds: impl Fn(&[u8]) -> bool,
    changed: impl Fn() -> E,
) -> Result<(), E> {
    publish_if(path, bytes, holds, changed)?;
    Ok(sync_parent(path)?)
}

pub(crate) fn publish_if<E: From<io::Error>>(
    path: &Path,
    bytes: &[u8],
    holds: impl Fn(&[u8]) -> bool,
    changed: impl Fn() -> E,
) -> Result<(), E> {
    let (temporary, mut file) = create_temporary(path)?;
    let checked = file
        .write_all(bytes)
        .and_then(|()| file.sync_all())
        .map_err(E::from)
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
        Err(error) if rename_flag_unsupported(&error) => {
            return Ok(fs::rename(&temporary, path).inspect_err(|_| {
                let _ = fs::remove_file(&temporary);
            })?);
        }
        Err(error) => {
            let _ = fs::remove_file(&temporary);
            return Err(match error.kind() {
                io::ErrorKind::NotFound => changed(),
                _ => error.into(),
            });
        }
    }
    let displaced = temporary;
    if known_held(&displaced, &holds) {
        let _ = fs::remove_file(&displaced);
        return Ok(());
    }
    if let Err(error) = rename_exchange(&displaced, path) {
        return Err(io::Error::new(
            error.kind(),
            format!(
                "“{}” changed on disk while Tir was writing it, and Tir could not put that \
                 version back: it is kept as “{}” ({error})",
                shown_name(path),
                shown_name(&displaced)
            ),
        )
        .into());
    }
    remove_own_temporary(&displaced, &file);
    Err(changed())
}

pub(crate) fn held(path: &Path, holds: impl Fn(&[u8]) -> bool) -> io::Result<bool> {
    let mut file = match open_to_check(path) {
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

pub(crate) fn known_held(path: &Path, holds: impl Fn(&[u8]) -> bool) -> bool {
    matches!(held(path, holds), Ok(true))
}

pub(crate) fn open_to_check(path: &Path) -> io::Result<File> {
    OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
}

pub(crate) fn create_private(path: &Path) -> io::Result<File> {
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)
}

pub(crate) fn shown_name(path: &Path) -> String {
    path.file_name()
        .unwrap_or(path.as_os_str())
        .to_string_lossy()
        .into_owned()
}

pub(crate) fn publish(path: &Path, bytes: &[u8]) -> io::Result<()> {
    publish_with(path, |file| file.write_all(bytes))
}

pub(crate) fn publish_with(
    path: &Path,
    write: impl FnOnce(&mut File) -> io::Result<()>,
) -> io::Result<()> {
    write_temporary(path, write, |temporary, _| fs::rename(temporary, path))
}

pub(crate) fn create_new(path: &Path, bytes: &[u8]) -> io::Result<()> {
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

fn publish_new(temporary: &Path, path: &Path) -> io::Result<()> {
    rename_noreplace_or(temporary, path, || {
        hard_link(temporary, path).map_err(|error| match error.raw_os_error() {
            Some(libc::ENOSYS | libc::EOPNOTSUPP | libc::EPERM) => io::Error::new(
                io::ErrorKind::Unsupported,
                format!(
                    "this folder does not allow atomic export without replacing existing files \
                     ({error})"
                ),
            ),
            _ => error,
        })?;
        fs::remove_file(temporary)
    })
}

pub(crate) fn move_new(from: &Path, to: &Path) -> io::Result<()> {
    rename_noreplace_or(from, to, || {
        if fs::symlink_metadata(from)?.is_dir() {
            rename_over_claimed_folder(from, to)
        } else {
            rename_if_free(from, to)
        }
    })
}

pub(crate) fn set_aside(file: &Path) -> io::Result<PathBuf> {
    claim_temporary(file, |aside| move_new(file, aside)).map(|(aside, ())| aside)
}

fn rename_noreplace_or(
    from: &Path,
    to: &Path,
    unsupported: impl FnOnce() -> io::Result<()>,
) -> io::Result<()> {
    match rename_noreplace(from, to) {
        Err(error) if rename_flag_unsupported(&error) => unsupported(),
        result => result,
    }
}

fn rename_over_claimed_folder(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir(to)?;
    fs::rename(from, to).inspect_err(|_| {
        let _ = fs::remove_dir(to);
    })
}

fn rename_if_free(from: &Path, to: &Path) -> io::Result<()> {
    match fs::symlink_metadata(to) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => fs::rename(from, to),
        Ok(_) => Err(io::ErrorKind::AlreadyExists.into()),
        Err(error) => Err(error),
    }
}

pub(crate) trait Volume {
    fn renameat2(from: &Path, to: &Path, flags: libc::c_uint) -> io::Result<()>;

    fn look_up(path: &Path) -> io::Result<fs::Metadata>;

    fn hard_link(from: &Path, to: &Path) -> io::Result<()>;

    fn sync_dir(dir: &Path) -> io::Result<()>;

    fn spelling_alias(from: &Path, to: &Path) -> io::Result<bool>;

    fn race(_path: &Path) {}

    fn drive(_path: &Path, metadata: &fs::Metadata) -> u64 {
        metadata.dev()
    }

    fn between_writes() -> io::Result<()> {
        Ok(())
    }
}

pub(crate) struct Disk;

impl Volume for Disk {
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

    fn look_up(path: &Path) -> io::Result<fs::Metadata> {
        fs::symlink_metadata(path)
    }

    fn hard_link(from: &Path, to: &Path) -> io::Result<()> {
        fs::hard_link(from, to)
    }

    fn sync_dir(dir: &Path) -> io::Result<()> {
        File::open(dir)?.sync_all()
    }

    fn spelling_alias(from: &Path, to: &Path) -> io::Result<bool> {
        let target = match fs::symlink_metadata(to) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
            result => result?,
        };
        let source = match fs::symlink_metadata(from) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
            result => result?,
        };
        if !(source.is_file() || source.is_dir()) || Identity::of(&source) != Identity::of(&target)
        {
            return Ok(false);
        }
        let parent = from.parent().expect("rename within a directory");
        let mut found_source = false;
        for entry in fs::read_dir(parent)? {
            let name = entry?.file_name();
            if Some(name.as_os_str()) == to.file_name() {
                return Ok(false);
            }
            found_source |= Some(name.as_os_str()) == from.file_name();
        }
        Ok(found_source)
    }
}

#[cfg(not(test))]
type ActiveVolume = Disk;
#[cfg(test)]
type ActiveVolume = crate::test_support::SimulatedVolume;

pub(crate) fn race(path: &Path) {
    ActiveVolume::race(path);
}

pub(crate) fn between_writes() -> io::Result<()> {
    ActiveVolume::between_writes()
}

pub(crate) fn rename_noreplace(from: &Path, to: &Path) -> io::Result<()> {
    ActiveVolume::renameat2(from, to, libc::RENAME_NOREPLACE)
}

pub(crate) fn rename_exchange(a: &Path, b: &Path) -> io::Result<()> {
    ActiveVolume::renameat2(a, b, libc::RENAME_EXCHANGE)
}

pub(crate) fn look_up(path: &Path) -> io::Result<fs::Metadata> {
    ActiveVolume::look_up(path)
}

fn hard_link(from: &Path, to: &Path) -> io::Result<()> {
    ActiveVolume::hard_link(from, to)
}

fn rename_flag_unsupported(error: &io::Error) -> bool {
    matches!(
        error.raw_os_error(),
        Some(libc::ENOSYS | libc::EINVAL | libc::EOPNOTSUPP)
    )
}

fn sync_parent(path: &Path) -> io::Result<()> {
    match path.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => sync_dir(parent),
        _ => sync_dir(Path::new(".")),
    }
}

pub(crate) fn sync_dir(dir: &Path) -> io::Result<()> {
    ActiveVolume::sync_dir(dir)
}

pub(crate) fn spelling_alias(from: &Path, to: &Path) -> io::Result<bool> {
    ActiveVolume::spelling_alias(from, to)
}

pub(crate) fn drive(path: &Path, metadata: &fs::Metadata) -> u64 {
    ActiveVolume::drive(path, metadata)
}

fn write_temporary<E: From<io::Error>>(
    path: &Path,
    write: impl FnOnce(&mut File) -> io::Result<()>,
    publish: impl FnOnce(&Path, &File) -> Result<(), E>,
) -> Result<(), E> {
    let (temporary, mut file) = create_temporary(path)?;
    let written = write(&mut file)
        .and_then(|()| file.sync_all())
        .map_err(E::from)
        .and_then(|()| publish(&temporary, &file));
    if let Err(error) = written {
        remove_own_temporary(&temporary, &file);
        return Err(error);
    }
    Ok(())
}

fn is_open_file(path: &Path, file: &File) -> io::Result<bool> {
    Ok(Identity::of(&fs::symlink_metadata(path)?) == Identity::of(&file.metadata()?))
}

fn remove_own_temporary(path: &Path, file: &File) {
    if matches!(is_open_file(path, file), Ok(true)) {
        let _ = fs::remove_file(path);
    }
}

fn create_temporary(path: &Path) -> io::Result<(PathBuf, File)> {
    claim_temporary(path, create_private)
}

fn claim_temporary<T>(
    path: &Path,
    claim: impl FnMut(&Path) -> io::Result<T>,
) -> io::Result<(PathBuf, T)> {
    let name = path
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no file name"))?;
    claim_first_free(
        |tag| {
            let mut temporary = name.to_owned();
            temporary.push(format!(".{tag}.tmp"));
            path.with_file_name(temporary)
        },
        claim,
    )
}

pub(crate) fn temporary_target(name: &str) -> Option<&str> {
    let (target, tag) = name.strip_suffix(".tmp")?.rsplit_once('.')?;
    is_claim_tag(tag).then_some(target)
}

pub(crate) fn is_claim_tag(tag: &str) -> bool {
    let number = |part: &str| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit());
    tag.split_once('-')
        .is_some_and(|(pid, n)| number(pid) && number(n))
}

pub(crate) fn claim_first_free<T>(
    named: impl Fn(&str) -> PathBuf,
    mut claim: impl FnMut(&Path) -> io::Result<T>,
) -> io::Result<(PathBuf, T)> {
    let pid = std::process::id();
    for n in 0..=u32::MAX {
        let path = named(&format!("{pid}-{n}"));
        match claim(&path) {
            Ok(claimed) => return Ok((path, claimed)),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(io::ErrorKind::AlreadyExists, "no free name"))
}

pub(crate) fn read_text(path: &Path) -> io::Result<String> {
    String::from_utf8(fs::read(path)?)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "not UTF-8 text"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{
        TempDir, pull, racing, refusing_renames, without_exchange, without_hard_links,
        without_noreplace,
    };

    fn refused() -> io::Error {
        io::Error::other("changed")
    }

    fn pull_theirs(path: &Path) {
        pull(path, "theirs\n");
    }

    #[test]
    fn replaces_only_what_it_checked() {
        let dir = TempDir::new();
        let path = dir.0.join("draft.tir");
        fs::write(&path, b"seen\n").unwrap();
        replace_if(&path, b"saved\n", |held| held == b"seen\n", refused).unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"saved\n");
        pull_theirs(&path);
        let changed_before_the_check =
            replace_if(&path, b"again\n", |held| held == b"saved\n", refused);
        assert_eq!(changed_before_the_check.unwrap_err().to_string(), "changed");
        assert_eq!(fs::read(&path).unwrap(), b"theirs\n");
        fs::remove_file(&path).unwrap();
        let gone = replace_if(&path, b"again\n", |_| true, refused);
        assert!(gone.is_err());
        std::os::unix::fs::symlink(dir.0.join("elsewhere"), &path).unwrap();
        let linked = replace_if(&path, b"again\n", |_| true, refused);
        assert!(linked.is_err());
        assert!(fs::symlink_metadata(&path).unwrap().is_symlink());
        assert_eq!(dir.names(), ["draft.tir"]);
    }

    #[test]
    fn swaps_back_a_file_another_program_put_there_after_the_check() {
        let dir = TempDir::new();
        let path = dir.0.join("draft.tir");
        fs::write(&path, b"seen\n").unwrap();
        let error = racing(pull_theirs, || {
            replace_if(&path, b"saved\n", |held| held == b"seen\n", refused)
        });
        assert_eq!(error.unwrap_err().to_string(), "changed");
        assert_eq!(fs::read(&path).unwrap(), b"theirs\n");
        assert_eq!(dir.names(), ["draft.tir"]);
        let accepted_in_its_place = racing(
            |path| fs::write(path, b"theirs\n").unwrap(),
            || replace_if(&path, b"saved\n", |held| held == b"theirs\n", refused),
        );
        accepted_in_its_place.unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"saved\n");
        assert_eq!(dir.names(), ["draft.tir"]);
    }

    #[test]
    fn keeps_a_file_it_cannot_swap_back_under_the_name_its_error_gives() {
        let dir = TempDir::new();
        let path = dir.0.join("draft.tir");
        fs::write(&path, b"seen\n").unwrap();
        let mut renames = 0;
        let refuses_the_swap_back = move |_: &Path, _: &Path| {
            renames += 1;
            renames == 2
        };
        let error = refusing_renames(refuses_the_swap_back, || {
            racing(pull_theirs, || {
                replace_if(&path, b"saved\n", |held| held == b"seen\n", refused)
            })
        })
        .unwrap_err();
        let kept = format!("draft.tir.{}-0.tmp", std::process::id());
        assert_eq!(
            error.to_string(),
            format!(
                "“draft.tir” changed on disk while Tir was writing it, and Tir could not put \
                 that version back: it is kept as “{kept}” (Permission denied (os error 13))"
            )
        );
        assert_eq!(fs::read(dir.0.join(&kept)).unwrap(), b"theirs\n");
        assert_eq!(fs::read(&path).unwrap(), b"saved\n");
        assert_eq!(dir.names(), ["draft.tir", &kept]);
    }

    #[test]
    fn without_exchange_only_the_moment_after_the_check_is_unguarded() {
        let dir = TempDir::new();
        let path = dir.0.join("draft.tir");
        fs::write(&path, b"seen\n").unwrap();
        without_exchange(|| {
            pull_theirs(&path);
            let error = replace_if(&path, b"saved\n", |held| held == b"seen\n", refused);
            assert_eq!(error.unwrap_err().to_string(), "changed");
            assert_eq!(fs::read(&path).unwrap(), b"theirs\n");
            replace_if(&path, b"saved\n", |held| held == b"theirs\n", refused).unwrap();
            assert_eq!(fs::read(&path).unwrap(), b"saved\n");
            let replaced_unseen = racing(pull_theirs, || {
                replace_if(&path, b"again\n", |held| held == b"saved\n", refused)
            });
            replaced_unseen.unwrap();
            assert_eq!(fs::read(&path).unwrap(), b"again\n");
        });
        assert_eq!(dir.names(), ["draft.tir"]);
    }

    fn long_draft_text(words: &str) -> String {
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
        let first = long_draft_text("The gate is locked.");
        replace(&path, first.as_bytes()).unwrap();
        assert_eq!(read_text(&path).unwrap(), first);
        let second = long_draft_text("The gate stands open.");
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
        let old = long_draft_text("The gate is locked.");
        replace(&path, old.as_bytes()).unwrap();
        let new = long_draft_text("The gate stands open.");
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
        let folder_in_the_way = dir.0.join("draft.tir");
        fs::create_dir(&folder_in_the_way).unwrap();
        assert!(replace(&folder_in_the_way, b"{}\n").is_err());
        assert!(folder_in_the_way.is_dir());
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
    fn a_temporary_file_is_named_for_its_file_this_process_and_the_first_free_number() {
        let dir = TempDir::new();
        let path = dir.0.join("Salt Line.tir");
        let pid = std::process::id();
        let taken = format!("Salt Line.tir.{pid}-0.tmp");
        fs::write(dir.0.join(&taken), b"").unwrap();
        let temporary = format!("Salt Line.tir.{pid}-1.tmp");
        replace_with(&path, |file| {
            assert_eq!(dir.names(), [taken.clone(), temporary.clone()]);
            file.write_all(b"saved\n")
        })
        .unwrap();
        assert_eq!(temporary_target(&temporary), Some("Salt Line.tir"));
    }

    #[test]
    fn a_file_set_aside_takes_a_write_s_temporary_name_with_the_first_free_number() {
        let dir = TempDir::new();
        let pid = std::process::id();
        let file = dir.0.join("First Draft.tir");
        fs::write(&file, b"draft\n").unwrap();
        let taken = format!("First Draft.tir.{pid}-0.tmp");
        fs::write(dir.0.join(&taken), b"theirs\n").unwrap();
        let aside = set_aside(&file).unwrap();
        let name = format!("First Draft.tir.{pid}-1.tmp");
        assert_eq!(aside, dir.0.join(&name));
        assert_eq!(temporary_target(&name), Some("First Draft.tir"));
        assert_eq!(fs::read(&aside).unwrap(), b"draft\n");
        assert_eq!(dir.names(), [taken, name]);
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
        let windows_1252 = b"INT. HARBOUR - NIGHT\n\nTom\xe1s waits.\n";
        fs::write(&path, windows_1252).unwrap();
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

    #[test]
    fn a_file_removed_after_the_check_is_refused_as_changed() {
        let dir = TempDir::new();
        let path = dir.0.join("draft.tir");
        fs::write(&path, b"seen\n").unwrap();
        let error = racing(
            |path| fs::remove_file(path).unwrap(),
            || replace_if(&path, b"saved\n", |held| held == b"seen\n", refused),
        );
        assert_eq!(error.unwrap_err().to_string(), "changed");
        assert!(dir.names().is_empty());
    }

    #[test]
    fn a_failed_check_before_publication_leaves_the_file_and_nothing_beside_it() {
        let dir = TempDir::new();
        let path = dir.0.join("draft.fountain");
        fs::write(&path, b"old\n").unwrap();
        let error = replace_checked(&path, b"new\n", || Err(io::Error::other("draft changed")));
        assert_eq!(error.unwrap_err().to_string(), "draft changed");
        assert_eq!(fs::read(&path).unwrap(), b"old\n");
        assert_eq!(dir.names(), ["draft.fountain"]);
    }

    #[test]
    fn a_fifo_or_folder_holds_nothing_and_a_fifo_is_never_waited_on() {
        let dir = TempDir::new();
        let fifo = dir.0.join("draft.tir");
        let name = CString::new(fifo.as_os_str().as_bytes()).unwrap();
        // SAFETY: The pointer comes from a C string that stays live through the call.
        assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o600) }, 0);
        assert!(!held(&fifo, |_| true).unwrap());
        let folder = dir.0.join("drafts");
        fs::create_dir(&folder).unwrap();
        assert!(!held(&folder, |_| true).unwrap());
    }

    #[test]
    fn export_never_replaces_a_dangling_link() {
        let dir = TempDir::new();
        let path = dir.0.join("Harbour.fountain");
        std::os::unix::fs::symlink(dir.0.join("elsewhere"), &path).unwrap();
        let error = create_new(&path, b"The tide is in.\n").unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert!(fs::symlink_metadata(&path).unwrap().is_symlink());
        assert_eq!(dir.names(), ["Harbour.fountain"]);
    }

    #[test]
    fn without_rename_noreplace_export_publishes_by_hard_link_and_never_replaces() {
        let dir = TempDir::new();
        let path = dir.0.join("Harbour.fountain");
        let export = b"INT. HARBOUR OFFICE - NIGHT\n";
        without_noreplace(|| {
            create_new(&path, export).unwrap();
            let error = create_new(&path, b"The tide is out.\n").unwrap_err();
            assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        });
        assert_eq!(fs::read(&path).unwrap(), export);
        assert_eq!(fs::metadata(&path).unwrap().nlink(), 1);
        assert_eq!(dir.names(), ["Harbour.fountain"]);
    }

    #[test]
    fn export_refuses_a_folder_with_neither_rename_noreplace_nor_hard_links() {
        let dir = TempDir::new();
        let path = dir.0.join("Harbour.fountain");
        let error = without_noreplace(|| {
            without_hard_links(|| create_new(&path, b"INT. HARBOUR OFFICE - NIGHT\n"))
        })
        .unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::Unsupported);
        assert_eq!(
            error.to_string(),
            "this folder does not allow atomic export without replacing existing files \
             (Operation not permitted (os error 1))"
        );
        assert!(dir.names().is_empty());
    }

    #[test]
    fn a_move_never_replaces_an_empty_folder_or_a_link_on_any_volume() {
        for lacks_noreplace in [false, true] {
            let dir = TempDir::new();
            let file = dir.0.join("First Draft.tir");
            let folder = dir.0.join("Salt Line");
            let empty = dir.0.join("empty");
            let link = dir.0.join("link");
            fs::write(&file, b"draft\n").unwrap();
            fs::create_dir(&folder).unwrap();
            fs::create_dir(&empty).unwrap();
            std::os::unix::fs::symlink(dir.0.join("elsewhere"), &link).unwrap();
            let moves = || {
                for from in [&file, &folder] {
                    for to in [&empty, &link] {
                        let error = move_new(from, to).unwrap_err();
                        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
                    }
                }
                move_new(&file, &dir.0.join("Polish.tir")).unwrap();
                move_new(&folder, &dir.0.join("Tide Line")).unwrap();
            };
            if lacks_noreplace {
                without_noreplace(moves);
            } else {
                moves();
            }
            assert_eq!(dir.names(), ["Polish.tir", "Tide Line", "empty", "link"]);
            assert!(fs::symlink_metadata(&link).unwrap().is_symlink());
            assert_eq!(fs::read_dir(&empty).unwrap().count(), 0);
        }
    }

    #[test]
    fn a_failed_folder_move_without_rename_noreplace_leaves_no_folder_behind() {
        let dir = TempDir::new();
        let folder = dir.0.join("Salt Line");
        fs::create_dir(&folder).unwrap();
        let into_itself = without_noreplace(|| move_new(&folder, &folder.join("Tide Line")));
        assert_eq!(into_itself.unwrap_err().raw_os_error(), Some(libc::EINVAL));
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 0);
        assert_eq!(dir.names(), ["Salt Line"]);
    }
}
