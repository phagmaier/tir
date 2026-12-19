use crate::files::{self, Identity};
use crate::git::{self, Git, Repository};
use crate::settings;
use serde::{Deserialize, Serialize};
use std::ffi::OsStr;
use std::fs::{self, Metadata};
use std::io;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const NOTE: &str = "library-move.json";
const FORMAT: &str = "tir-library-move";
const VERSION: u32 = 1;
const NAME_BYTES: usize = 255;

const NOT_A_FOLDER_NAME: &str = "That name can't be given to a folder.";
const SAME_NAME: &str = "The library already has that name.";
const LINKED: &str =
    "The library is reached through a link, and renaming would move the link, not the folder.";
const UNNAMEABLE: &str =
    "The library's path contains a name Tir's settings can't record, so Tir can't move it.";
const SETTINGS_INSIDE: &str =
    "Tir's settings folder is inside the library, so moving the library would move it too.";
const ANOTHER_DRIVE: &str = "That location is on another drive or partition. Tir only renames the \
     library folder; it never copies it.";
const INSIDE_LIBRARY: &str =
    "That location is inside the library, and a folder can't move into itself.";
const INSIDE_SETTINGS: &str =
    "That location is inside Tir's settings folder. Choose a folder outside it.";
const UNNAMEABLE_LOCATION: &str =
    "That location's path contains a name Tir's settings can't record. Choose another folder.";
const ALREADY_THERE: &str = "The library is already there.";
const BRINGING_IN: &str =
    "Tir is still bringing in work from GitHub. Try again once it has finished.";
const COULD_NOT_MOVE: &str = "Tir could not move the library";
const AFTER_RESTART: &str =
    "When Tir restarts it will finish the move, or say what it needs you to do.";
const COULD_NOT_FINISH: &str = "Tir could not finish moving the library";

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Folder {
    inode: u64,
    #[serde(deserialize_with = "Option::deserialize")]
    born: Option<(i64, u32)>,
}

impl Folder {
    pub(crate) fn of(metadata: &Metadata) -> Self {
        Folder {
            inode: metadata.ino(),
            born: born(metadata),
        }
    }
}

fn born(metadata: &Metadata) -> Option<(i64, u32)> {
    let born = metadata.created().ok()?;
    match born.duration_since(UNIX_EPOCH) {
        Ok(after) => Some((i64::try_from(after.as_secs()).ok()?, after.subsec_nanos())),
        Err(before) => {
            let before = before.duration();
            let seconds = -i64::try_from(before.as_secs()).ok()?;
            match before.subsec_nanos() {
                0 => Some((seconds, 0)),
                nanos => Some((seconds - 1, 1_000_000_000 - nanos)),
            }
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Note {
    format: String,
    version: u32,
    from: String,
    to: String,
    folder: Folder,
}

#[derive(Debug)]
pub(crate) enum Unsettled {
    Unreadable {
        note: PathBuf,
        error: io::Error,
    },
    Unfinished {
        note: PathBuf,
        from: PathBuf,
        to: PathBuf,
        why: Why,
    },
}

#[derive(Debug)]
pub(crate) enum Why {
    Both,
    Neither,
    Stranger(PathBuf),
    Unchecked(PathBuf, io::Error),
    NotSaved(io::Error),
    NoteKept(io::Error),
}

enum Found {
    Nothing,
    Moved,
    Other,
}

pub(crate) fn settle(
    settings: &Path,
    resolved: impl Fn() -> Option<PathBuf>,
) -> Result<(), Unsettled> {
    let note = settings.join(NOTE);
    let noted = match read(&note) {
        Ok(Some(noted)) => noted,
        Ok(None) => return Ok(()),
        Err(error) => return Err(Unsettled::Unreadable { note, error }),
    };
    let (from, to) = (Path::new(&noted.from), Path::new(&noted.to));
    let unfinished = |why| Unsettled::Unfinished {
        note: note.clone(),
        from: from.into(),
        to: to.into(),
        why,
    };
    let found = |path: &Path| {
        found(path, noted.folder).map_err(|error| unfinished(Why::Unchecked(path.into(), error)))
    };
    match (found(from)?, found(to)?) {
        (Found::Nothing, Found::Moved) => {
            settings::move_library(settings, &noted.to)
                .map_err(|error| unfinished(Why::NotSaved(error)))?;
        }
        (Found::Moved, Found::Nothing) => {
            let saved = if resolved().as_deref() == Some(to) {
                settings::move_library(settings, &noted.from)
            } else {
                files::sync_dir(settings)
            };
            saved.map_err(|error| unfinished(Why::NotSaved(error)))?;
        }
        (Found::Nothing, Found::Nothing) => return Err(unfinished(Why::Neither)),
        (Found::Other, Found::Nothing) => return Err(unfinished(Why::Stranger(from.into()))),
        (Found::Nothing, Found::Other) => return Err(unfinished(Why::Stranger(to.into()))),
        (Found::Moved | Found::Other, Found::Moved | Found::Other) => {
            return Err(unfinished(Why::Both));
        }
    }
    fs::remove_file(&note).map_err(|error| unfinished(Why::NoteKept(error)))?;
    if let Err(error) = files::sync_dir(settings) {
        eprintln!("Tir could not confirm on disk that the library move is settled: {error}");
    }
    Ok(())
}

fn read(note: &Path) -> io::Result<Option<Note>> {
    let text = match fs::read(note) {
        Ok(text) => text,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    let noted: Note = serde_json::from_slice(&text)?;
    let readable = noted.format == FORMAT
        && noted.version == VERSION
        && [&noted.from, &noted.to]
            .iter()
            .all(|path| Path::new(path).is_absolute());
    if !readable {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "This is not a note this version of Tir can read.",
        ));
    }
    Ok(Some(noted))
}

fn found(path: &Path, moved: Folder) -> io::Result<Found> {
    match fs::symlink_metadata(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Found::Nothing),
        Err(error) => Err(error),
        Ok(metadata) if metadata.is_dir() && Folder::of(&metadata) == moved => Ok(Found::Moved),
        Ok(_) => Ok(Found::Other),
    }
}

pub(crate) struct Mover<'a> {
    pub(crate) settings: &'a Path,
    pub(crate) git: &'a Git,
    pub(crate) resolved: &'a dyn Fn() -> Option<PathBuf>,
    pub(crate) shown: &'a dyn Fn(&Path) -> String,
}

pub(crate) struct Planned {
    from: String,
    to: String,
    name: String,
    held: Identity,
    folder: Folder,
}

