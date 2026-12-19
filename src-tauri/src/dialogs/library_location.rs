use crate::error::Error;
use crate::library::Library;
use crate::library_move::where_it_is;
use crate::paths::Paths;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use tauri::{State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
pub(crate) struct LibraryLocation(Mutex<Option<PathBuf>>);

const NO_FOLDER: &str = "Tir could not tell which folder holds the library.";

impl LibraryLocation {
    fn chosen(&self) -> MutexGuard<'_, Option<PathBuf>> {
        crate::lock(&self.0)
    }

    pub(crate) fn kept(&self) -> Option<PathBuf> {
        self.chosen().clone()
    }

    fn reopen(&self, root: &Path, shown: impl Fn(&Path) -> String) -> Result<Place, String> {
        *self.chosen() = None;
        let (parent, name) = where_it_is(root).ok_or(NO_FOLDER)?;
        Ok(Place {
            location: shown(parent),
            name: name.to_string_lossy().into_owned(),
        })
    }

    fn choose(
        &self,
        root: &Path,
        pick: impl FnOnce(&Path) -> Result<Option<PathBuf>, String>,
    ) -> Result<Option<PathBuf>, String> {
        let start = match self.kept() {
            Some(kept) => kept,
            None => where_it_is(root).ok_or(NO_FOLDER)?.0.to_path_buf(),
        };
        let picked = pick(&start)?;
        if let Some(picked) = &picked {
            *self.chosen() = Some(picked.clone());
        }
        Ok(picked)
    }
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct Place {
    location: String,
    name: String,
}

#[tauri::command(async)]
pub(crate) fn library_move_place(
    paths: State<'_, Paths>,
    library: State<'_, Library>,
    location: State<'_, LibraryLocation>,
) -> Result<Place, Error> {
    let root = library.handle().root()?;
    location
        .reopen(root, |path| paths.shown(path))
        .map_err(Error::Other)
}

#[tauri::command(async)]
pub(crate) fn choose_library_location(
    window: WebviewWindow,
    paths: State<'_, Paths>,
    library: State<'_, Library>,
    location: State<'_, LibraryLocation>,
) -> Result<Option<String>, Error> {
    let root = library.handle().root()?;
    let picked = location
        .choose(root, |start| pick_folder(&window, start))
        .map_err(Error::Other)?;
    Ok(picked.map(|picked| paths.shown(&picked)))
}

fn pick_folder(window: &WebviewWindow, start: &Path) -> Result<Option<PathBuf>, String> {
    window
        .dialog()
        .file()
        .set_parent(window)
        .set_title("Choose where to move the library")
        .set_directory(start)
        .blocking_pick_folder()
        .map(|picked| picked.into_path().map_err(|error| error.to_string()))
        .transpose()
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIBRARY: &str = "/home/writer/Documents/Tir";

    fn picking(location: &LibraryLocation, answer: Option<&str>) -> (PathBuf, Option<PathBuf>) {
        let mut started = PathBuf::new();
        let picked = location
            .choose(Path::new(LIBRARY), |start| {
                started = start.to_path_buf();
                Ok(answer.map(PathBuf::from))
            })
            .unwrap();
        (started, picked)
    }

    fn reopened(location: &LibraryLocation) -> Place {
        location
            .reopen(Path::new(LIBRARY), |path| {
                format!("shown {}", path.display())
            })
            .unwrap()
    }

    #[test]
    fn the_picker_opens_where_the_library_is_until_a_location_is_chosen() {
        let location = LibraryLocation::default();
        assert_eq!(location.kept(), None);
        let (started, picked) = picking(&location, Some("/home/writer/Work"));
        assert_eq!(started, Path::new("/home/writer/Documents"));
        assert_eq!(picked.as_deref(), Some(Path::new("/home/writer/Work")));
        assert_eq!(
            location.kept().as_deref(),
            Some(Path::new("/home/writer/Work"))
        );
        let (started, _) = picking(&location, Some("/home/writer/Scripts"));
        assert_eq!(started, Path::new("/home/writer/Work"));
    }

    #[test]
    fn cancelling_the_picker_keeps_the_previous_location() {
        let location = LibraryLocation::default();
        assert_eq!(picking(&location, None).1, None);
        assert_eq!(location.kept(), None);
        picking(&location, Some("/home/writer/Work"));
        let (started, picked) = picking(&location, None);
        assert_eq!(started, Path::new("/home/writer/Work"));
        assert_eq!(picked, None);
        assert_eq!(
            location.kept().as_deref(),
            Some(Path::new("/home/writer/Work"))
        );
    }

    #[test]
    fn a_picker_that_fails_keeps_the_previous_location() {
        let location = LibraryLocation::default();
        picking(&location, Some("/home/writer/Work"));
        let failed = location.choose(Path::new(LIBRARY), |_| Err("No folder picker".into()));
        assert_eq!(failed, Err("No folder picker".into()));
        assert_eq!(
            location.kept().as_deref(),
            Some(Path::new("/home/writer/Work"))
        );
    }

    #[test]
    fn opening_the_dialog_again_shows_where_the_library_is_and_forgets_the_chosen_location() {
        let location = LibraryLocation::default();
        assert_eq!(
            reopened(&location),
            Place {
                location: "shown /home/writer/Documents".into(),
                name: "Tir".into(),
            }
        );
        picking(&location, Some("/home/writer/Work"));
        assert_eq!(reopened(&location).location, "shown /home/writer/Documents");
        assert_eq!(location.kept(), None);
        assert_eq!(
            picking(&location, None).0,
            Path::new("/home/writer/Documents")
        );
    }

    #[test]
    fn a_library_with_no_folder_above_it_can_be_neither_shown_nor_moved() {
        let location = LibraryLocation::default();
        picking(&location, Some("/home/writer/Work"));
        assert_eq!(
            location.reopen(Path::new("/"), |path| path.display().to_string()),
            Err(NO_FOLDER.into())
        );
        assert_eq!(location.kept(), None);
        assert_eq!(
            location.choose(Path::new("/"), |_| panic!("picked")),
            Err(NO_FOLDER.into())
        );
    }
}
