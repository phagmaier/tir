use super::Library;
use super::draft::Wrote;
use super::project::ManifestChange;
use crate::backup::Backup;
use crate::error::Error;
use crate::git::Git;
use crate::paths::Paths;
use crate::reveal;
use std::fs;
use std::io;
use std::path::Path;
use tauri::ipc::{CommandArg, CommandItem, InvokeError};
use tauri::{AppHandle, Manager, Runtime, State};

pub(super) fn attempt<T>(
    library: &Library,
    command: impl FnOnce(&Path) -> Result<T, Error>,
) -> Result<T, Error> {
    let _one_at_a_time = library.handle.one_at_a_time();
    let root = library.handle.checked_root()?;
    match crate::sync::look_for_unfinished(root) {
        Ok(false) => command(root),
        Ok(true) => Err(Error::Other(
            "Tir must finish bringing in changes before opening or editing this library.".into(),
        )),
        Err(error) => Err(could_not_look(root, &error).into()),
    }
}

fn could_not_look(root: &Path, error: &io::Error) -> io::Error {
    let reason = if fs::symlink_metadata(root.join(".git")).is_err() {
        format!("The library folder could not be read ({error}).")
    } else {
        format!(
            "Tir could not check the library's git repository for unfinished incoming changes \
             ({error})."
        )
    };
    io::Error::new(error.kind(), reason)
}

#[derive(Clone, Copy)]
pub(crate) struct Writes<'r> {
    library: &'r Library,
    backup: &'r Backup,
}

impl<'r, 'de: 'r, R: Runtime> CommandArg<'de, R> for Writes<'r> {
    fn from_command(command: CommandItem<'de, R>) -> Result<Self, InvokeError> {
        let library = State::<Library>::from_command(CommandItem { ..command })?;
        let backup = State::<Backup>::from_command(command)?;
        Ok(Writes {
            library: library.inner(),
            backup: backup.inner(),
        })
    }
}

impl Writes<'_> {
    fn change<T>(&self, command: impl FnOnce(&Path) -> Result<T, Error>) -> Result<T, Error> {
        let result = attempt(self.library, command);
        self.backup.changed();
        result
    }

    fn save(&self, command: impl FnOnce(&Path) -> Result<Wrote, Error>) -> Result<(), Error> {
        let result = attempt(self.library, command);
        if !matches!(result, Ok(Wrote::Nothing) | Err(Error::Changed(_))) {
            self.backup.changed();
        }
        result.map(drop)
    }
}

#[tauri::command(async)]
pub(crate) fn list_library(
    library: State<'_, Library>,
    git: State<'_, Git>,
) -> Result<super::listing::Listing, Error> {
    let (root, mut listing) = attempt(&library, |root| {
        Ok((root.to_owned(), super::listing::list(root)?))
    })?;
    library.date(&root, &git, &mut listing);
    Ok(listing)
}

#[tauri::command(async)]
pub(crate) fn library_place(
    paths: State<'_, Paths>,
    library: State<'_, Library>,
) -> Result<String, Error> {
    let root = library.handle.root()?;
    Ok(paths.shown(root))
}

#[tauri::command(async)]
pub(crate) fn show_library(
    paths: State<'_, Paths>,
    library: State<'_, Library>,
) -> Result<(), Error> {
    show_in_its_folder(&library, &paths, reveal::in_its_folder)
}