impl Planned {
    fn from(&self) -> &Path {
        Path::new(&self.from)
    }

    fn to(&self) -> &Path {
        Path::new(&self.to)
    }
}

#[derive(Debug, PartialEq)]
pub(crate) enum Outcome {
    Moved,
    Explained {
        title: &'static str,
        message: String,
    },
}

type GitState = (Repository, Option<String>);

impl Mover<'_> {
    pub(crate) fn plan(
        &self,
        root: &Path,
        location: Option<&Path>,
        name: &str,
    ) -> Result<Planned, String> {
        let name = name.trim();
        if !is_folder_name(name) {
            return Err(NOT_A_FOLDER_NAME.into());
        }
        let library = fs::symlink_metadata(root).map_err(could_not_check)?;
        if library.file_type().is_symlink() {
            return Err(LINKED.into());
        }
        let (parent, current) = where_it_is(root)
            .ok_or_else(|| could_not_check(io::Error::other("it has no parent folder")))?;
        let location = location.unwrap_or(parent);
        let to = location.join(name);
        if to == root {
            return Err(SAME_NAME.into());
        }
        let Some(from_text) = root.to_str() else {
            return Err(UNNAMEABLE.into());
        };
        let Some(to_text) = to.to_str() else {
            return Err(UNNAMEABLE_LOCATION.into());
        };
        let real_root = root.canonicalize().map_err(could_not_check)?;
        let settings = self.settings.canonicalize().map_err(could_not_check)?;
        if settings.starts_with(&real_root) {
            return Err(SETTINGS_INSIDE.into());
        }
        check_location(location, root, &library, &real_root, &settings)?;
        match crate::sync::look_for_unfinished(root) {
            Ok(false) => {}
            Ok(true) => return Err(BRINGING_IN.into()),
            Err(error) => {
                return Err(format!(
                    "Tir could not check the library for unfinished incoming work ({error})."
                ));
            }
        }
        match files::look_up(&to) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(could_not_check(error)),
            Ok(found) if Identity::of(&found) == Identity::of(&library) => {
                if OsStr::new(name) == current {
                    return Err(ALREADY_THERE.into());
                }
                return Err(format!(
                    "This drive treats “{name}” as the library's current name. Choose a name \
                     that differs by more than capitals."
                ));
            }
            Ok(_) => return Err(taken(name)),
        }
        Ok(Planned {
            from: from_text.into(),
            to: to_text.into(),
            name: name.into(),
            held: Identity::of(&library),
            folder: Folder::of(&library),
        })
    }

    pub(crate) fn carry_out(&self, root: &Path, location: Option<&Path>, name: &str) -> Outcome {
        match self.plan(root, location, name) {
            Ok(planned) => self.move_planned(&planned),
            Err(reason) => self.unmoved(&reason, root),
        }
    }

    fn move_planned(&self, planned: &Planned) -> Outcome {
        let before = match git_state(self.git, planned.from()) {
            Ok(before) => before,
            Err(error) => {
                let reason = format!("Tir could not read the library's git repository ({error}).");
                return self.unmoved(&reason, planned.from());
            }
        };
        if let Err(error) = self.write_note(planned) {
            let reason = format!("Tir could not write its note about the move ({error}).");
            return self.unmoved(&reason, planned.from());
        }
        files::race(planned.to());
        if let Err(error) = files::move_new(planned.from(), planned.to()) {
            let reason = if error.kind() == io::ErrorKind::AlreadyExists {
                taken(&planned.name)
            } else {
                format!("Tir could not rename the library folder ({error}).")
            };
            return self.unmoved_after_note(&reason, planned.from());
        }
        if let Err(reason) = self.check(planned, &before) {
            return self.move_back(planned, &reason);
        }
        match settle(self.settings, self.resolved) {
            Ok(()) => Outcome::Moved,
            Err(Unsettled::Unfinished {
                why: Why::NotSaved(error),
                ..
            }) => {
                let reason = format!(
                    "Tir could not save the library's new place in its settings ({error})."
                );
                self.move_back(planned, &reason)
            }
            Err(unsettled) => explained(
                COULD_NOT_FINISH,
                format!(
                    "The library is now at {}, but Tir {}. {AFTER_RESTART}",
                    (self.shown)(planned.to()),
                    self.unsettled(&unsettled)
                ),
            ),
        }
    }

    fn unsettled(&self, unsettled: &Unsettled) -> String {
        let why = match unsettled {
            Unsettled::Unreadable { error, .. } => {
                return format!("couldn't read back its note about the move ({error})");
            }
            Unsettled::Unfinished { why, from, to, .. } => (why, from, to),
        };
        match why {
            (Why::NoteKept(error), ..) => {
                format!("couldn't remove its note about the move ({error})")
            }
            (Why::NotSaved(error), ..) => format!("couldn't save its settings ({error})"),
            (Why::Both, from, to) => format!(
                "found something at both {} and {}",
                (self.shown)(from),
                (self.shown)(to)
            ),
            (Why::Neither, ..) => "couldn't find it at either place".into(),
            (Why::Stranger(path), ..) => {
                format!("found a different folder at {}", (self.shown)(path))
            }
            (Why::Unchecked(path, error), ..) => {
                format!("couldn't check {} ({error})", (self.shown)(path))
            }
        }
    }

    fn write_note(&self, planned: &Planned) -> io::Result<()> {
        let note = Note {
            format: FORMAT.into(),
            version: VERSION,
            from: planned.from.clone(),
            to: planned.to.clone(),
            folder: planned.folder,
        };
        let mut text = serde_json::to_vec_pretty(&note)?;
        text.push(b'\n');
        let path = self.settings.join(NOTE);
        files::create_new(&path, &text).inspect_err(|error| {
            if error.kind() != io::ErrorKind::AlreadyExists {
                let _ = fs::remove_file(&path);
            }
        })
    }

    fn check(&self, planned: &Planned, before: &GitState) -> Result<(), String> {
        sync_parents(planned.from(), planned.to())
            .map_err(|error| format!("Tir could not confirm the move on disk ({error})."))?;
        let moved = fs::symlink_metadata(planned.to());
        if !moved.is_ok_and(|moved| moved.is_dir() && Identity::of(&moved) == planned.held) {
            return Err(format!(
                "The folder at {} isn't the library Tir moved.",
                (self.shown)(planned.to())
            ));
        }
        match git_state(self.git, planned.to()) {
            Ok(after) if after == *before => Ok(()),
            Ok(_) => Err("Git found a different branch or commit in the moved library.".into()),
            Err(error) => Err(format!(
                "Tir could not read the moved library's git repository ({error})."
            )),
        }
    }

    fn move_back(&self, planned: &Planned, reason: &str) -> Outcome {
        let (from, to) = ((self.shown)(planned.from()), (self.shown)(planned.to()));
        if let Err(error) = files::move_new(planned.to(), planned.from()) {
            return explained(
                COULD_NOT_MOVE,
                format!(
                    "{reason} Tir could not move it back ({error}), so the library is now at \
                     {to}. {AFTER_RESTART}"
                ),
            );
        }
        let settled = sync_parents(planned.to(), planned.from())
            .is_ok()
            .then(|| settle(self.settings, self.resolved).is_ok());
        let message = if settled == Some(true) {
            format!("{reason} Tir moved the library back to {from}, so nothing changed.")
        } else {
            format!(
                "{reason} Tir moved the library back to {from} but couldn't confirm that on disk. \
                 Tir will check where it is when it restarts."
            )
        };
        explained(COULD_NOT_MOVE, message)
    }

    fn unmoved_after_note(&self, reason: &str, from: &Path) -> Outcome {
        let note = self.settings.join(NOTE);
        match fs::remove_file(&note).and_then(|()| files::sync_dir(self.settings)) {
            Ok(()) => self.unmoved(reason, from),
            Err(error) => explained(
                COULD_NOT_MOVE,
                format!(
                    "{reason} Nothing was moved: the library is still at {}. Tir couldn't \
                     remove its note about the move ({error}), so it will check where the \
                     library is when it restarts.",
                    (self.shown)(from)
                ),
            ),
        }
    }

    fn unmoved(&self, reason: &str, from: &Path) -> Outcome {
        explained(
            COULD_NOT_MOVE,
            format!(
                "{reason} Nothing was moved: the library is still at {}.",
                (self.shown)(from)
            ),
        )
    }
}

