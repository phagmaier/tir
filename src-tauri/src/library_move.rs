use crate::files;
use crate::settings;
use serde::{Deserialize, Serialize};
use std::fs::{self, Metadata};
use std::io;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const NOTE: &str = "library-move.json";
const FORMAT: &str = "tir-library-move";
const VERSION: u32 = 1;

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

#[derive(Deserialize)]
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::instance::Refused;
    use crate::paths::Paths;
    use crate::test_support::{TempDir, failing_syncs, library_in, snapshot};
    use serde_json::{Value, json};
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

    #[test]
    fn no_note_settles_nothing() {
        let dir = TempDir::new();
        fs::write(dir.0.join("settings.json"), SETTINGS).unwrap();
        settle(&dir.0, || None).unwrap();
        assert_eq!(dir.names(), ["settings.json"]);
    }
}