fn show_in_its_folder(
    library: &Library,
    paths: &Paths,
    reveal: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<(), Error> {
    let root = library.handle.checked_root()?;
    reveal(root).map_err(|reason| {
        Error::Other(format!(
            "Tir could not open a file manager to show the library {} ({reason}).",
            paths.shown(root)
        ))
    })
}

#[tauri::command(async)]
pub(crate) fn create_project(
    writes: Writes<'_>,
    folder: String,
    project: String,
    draft: String,
    text: String,
    copy: String,
) -> Result<Option<String>, Error> {
    writes.change(|root| {
        let warning =
            super::project::create_project(root, &folder, &project, &draft, &text, &copy)?;
        writes.library.saw(&folder, &draft, &text);
        Ok(warning)
    })
}

#[tauri::command(async)]
pub(crate) fn write_project(
    writes: Writes<'_>,
    folder: String,
    was: String,
    project: String,
) -> Result<(), Error> {
    let change = ManifestChange {
        was: &was,
        now: &project,
    };
    writes.change(|root| super::project::write_project(root, &folder, change))
}

#[tauri::command(async)]
pub(crate) fn rename_project(
    writes: Writes<'_>,
    folder: String,
    to: String,
    was: String,
    project: String,
) -> Result<super::project::ProjectRename, Error> {
    let change = ManifestChange {
        was: &was,
        now: &project,
    };
    writes.change(|root| {
        let renamed = super::project::rename_project(root, &folder, &to, change)?;
        if folder != renamed.folder {
            writes.library.moved_project(&folder, Some(&renamed.folder));
        }
        Ok(renamed)
    })
}

#[tauri::command(async)]
pub(crate) fn delete_project(
    writes: Writes<'_>,
    folder: String,
    version: String,
) -> Result<(), Error> {
    writes.change(|root| {
        super::project::delete_project(root, &folder, &version)?;
        writes.library.moved_project(&folder, None);
        Ok(())
    })
}

#[tauri::command(async)]
pub(crate) fn create_draft(
    writes: Writes<'_>,
    folder: String,
    draft: String,
    text: String,
    copy: String,
    was: String,
    project: String,
) -> Result<(), Error> {
    let change = ManifestChange {
        was: &was,
        now: &project,
    };
    writes.change(|root| {
        super::draft::create_draft(root, &folder, &draft, &text, &copy, change)?;
        writes.library.saw(&folder, &draft, &text);
        Ok(())
    })
}

#[tauri::command(async)]
pub(crate) fn read_draft(
    library: State<'_, Library>,
    folder: String,
    draft: String,
) -> Result<String, Error> {
    attempt(&library, |root| {
        super::draft::read_draft(root, &folder, &draft)
    })
}

#[tauri::command(async)]
pub(crate) fn open_draft(
    library: State<'_, Library>,
    folder: String,
    draft: String,
) -> Result<String, Error> {
    attempt(&library, |root| {
        let text = super::draft::read_draft(root, &folder, &draft)?;
        library.saw(&folder, &draft, &text);
        Ok(text)
    })
}

#[tauri::command(async)]
pub(crate) fn write_draft(
    writes: Writes<'_>,
    folder: String,
    draft: String,
    text: String,
    copy: String,
) -> Result<(), Error> {
    writes.save(|root| {
        writes
            .library
            .save(root, &folder, &draft, &text, &copy)
            .map(|()| Wrote::Files)
    })
}

#[tauri::command(async)]
pub(crate) fn reconcile_copy(
    writes: Writes<'_>,
    folder: String,
    draft: String,
    copy: String,
) -> Result<(), Error> {
    writes.save(|root| writes.library.reconcile_copy(root, &folder, &draft, &copy))
}

#[tauri::command(async)]
pub(crate) fn rename_draft(
    writes: Writes<'_>,
    folder: String,
    draft: String,
    to: String,
    was: String,
    project: String,
    checkpoint: super::draft::DraftCheckpoint,
) -> Result<super::draft::DraftRename, Error> {
    let change = ManifestChange {
        was: &was,
        now: &project,
    };
    writes.change(|root| {
        let renamed = super::draft::rename_draft(root, &folder, &draft, &to, change, checkpoint)?;
        writes.library.moved(&folder, &draft, &renamed.file);
        Ok(renamed)
    })
}

#[tauri::command(async)]
pub(crate) fn delete_draft(
    writes: Writes<'_>,
    folder: String,
    draft: String,
    was: String,
    project: String,
) -> Result<Option<String>, Error> {
    let change = ManifestChange {
        was: &was,
        now: &project,
    };
    writes.change(|root| {
        let seen = writes.library.holds(&folder, &draft);
        let warning = super::draft::delete_draft(root, &folder, &draft, seen, change)?;
        writes.library.forget(&folder, &draft);
        Ok(warning)
    })
}

#[tauri::command]
pub(crate) async fn list_versions(
    app: AppHandle,
    folder: String,
    draft: String,
) -> Result<super::versions::Versions, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Library>()
            .list_versions(&app.state::<Git>(), &folder, &draft)
    })
    .await
    .map_err(|error| Error::Other(error.to_string()))?
}