fn explained(title: &'static str, message: String) -> Outcome {
    Outcome::Explained { title, message }
}

fn is_folder_name(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && name.len() <= NAME_BYTES
        && !name
            .chars()
            .any(|c| matches!(c, '/' | '\\') || c.is_control() || is_direction_mark(c))
}

fn is_direction_mark(c: char) -> bool {
    matches!(
        c,
        '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}'
    )
}

pub(crate) fn where_it_is(root: &Path) -> Option<(&Path, &OsStr)> {
    Some((root.parent()?, root.file_name()?))
}

fn check_location(
    location: &Path,
    root: &Path,
    library: &Metadata,
    real_root: &Path,
    settings: &Path,
) -> Result<(), String> {
    if !location.is_absolute() {
        return Err(could_not_check_location(io::Error::other(
            "it isn't a full path",
        )));
    }
    let found = fs::metadata(location).map_err(could_not_check_location)?;
    if !found.is_dir() {
        return Err(could_not_check_location(
            io::ErrorKind::NotADirectory.into(),
        ));
    }
    if files::drive(location, &found) != files::drive(root, library) {
        return Err(ANOTHER_DRIVE.into());
    }
    let location = location.canonicalize().map_err(could_not_check_location)?;
    if location.starts_with(real_root) {
        return Err(INSIDE_LIBRARY.into());
    }
    if location != settings && location.starts_with(settings) {
        return Err(INSIDE_SETTINGS.into());
    }
    Ok(())
}

fn taken(name: &str) -> String {
    format!("Something in that folder is already called “{name}”.")
}

fn could_not_check(error: io::Error) -> String {
    format!("Tir could not check the folder the library is in ({error}).")
}

fn could_not_check_location(error: io::Error) -> String {
    format!("Tir could not check that location ({error}).")
}

fn sync_parents(from: &Path, to: &Path) -> io::Result<()> {
    let parent = |path: &'_ Path| path.parent().map(Path::to_path_buf).unwrap_or_default();
    let (from, to) = (parent(from), parent(to));
    files::sync_dir(&to)?;
    if from != to {
        files::sync_dir(&from)?;
    }
    Ok(())
}

fn git_state(git: &Git, root: &Path) -> Result<GitState, git::Error> {
    let repository = git.repository(root)?;
    let head = match repository {
        Repository::None => None,
        _ => git.head(root)?,
    };
    Ok((repository, head))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::instance::Refused;
    use crate::paths::Paths;
    use crate::test_support::{
        TempDir, failing_syncs, folding_case, library_in, on_another_drive, racing, recorded,
        refusing_renames, snapshot, wrapped,
    };
    use serde_json::{Value, json};
    use std::ffi::OsString;
    use std::os::unix::ffi::OsStringExt;
    use std::os::unix::fs::{PermissionsExt, symlink};

    const SETTINGS: &str = "{\"format\": \"tir-settings\", \"version\": 1, \"zoom\": 1.25, \
        \"project\": \"Salt Line\", \"places\": [\
        {\"project\": \"salt\", \"draft\": \"first\", \"element\": 3}, \
        {\"library\": \"/elsewhere\", \"project\": \"tide\", \"draft\": \"first\", \"element\": 1}, \
        {\"library\": null, \"project\": \"salt\", \"draft\": \"second\", \"element\": 7}]}\n";

    struct Moved {
        dir: TempDir,
        from: PathBuf,
        to: PathBuf,
        note: PathBuf,
    }

    impl Moved {
        fn by_hand() -> Self {
            let dir = TempDir::new();
            let from = library_in(&dir.0);
            fs::write(dir.0.join("settings.json"), SETTINGS).unwrap();
            let to = dir.0.join("Scripts");
            let folder = Folder::of(&fs::metadata(&from).unwrap());
            fs::rename(&from, &to).unwrap();
            let note = note_move(&dir.0, &from, &to, folder);
            Moved {
                dir,
                from,
                to,
                note,
            }
        }

        fn launch(&self) -> Result<PathBuf, Refused> {
            let (library, _instance) = Paths::trial(&self.dir).open()?;
            Ok(library.handle().root().unwrap().to_path_buf())
        }

        fn settings(&self) -> Value {
            serde_json::from_slice(&fs::read(self.dir.0.join("settings.json")).unwrap()).unwrap()
        }

        fn finished(&self) -> Value {
            self.settled_at(&self.to)
        }

        fn settled_at(&self, library: &Path) -> Value {
            let to = library.to_str().unwrap();
            json!({
                "format": "tir-settings",
                "version": 1,
                "zoom": 1.25,
                "project": "Salt Line",
                "library": to,
                "places": [
                    {"library": to, "project": "salt", "draft": "first", "element": 3},
                    {"library": "/elsewhere", "project": "tide", "draft": "first", "element": 1},
                    {"library": to, "project": "salt", "draft": "second", "element": 7},
                ],
            })
        }

        fn refused(&self) -> Unsettled {
            match self.launch() {
                Err(Refused::Move(unsettled)) => unsettled,
                other => panic!("expected a refusal, got {other:?}"),
            }
        }
    }

    fn note_move(settings: &Path, from: &Path, to: &Path, folder: Folder) -> PathBuf {
        let note = settings.join(NOTE);
        let noted = json!({
            "format": FORMAT,
            "version": VERSION,
            "from": from,
            "to": to,
            "folder": folder,
        });
        fs::write(&note, serde_json::to_vec_pretty(&noted).unwrap()).unwrap();
        note
    }

    fn unfinished(unsettled: Unsettled) -> (PathBuf, PathBuf, PathBuf, Why) {
        match unsettled {
            Unsettled::Unfinished {
                note,
                from,
                to,
                why,
            } => (note, from, to, why),
            Unsettled::Unreadable { error, .. } => panic!("the note was readable: {error}"),
        }
    }

    #[test]
    fn a_move_that_reached_the_new_path_finishes_at_launch_keeping_places_and_project() {
        let moved = Moved::by_hand();
        let library = snapshot(&moved.to);
        assert_eq!(moved.launch().unwrap(), moved.to);
        assert_eq!(moved.settings(), moved.finished());
        assert!(!moved.note.exists());
        assert!(!moved.from.exists());
        assert_eq!(snapshot(&moved.to), library);
    }

    #[test]
    fn the_note_names_the_folder_without_its_device_and_by_its_birth_where_known() {
        let moved = Moved::by_hand();
        let noted: Value = serde_json::from_slice(&fs::read(&moved.note).unwrap()).unwrap();
        let folder = fs::metadata(&moved.to).unwrap();
        assert_eq!(noted["folder"]["inode"], json!(folder.ino()));
        let born = &noted["folder"]["born"];
        assert_eq!(born.is_null(), folder.created().is_err());
        assert_eq!(
            noted["folder"]
                .as_object()
                .unwrap()
                .keys()
                .collect::<Vec<_>>(),
            ["born", "inode"]
        );
    }

    #[test]
    fn a_settings_write_that_fails_before_publishing_is_finished_by_the_next_launch() {
        let moved = Moved::by_hand();
        let settings = fs::metadata(&moved.dir.0).unwrap().permissions();
        fs::set_permissions(&moved.dir.0, fs::Permissions::from_mode(0o500)).unwrap();
        let refused = moved.refused();
        fs::set_permissions(&moved.dir.0, settings).unwrap();
        assert!(matches!(unfinished(refused).3, Why::NotSaved(_)));
        assert_eq!(
            fs::read_to_string(moved.dir.0.join("settings.json")).unwrap(),
            SETTINGS
        );
        assert!(moved.note.exists());
        assert_eq!(moved.launch().unwrap(), moved.to);
        assert_eq!(moved.settings(), moved.finished());
        assert!(!moved.note.exists());
    }

    #[test]
    fn a_settings_write_not_confirmed_on_disk_keeps_the_note_and_the_next_launch_keeps_the_places()
    {
        let moved = Moved::by_hand();
        let settings = moved.dir.0.clone();
        let refused = failing_syncs(move |dir| dir == settings, || moved.refused());
        assert!(matches!(unfinished(refused).3, Why::NotSaved(_)));
        assert_eq!(moved.settings(), moved.finished());
        assert!(moved.note.exists());
        assert_eq!(moved.launch().unwrap(), moved.to);
        assert_eq!(moved.settings(), moved.finished());
        assert!(!moved.note.exists());
    }

    #[test]
    fn a_launch_stopped_after_saving_the_setting_is_finished_the_same_way() {
        let moved = Moved::by_hand();
        settings::move_library(&moved.dir.0, moved.to.to_str().unwrap()).unwrap();
        assert!(moved.note.exists());
        assert_eq!(moved.launch().unwrap(), moved.to);
        assert_eq!(moved.settings(), moved.finished());
        assert!(!moved.note.exists());
    }

    #[test]
    fn a_move_that_never_happened_leaves_the_settings_byte_for_byte() {
        let moved = Moved::by_hand();
        fs::rename(&moved.to, &moved.from).unwrap();
        assert_eq!(moved.launch().unwrap(), moved.from);
        assert_eq!(
            fs::read_to_string(moved.dir.0.join("settings.json")).unwrap(),
            SETTINGS
        );
        assert!(!moved.note.exists());
        assert!(!moved.to.exists());
    }

    #[test]
    fn a_library_put_back_after_its_new_place_was_saved_opens_where_it_is() {
        let moved = Moved::by_hand();
        let settings = moved.dir.0.clone();
        let refused = failing_syncs(move |dir| dir == settings, || moved.refused());
        assert!(matches!(unfinished(refused).3, Why::NotSaved(_)));
        fs::rename(&moved.to, &moved.from).unwrap();
        assert_eq!(moved.launch().unwrap(), moved.from);
        assert_eq!(moved.settings(), moved.settled_at(&moved.from));
        assert!(!moved.note.exists());
        assert!(!moved.to.exists());
    }

    #[test]
    fn a_library_put_back_keeps_the_note_until_its_place_is_saved() {
        let moved = Moved::by_hand();
        settings::move_library(&moved.dir.0, moved.to.to_str().unwrap()).unwrap();
        fs::rename(&moved.to, &moved.from).unwrap();
        let settings = moved.dir.0.clone();
        let refused = failing_syncs(move |dir| dir == settings, || moved.refused());
        assert!(matches!(unfinished(refused).3, Why::NotSaved(_)));
        assert!(moved.note.exists());
        assert!(!moved.to.exists());
        assert_eq!(moved.launch().unwrap(), moved.from);
        assert_eq!(moved.settings(), moved.settled_at(&moved.from));
    }

    fn refuses_keeping_everything(moved: &Moved) -> Unsettled {
        let before = snapshot(&moved.dir.0);
        let refused = moved.refused();
        assert_eq!(snapshot(&moved.dir.0), before);
        refused
    }

    #[test]
    fn a_library_at_neither_path_is_not_replaced_by_an_empty_one() {
        let moved = Moved::by_hand();
        let elsewhere = moved.dir.0.join("Elsewhere");
        fs::rename(&moved.to, &elsewhere).unwrap();
        let (note, from, to, why) = unfinished(refuses_keeping_everything(&moved));
        assert_eq!(
            (note, from, to),
            (moved.note.clone(), moved.from.clone(), moved.to.clone())
        );
        assert!(matches!(why, Why::Neither));
        assert!(!moved.from.exists() && !moved.to.exists());
    }

    #[test]
    fn a_library_at_neither_path_creates_no_default_library_either() {
        let dir = TempDir::new();
        let paths = Paths::at_home(&dir.0);
        let settings = dir.0.join(".config/tir");
        fs::create_dir_all(&settings).unwrap();
        let from = dir.0.join("Screenplays");
        fs::create_dir(&from).unwrap();
        let folder = Folder::of(&fs::metadata(&from).unwrap());
        fs::remove_dir(&from).unwrap();
        note_move(&settings, &from, &dir.0.join("Scripts"), folder);
        assert!(matches!(
            paths.open(),
            Err(Refused::Move(Unsettled::Unfinished {
                why: Why::Neither,
                ..
            }))
        ));
        assert_eq!(dir.names(), [".config"]);
    }

    #[test]
    fn something_at_both_paths_is_refused() {
        let moved = Moved::by_hand();
        fs::create_dir(&moved.from).unwrap();
        assert!(matches!(
            unfinished(refuses_keeping_everything(&moved)).3,
            Why::Both
        ));
    }

    #[test]
    fn a_folder_at_the_new_path_that_is_not_the_one_moved_is_refused() {
        let moved = Moved::by_hand();
        let original = moved.dir.0.join("Original");
        fs::rename(&moved.to, &original).unwrap();
        for stranger in [
            |to: &Path, _: &Path| fs::create_dir(to).unwrap(),
            |to: &Path, _: &Path| fs::write(to, "").unwrap(),
            |to: &Path, original: &Path| symlink(original, to).unwrap(),
        ] {
            stranger(&moved.to, &original);
            let (.., why) = unfinished(refuses_keeping_everything(&moved));
            assert!(
                matches!(&why, Why::Stranger(path) if *path == moved.to),
                "{why:?}"
            );
            assert!(!moved.from.exists());
            fs::remove_dir(&moved.to)
                .or_else(|_| fs::remove_file(&moved.to))
                .unwrap();
        }
    }

    #[test]
    fn a_folder_at_the_old_path_that_is_not_the_one_moved_is_refused() {
        let moved = Moved::by_hand();
        fs::rename(&moved.to, moved.dir.0.join("Original")).unwrap();
        fs::create_dir(&moved.from).unwrap();
        let (.., why) = unfinished(refuses_keeping_everything(&moved));
        assert!(matches!(&why, Why::Stranger(path) if *path == moved.from));
        assert!(!moved.to.exists());
    }

    #[test]
    fn a_path_tir_cannot_check_is_refused() {
        let moved = Moved::by_hand();
        let parent = moved.dir.0.join("Locked");
        fs::create_dir(&parent).unwrap();
        let hidden = parent.join("Scripts");
        fs::rename(&moved.to, &hidden).unwrap();
        let folder = Folder::of(&fs::metadata(&hidden).unwrap());
        note_move(&moved.dir.0, &moved.from, &hidden, folder);
        fs::set_permissions(&parent, fs::Permissions::from_mode(0o000)).unwrap();
        let refused = moved.refused();
        fs::set_permissions(&parent, fs::Permissions::from_mode(0o755)).unwrap();
        let (.., why) = unfinished(refused);
        assert!(
            matches!(&why, Why::Unchecked(path, _) if *path == hidden),
            "{why:?}"
        );
        assert!(moved.note.exists());
    }

    #[test]
    fn a_note_tir_cannot_read_is_refused_without_opening_a_library() {
        let moved = Moved::by_hand();
        let from = moved.from.to_str().unwrap();
        let to = moved.to.to_str().unwrap();
        let folder = json!({"inode": 1, "born": null});
        for note in [
            "{\"format\": \"tir-library-move\"".to_owned(),
            json!({"format": "tir-settings", "version": 1, "from": from, "to": to, "folder": folder}).to_string(),
            json!({"format": FORMAT, "version": 2, "from": from, "to": to, "folder": folder}).to_string(),
            json!({"format": FORMAT, "version": 1, "from": "Screenplays", "to": to, "folder": folder}).to_string(),
            json!({"format": FORMAT, "version": 1, "from": from, "to": to}).to_string(),
            json!({"format": FORMAT, "version": 1, "from": from, "to": to, "folder": folder, "more": 1}).to_string(),
            json!({"format": FORMAT, "version": 1, "from": from, "to": to, "folder": {"inode": 1}}).to_string(),
            json!({"format": FORMAT, "version": 1, "from": from, "to": to, "folder": {"inode": 1, "born": null, "device": 5}}).to_string(),
        ] {
            fs::write(&moved.note, &note).unwrap();
            match refuses_keeping_everything(&moved) {
                Unsettled::Unreadable { note: path, .. } => assert_eq!(path, moved.note),
                other => panic!("{note}: {other:?}"),
            }
        }
        fs::remove_file(&moved.note).unwrap();
        fs::create_dir(&moved.note).unwrap();
        assert!(matches!(
            refuses_keeping_everything(&moved),
            Unsettled::Unreadable { .. }
        ));
        assert!(!moved.from.exists());
    }

    struct Renaming {
        dir: TempDir,
        settings: PathBuf,
        git: Git,
        from: PathBuf,
        to: PathBuf,
    }

    impl Renaming {
        fn in_its_settings_folder() -> Self {
            let dir = TempDir::new();
            let settings = dir.0.clone();
            Self::with_settings(dir, settings)
        }

        fn with_settings_elsewhere() -> Self {
            let dir = TempDir::new();
            let settings = dir.0.join("config");
            fs::create_dir(&settings).unwrap();
            Self::with_settings(dir, settings)
        }

        fn with_settings(dir: TempDir, settings: PathBuf) -> Self {
            let (git, from) = recorded(&dir);
            fs::write(settings.join("settings.json"), SETTINGS).unwrap();
            let to = dir.0.join("Scripts");
            Renaming {
                dir,
                settings,
                git,
                from,
                to,
            }
        }

        fn mover<T>(&self, git: &Git, run: impl FnOnce(&Mover) -> T) -> T {
            let default = self.from.clone();
            let settings = self.settings.clone();
            let resolved = move || {
                Some(settings::configured_library(&settings).map_or(default.clone(), PathBuf::from))
            };
            let shown = |path: &Path| path.display().to_string();
            run(&Mover {
                settings: &self.settings,
                git,
                resolved: &resolved,
                shown: &shown,
            })
        }

        fn plan(&self, name: &str) -> Result<(), String> {
            self.plan_in(None, name)
        }

        fn plan_in(&self, location: Option<&Path>, name: &str) -> Result<(), String> {
            self.mover(&self.git, |mover| {
                mover.plan(&self.from, location, name).map(drop)
            })
        }

        fn move_into(&self, location: &Path, name: &str) -> Outcome {
            self.mover(&self.git, |mover| {
                mover.carry_out(&self.from, Some(location), name)
            })
        }

        fn rename(&self) -> Outcome {
            self.rename_with(&self.git)
        }

        fn rename_with(&self, git: &Git) -> Outcome {
            self.mover(git, |mover| mover.carry_out(&self.from, None, "Scripts"))
        }

        fn settings_text(&self) -> String {
            fs::read_to_string(self.settings.join("settings.json")).unwrap()
        }

        fn settings(&self) -> Value {
            serde_json::from_str(&self.settings_text()).unwrap()
        }

        fn note(&self) -> PathBuf {
            self.settings.join(NOTE)
        }

        fn library(&self) -> Vec<(PathBuf, Vec<u8>)> {
            held(if self.to.exists() {
                &self.to
            } else {
                &self.from
            })
        }

        fn git_state(&self, root: &Path) -> GitState {
            git_state(&self.git, root).unwrap()
        }
    }

    fn held(root: &Path) -> Vec<(PathBuf, Vec<u8>)> {
        snapshot(root)
            .into_iter()
            .map(|(path, bytes)| (path.strip_prefix(root).unwrap().to_path_buf(), bytes))
            .collect()
    }

    fn explanation(outcome: Outcome) -> (&'static str, String) {
        match outcome {
            Outcome::Explained { title, message } => (title, message),
            Outcome::Moved => panic!("the library moved"),
        }
    }

    #[test]
    fn a_rename_moves_the_library_whole_and_saves_its_new_place_keeping_places_and_project() {
        let renaming = Renaming::in_its_settings_folder();
        let library = renaming.library();
        let git = renaming.git_state(&renaming.from);
        assert_eq!(renaming.rename(), Outcome::Moved);
        assert!(!renaming.from.exists());
        assert_eq!(renaming.library(), library);
        assert_eq!(renaming.git_state(&renaming.to), git);
        assert!(!renaming.note().exists());
        let to = renaming.to.to_str().unwrap();
        let settings = renaming.settings();
        assert_eq!(settings["library"], json!(to));
        assert_eq!(settings["project"], json!("Salt Line"));
        assert_eq!(settings["zoom"], json!(1.25));
        assert_eq!(settings["places"][0]["library"], json!(to));
        assert_eq!(settings["places"][1]["library"], json!("/elsewhere"));
        assert_eq!(settings["places"][2]["library"], json!(to));
    }

    #[test]
    fn each_name_a_folder_cannot_have_is_refused() {
        let renaming = Renaming::in_its_settings_folder();
        let long = "x".repeat(256);
        for name in [
            "",
            "   ",
            ".Scripts",
            "Sc/ripts",
            "Sc\\ripts",
            "Sc\0ripts",
            "Sc\u{7}ripts",
            "Sc\u{202E}ripts",
            "Sc\u{2066}ripts",
            "Sc\u{200F}ripts",
            &long,
        ] {
            assert_eq!(
                renaming.plan(name),
                Err(NOT_A_FOLDER_NAME.into()),
                "{name:?}"
            );
        }
        assert_eq!(renaming.plan(&"x".repeat(255)), Ok(()));
        assert_eq!(renaming.plan("  Scripts  "), Ok(()));
        assert_eq!(renaming.plan(" Screenplays "), Err(SAME_NAME.into()));
    }

    #[test]
    fn a_name_already_taken_is_refused_in_any_spelling_the_volume_treats_as_the_same() {
        let renaming = Renaming::in_its_settings_folder();
        let taken = Err("Something in that folder is already called “Scripts”.".to_owned());
        fs::write(&renaming.to, "").unwrap();
        assert_eq!(renaming.plan("Scripts"), taken);
        fs::remove_file(&renaming.to).unwrap();
        symlink(&renaming.from, &renaming.to).unwrap();
        assert_eq!(renaming.plan("Scripts"), taken);
        fs::remove_file(&renaming.to).unwrap();
        let other = renaming.dir.0.join("scripts");
        fs::create_dir(&other).unwrap();
        let to = renaming.to.clone();
        let folds = move |from: &Path, alias: &Path| from == other && alias == to;
        assert_eq!(folding_case(folds, || renaming.plan("Scripts")), taken);
        assert_eq!(renaming.plan("Scripts"), Ok(()));
    }

    #[test]
    fn a_rename_that_changes_only_capitals_is_refused_on_a_volume_that_ignores_them() {
        let renaming = Renaming::in_its_settings_folder();
        let (from, lower) = (renaming.from.clone(), renaming.dir.0.join("screenplays"));
        let folds = {
            let lower = lower.clone();
            move |stored: &Path, alias: &Path| stored == from && alias == lower
        };
        let refused = folding_case(folds, || renaming.plan("screenplays")).unwrap_err();
        assert!(refused.contains("more than capitals"), "{refused}");
        assert_eq!(renaming.plan("screenplays"), Ok(()));
    }

    #[test]
    fn a_library_still_bringing_in_work_or_reached_through_a_link_or_holding_the_settings_is_refused()
     {
        let renaming = Renaming::in_its_settings_folder();
        let journal = renaming.from.join(".git/tir-forward.json");
        fs::write(&journal, "{}").unwrap();
        assert_eq!(renaming.plan("Scripts"), Err(BRINGING_IN.into()));
        fs::remove_file(&journal).unwrap();

        let linked = renaming.dir.0.join("Linked");
        symlink(&renaming.from, &linked).unwrap();
        let through_the_link = renaming.mover(&renaming.git, |mover| {
            mover.plan(&linked, None, "Scripts").map(drop)
        });
        assert_eq!(through_the_link, Err(LINKED.into()));

        let inside = Renaming::with_settings_elsewhere();
        let settings = inside.from.join(".config");
        fs::create_dir(&settings).unwrap();
        let resolved = || None;
        let shown = |path: &Path| path.display().to_string();
        let mover = Mover {
            settings: &settings,
            git: &inside.git,
            resolved: &resolved,
            shown: &shown,
        };
        assert_eq!(
            mover.plan(&inside.from, None, "Scripts").map(drop),
            Err(SETTINGS_INSIDE.into())
        );
    }

    #[test]
    fn a_move_into_another_folder_takes_the_library_whole_and_saves_its_new_place() {
        let renaming = Renaming::with_settings_elsewhere();
        let library = renaming.library();
        let git = renaming.git_state(&renaming.from);
        let location = renaming.dir.0.join("Work in progress");
        fs::create_dir(&location).unwrap();
        let to = location.join("Scripts");
        assert_eq!(renaming.move_into(&location, " Scripts "), Outcome::Moved);
        assert!(!renaming.from.exists());
        assert_eq!(held(&to), library);
        assert_eq!(renaming.git_state(&to), git);
        assert!(!renaming.note().exists());
        let to = to.to_str().unwrap();
        let settings = renaming.settings();
        assert_eq!(settings["library"], json!(to));
        assert_eq!(settings["project"], json!("Salt Line"));
        assert_eq!(settings["zoom"], json!(1.25));
        assert_eq!(settings["places"][0]["library"], json!(to));
        assert_eq!(settings["places"][1]["library"], json!("/elsewhere"));
        assert_eq!(settings["places"][2]["library"], json!(to));
    }

    #[test]
    fn a_move_keeps_the_name_when_only_the_location_changes() {
        let renaming = Renaming::with_settings_elsewhere();
        let location = renaming.dir.0.join("Work in progress");
        fs::create_dir(&location).unwrap();
        assert_eq!(renaming.move_into(&location, "Screenplays"), Outcome::Moved);
        assert!(location.join("Screenplays/Salt Line").is_dir());
        assert!(!renaming.from.exists());
    }

    fn refuses_changing_nothing(renaming: &Renaming, location: &Path, reason: &str) {
        let before = snapshot(&renaming.dir.0);
        assert_eq!(
            renaming.plan_in(Some(location), "Scripts"),
            Err(reason.into()),
            "{}",
            location.display()
        );
        let (title, message) = explanation(renaming.move_into(location, "Scripts"));
        assert_eq!(title, COULD_NOT_MOVE);
        assert!(message.starts_with(reason), "{message}");
        assert!(message.contains("Nothing was moved"), "{message}");
        assert_eq!(snapshot(&renaming.dir.0), before);
        assert!(!renaming.note().exists());
    }

    #[test]
    fn a_name_already_taken_in_the_chosen_location_is_refused() {
        let renaming = Renaming::with_settings_elsewhere();
        let location = renaming.dir.0.join("Work in progress");
        fs::create_dir_all(location.join("Scripts")).unwrap();
        refuses_changing_nothing(
            &renaming,
            &location,
            "Something in that folder is already called “Scripts”.",
        );
    }

    #[test]
    fn a_location_on_another_drive_is_refused_before_and_just_before_moving() {
        let renaming = Renaming::with_settings_elsewhere();
        let location = renaming.dir.0.join("On a stick");
        fs::create_dir(&location).unwrap();
        let elsewhere = location.clone();
        on_another_drive(
            move |path| path == elsewhere,
            || refuses_changing_nothing(&renaming, &location, ANOTHER_DRIVE),
        );
        assert_eq!(renaming.plan_in(Some(&location), "Scripts"), Ok(()));
    }

    #[test]
    fn a_library_that_is_another_drive_mounted_in_its_folder_is_refused_even_a_rename() {
        let renaming = Renaming::with_settings_elsewhere();
        let mounted = renaming.from.clone();
        let parent = renaming.dir.0.clone();
        on_another_drive(
            move |path| path == mounted,
            || refuses_changing_nothing(&renaming, &parent, ANOTHER_DRIVE),
        );
    }

    #[test]
    fn a_location_inside_the_library_is_refused() {
        let renaming = Renaming::with_settings_elsewhere();
        for location in [renaming.from.clone(), renaming.from.join("Salt Line")] {
            refuses_changing_nothing(&renaming, &location, INSIDE_LIBRARY);
        }
        let linked = renaming.dir.0.join("Linked");
        symlink(renaming.from.join("Salt Line"), &linked).unwrap();
        refuses_changing_nothing(&renaming, &linked, INSIDE_LIBRARY);
    }

    #[test]
    fn a_location_inside_the_settings_folder_is_refused_but_the_settings_folder_itself_is_not() {
        let renaming = Renaming::with_settings_elsewhere();
        let inside = renaming.settings.join("Kept");
        fs::create_dir(&inside).unwrap();
        refuses_changing_nothing(&renaming, &inside, INSIDE_SETTINGS);
        assert_eq!(
            renaming.plan_in(Some(&renaming.settings), "Scripts"),
            Ok(())
        );
    }

    #[test]
    fn a_location_tir_cannot_name_or_check_is_refused() {
        let renaming = Renaming::with_settings_elsewhere();
        let unnameable = renaming.dir.0.join(OsString::from_vec(b"Caf\xe9".to_vec()));
        fs::create_dir(&unnameable).unwrap();
        refuses_changing_nothing(&renaming, &unnameable, UNNAMEABLE_LOCATION);

        let missing = renaming.dir.0.join("Gone");
        let refused = renaming.plan_in(Some(&missing), "Scripts").unwrap_err();
        assert!(
            refused.starts_with("Tir could not check that location"),
            "{refused}"
        );
        let file = renaming.dir.0.join("notes.txt");
        fs::write(&file, "").unwrap();
        let refused = renaming.plan_in(Some(&file), "Scripts").unwrap_err();
        assert!(
            refused.starts_with("Tir could not check that location"),
            "{refused}"
        );
        let refused = renaming
            .plan_in(Some(Path::new("Documents")), "Scripts")
            .unwrap_err();
        assert!(
            refused.starts_with("Tir could not check that location"),
            "{refused}"
        );
    }

    #[test]
    fn a_library_whose_own_path_tir_cannot_name_is_refused() {
        let dir = TempDir::new();
        let settings = dir.0.join("config");
        fs::create_dir(&settings).unwrap();
        let (git, recorded) = recorded(&dir);
        let from = dir.0.join(OsString::from_vec(b"Scr\xe9enplays".to_vec()));
        fs::rename(&recorded, &from).unwrap();
        let resolved = || None;
        let shown = |path: &Path| path.display().to_string();
        let mover = Mover {
            settings: &settings,
            git: &git,
            resolved: &resolved,
            shown: &shown,
        };
        let before = snapshot(&dir.0);
        assert_eq!(
            mover.plan(&from, None, "Scripts").map(drop),
            Err(UNNAMEABLE.into())
        );
        let (_, message) = explanation(mover.carry_out(&from, None, "Scripts"));
        assert!(message.starts_with(UNNAMEABLE), "{message}");
        assert_eq!(snapshot(&dir.0), before);
    }

    #[test]
    fn a_location_that_reaches_the_library_s_own_folder_another_way_is_where_it_already_is() {
        let renaming = Renaming::with_settings_elsewhere();
        let alias = renaming.dir.0.join("Alias");
        symlink(&renaming.dir.0, &alias).unwrap();
        assert_eq!(
            renaming.plan_in(Some(&alias), "Screenplays"),
            Err(ALREADY_THERE.into())
        );
        assert_eq!(renaming.plan_in(Some(&alias), "Scripts"), Ok(()));
    }

    #[test]
    fn a_name_taken_between_confirming_and_moving_is_refused_at_the_rename_with_the_library_in_place()
     {
        let renaming = Renaming::in_its_settings_folder();
        let library = renaming.library();
        let to = renaming.to.clone();
        let racer = move |path: &Path| {
            if path == to {
                fs::create_dir(&to).unwrap();
            }
        };
        let (title, message) = explanation(racing(racer, || renaming.rename()));
        assert_eq!(title, COULD_NOT_MOVE);
        assert!(
            message.starts_with("Something in that folder is already called “Scripts”."),
            "{message}"
        );
        assert!(message.contains("Nothing was moved"), "{message}");
        assert_eq!(held(&renaming.from), library);
        assert_eq!(fs::read_dir(&renaming.to).unwrap().count(), 0);
        assert_eq!(renaming.settings_text(), SETTINGS);
        assert!(!renaming.note().exists());
    }

    #[test]
    fn a_check_that_fails_after_the_rename_moves_the_folder_back_and_changes_no_setting() {
        let renaming = Renaming::in_its_settings_folder();
        let library = renaming.library();
        let unreadable_once_moved = wrapped(
            &renaming.dir,
            "case \"$PWD\" in */Scripts) echo 'fatal: unreadable' >&2; exit 128;; esac",
        );
        let (title, message) = explanation(renaming.rename_with(&unreadable_once_moved));
        assert_eq!(title, COULD_NOT_MOVE);
        assert!(message.contains("moved the library back"), "{message}");
        assert!(!renaming.to.exists());
        assert_eq!(held(&renaming.from), library);
        assert_eq!(renaming.settings_text(), SETTINGS);
        assert!(!renaming.note().exists());
    }

    #[test]
    fn a_move_not_confirmed_on_disk_is_moved_back_and_changes_no_setting() {
        let renaming = Renaming::in_its_settings_folder();
        let (parent, to) = (renaming.dir.0.clone(), renaming.to.clone());
        let mut failed = false;
        let once_moved =
            move |dir: &Path| dir == parent && to.exists() && !std::mem::replace(&mut failed, true);
        let (_, message) = explanation(failing_syncs(once_moved, || renaming.rename()));
        assert!(
            message.starts_with("Tir could not confirm the move on disk"),
            "{message}"
        );
        assert!(message.contains("moved the library back"), "{message}");
        assert!(renaming.from.is_dir() && !renaming.to.exists());
        assert_eq!(renaming.settings_text(), SETTINGS);
        assert!(!renaming.note().exists());
    }

    #[test]
    fn a_new_place_not_confirmed_in_the_settings_is_moved_back_and_the_settings_name_the_old_one() {
        let renaming = Renaming::with_settings_elsewhere();
        let (settings, to) = (renaming.settings.clone(), renaming.to.clone());
        let while_moved = move |dir: &Path| dir == settings && to.exists();
        let (_, message) = explanation(failing_syncs(while_moved, || renaming.rename()));
        assert!(message.starts_with("Tir could not save"), "{message}");
        assert!(message.contains("moved the library back"), "{message}");
        assert!(renaming.from.is_dir() && !renaming.to.exists());
        let from = renaming.from.to_str().unwrap();
        let settings = renaming.settings();
        assert_eq!(settings["library"], json!(from));
        assert_eq!(settings["places"][0]["library"], json!(from));
        assert_eq!(settings["project"], json!("Salt Line"));
        assert!(!renaming.note().exists());
    }

    #[test]
    fn something_reappearing_at_the_old_path_keeps_the_note_and_names_both_places() {
        let renaming = Renaming::in_its_settings_folder();
        let library = renaming.library();
        let settings = renaming.settings_text();
        let recreating_the_old_path = wrapped(
            &renaming.dir,
            &format!(
                "case \"$PWD\" in */Scripts) mkdir -p '{}';; esac",
                renaming.from.display()
            ),
        );
        let (title, message) = explanation(renaming.rename_with(&recreating_the_old_path));
        assert_eq!(title, COULD_NOT_FINISH);
        assert_eq!(
            message,
            format!(
                "The library is now at {to}, but Tir found something at both {from} and {to}. \
                 {AFTER_RESTART}",
                from = renaming.from.display(),
                to = renaming.to.display()
            )
        );
        assert!(renaming.note().exists());
        assert_eq!(held(&renaming.to), library);
        assert_eq!(renaming.settings_text(), settings);
        assert!(Paths::trial(&renaming.dir).open().is_err());
    }

    #[test]
    fn a_failed_move_back_keeps_the_note_names_where_the_library_is_and_launch_finishes_the_move() {
        let renaming = Renaming::in_its_settings_folder();
        let library = renaming.library();
        let unreadable_once_moved = wrapped(
            &renaming.dir,
            "case \"$PWD\" in */Scripts) echo 'fatal: unreadable' >&2; exit 128;; esac",
        );
        let from = renaming.from.clone();
        let (_, message) = explanation(refusing_renames(
            move |_, to| to == from,
            || renaming.rename_with(&unreadable_once_moved),
        ));
        assert!(
            message.contains(&format!(
                "so the library is now at {}",
                renaming.to.display()
            )),
            "{message}"
        );
        assert!(renaming.note().exists());
        assert!(!renaming.from.exists());
        assert_eq!(held(&renaming.to), library);
        let (opened, _instance) = Paths::trial(&renaming.dir).open().unwrap();
        assert_eq!(opened.handle().root().unwrap(), renaming.to);
        assert_eq!(
            renaming.settings()["library"],
            json!(renaming.to.to_str().unwrap())
        );
        assert!(!renaming.note().exists());
    }

    #[test]
    fn no_note_settles_nothing() {
        let dir = TempDir::new();
        fs::write(dir.0.join("settings.json"), SETTINGS).unwrap();
        settle(&dir.0, || None).unwrap();
        assert_eq!(dir.names(), ["settings.json"]);
    }
}