#[tauri::command(async)]
pub(crate) fn read_version(
    library: State<'_, Library>,
    git: State<'_, Git>,
    listing: u64,
    index: usize,
) -> Result<String, Error> {
    library.read_version(&git, listing, index)
}

#[tauri::command(async)]
pub(crate) fn read_dictionary(library: State<'_, Library>) -> Result<String, Error> {
    attempt(&library, super::dictionary::read_dictionary)
}

#[tauri::command(async)]
pub(crate) fn add_to_dictionary(writes: Writes<'_>, word: String) -> Result<(), Error> {
    writes.change(|root| super::dictionary::add_word(root, &word))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backup::Setup;
    use crate::files::Identity;
    use crate::library::fixtures::*;
    use crate::test_support::{TempDir, anonymous, github, pull, recorded, sandboxed, setup};
    use std::cell::RefCell;
    use std::os::unix::fs::PermissionsExt;
    use std::time::Duration;

    #[test]
    fn a_save_or_copy_repair_refused_because_the_draft_changed_does_not_tell_backup() {
        let dir = TempDir::new();
        let (git, root) = recorded(&dir);
        git.connect(&root, github(&dir).to_str().unwrap()).unwrap();
        let library = Library::new(Some(root.clone()), None);
        let backup = Backup::start(
            Setup {
                library: library.handle().clone(),
                ..setup(&dir, git)
            },
            anonymous(&dir),
            |_| {},
        );
        backup.launched(Duration::from_secs(10));
        let (folder, draft) = ("Salt Line", "First Draft.tir");
        let file = root.join("Salt Line/drafts/First Draft.tir");
        let opened = fs::read_to_string(&file).unwrap();
        let copy = fs::read_to_string(file.with_extension("fountain")).unwrap();
        library.saw(folder, draft, &opened);
        let writes = Writes {
            library: &library,
            backup: &backup,
        };
        let save = || {
            write_draft(
                writes,
                folder.into(),
                draft.into(),
                REWRITE.into(),
                REWRITE_COPY.into(),
            )
        };
        let repair = || reconcile_copy(writes, folder.into(), draft.into(), copy.clone());
        repair().unwrap();
        pull(&file, PULLED);
        assert!(matches!(save(), Err(Error::Changed(_))));
        assert!(matches!(repair(), Err(Error::Changed(_))));
        assert!(!backup.status().pending);
        pull(&file, &opened);
        save().unwrap();
        assert!(backup.status().pending);
    }

    #[test]
    fn touches_no_folder_put_in_place_of_the_library_tir_holds() {
        let trial = Trial::new();
        let mut library = Library::new(Some(trial.root.clone()), None);
        library.hold(Identity::of(&fs::metadata(&trial.root).unwrap()));
        let backup = Backup::start(
            setup(&trial.dir, sandboxed(&trial.dir)),
            anonymous(&trial.dir),
            |_| {},
        );
        fs::rename(&trial.root, trial.dir.0.join("Screenplays.old")).unwrap();
        fs::create_dir(&trial.root).unwrap();
        let writes = Writes {
            library: &library,
            backup: &backup,
        };
        assert!(matches!(
            add_to_dictionary(writes, "Mara".into()),
            Err(Error::Changed(_))
        ));
        assert_eq!(fs::read_dir(&trial.root).unwrap().count(), 0);
    }

    fn held(trial: &Trial) -> Library {
        let mut library = Library::new(Some(trial.root.clone()), None);
        library.hold(Identity::of(&fs::metadata(&trial.root).unwrap()));
        library
    }

    fn attempted(trial: &Trial) -> Result<(), Error> {
        attempt(&held(trial), |_| Ok(()))
    }

    fn showing(
        trial: &Trial,
        reveal: impl FnOnce(&Path) -> Result<(), String>,
    ) -> (Result<(), Error>, Vec<String>) {
        let asked = RefCell::new(Vec::new());
        let paths = Paths::at_home(&trial.dir.0);
        let result = show_in_its_folder(&held(trial), &paths, |library| {
            asked.borrow_mut().push(paths.shown(library));
            reveal(library)
        });
        (result, asked.into_inner())
    }

    #[test]
    fn shows_the_library_tir_holds_by_its_own_path() {
        let trial = Trial::new();
        let (result, asked) = showing(&trial, |_| Ok(()));
        result.unwrap();
        assert_eq!(asked, ["~/Screenplays"]);
    }

    #[test]
    fn opens_the_folder_the_library_is_in_when_no_file_manager_answers() {
        let trial = Trial::new();
        let opened = RefCell::new(Vec::new());
        let (result, _) = showing(&trial, |library| {
            reveal::selecting_else_opening_the_folder(
                library,
                |_| Err(reveal::NotSelected::NoFileManager),
                |folder| {
                    opened.borrow_mut().push(folder.to_path_buf());
                    Ok(())
                },
            )
        });
        result.unwrap();
        assert_eq!(opened.into_inner(), std::slice::from_ref(&trial.dir.0));
    }

    #[test]
    fn shows_no_folder_put_in_place_of_the_library_tir_holds() {
        let trial = Trial::new();
        let library = held(&trial);
        fs::rename(&trial.root, trial.dir.0.join("Screenplays.old")).unwrap();
        fs::create_dir(&trial.root).unwrap();
        let mut asked = false;
        let result = show_in_its_folder(&library, &Paths::at_home(&trial.dir.0), |_| {
            asked = true;
            Ok(())
        });
        assert!(matches!(result, Err(Error::Changed(_))));
        assert!(!asked);
    }

    #[test]
    fn explains_a_desktop_that_cannot_show_the_library() {
        let trial = Trial::new();
        let (result, _) = showing(&trial, |_| {
            Err("No application is registered as handling this file".into())
        });
        assert_eq!(
            result.unwrap_err().to_string(),
            "Tir could not open a file manager to show the library ~/Screenplays (No \
             application is registered as handling this file)."
        );
    }

    fn refusal_without_permission(trial: &Trial, folder: &Path, mode: u32) -> String {
        fs::set_permissions(folder, fs::Permissions::from_mode(mode)).unwrap();
        let result = attempted(trial);
        fs::set_permissions(folder, fs::Permissions::from_mode(0o755)).unwrap();
        let error = result.unwrap_err();
        assert!(
            matches!(&error, Error::Io(error) if error.kind() == io::ErrorKind::PermissionDenied),
            "{error}"
        );
        error.to_string()
    }

    #[test]
    fn a_library_folder_tir_may_not_look_inside_is_refused_with_the_reason() {
        let trial = Trial::new();
        for mode in [0o000, 0o600] {
            assert_eq!(
                refusal_without_permission(&trial, &trial.root, mode),
                "The library folder could not be read (Permission denied (os error 13))."
            );
        }
        attempted(&trial).unwrap();
    }

    #[test]
    fn a_library_whose_repository_tir_may_not_look_inside_is_refused_with_the_reason() {
        let trial = Trial::new();
        let repository = trial.root.join(".git");
        fs::create_dir(&repository).unwrap();
        for mode in [0o000, 0o600] {
            assert_eq!(
                refusal_without_permission(&trial, &repository, mode),
                "Tir could not check the library's git repository for unfinished incoming \
                 changes (Permission denied (os error 13))."
            );
        }
        attempted(&trial).unwrap();
    }

    #[test]
    fn a_library_with_either_journal_is_refused_until_its_changes_are_in() {
        let trial = Trial::new();
        let repository = trial.root.join(".git");
        fs::create_dir(&repository).unwrap();
        for journal in ["tir-forward.json", "tir-combine.json"] {
            let journal = repository.join(journal);
            fs::write(&journal, "").unwrap();
            assert_eq!(
                attempted(&trial).unwrap_err().to_string(),
                "Tir must finish bringing in changes before opening or editing this library."
            );
            fs::remove_file(journal).unwrap();
        }
        attempted(&trial).unwrap();
    }
}
