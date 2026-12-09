use super::Library;
use crate::backup::Backup;
use crate::error::Error;
use crate::git::Git;
use crate::paths::Paths;
use std::path::Path;
use tauri::State;

fn attempt<T>(
    library: &Library,
    command: impl FnOnce(&Path) -> Result<T, Error>,
) -> Result<T, Error> {
    let _one_at_a_time = library
        .busy
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let root = library
        .root
        .as_deref()
        .map_err(|problem| Error::Other(problem.clone()))?;
    if let Some(&held) = library.held.get() {
        super::still_held(root, held)?;
    }
    if crate::sync::unfinished(root) {
        return Err(Error::Other(
            "Tir must finish bringing in changes before opening or editing this library.".into(),
        ));
    }
    command(root)
}

fn change<T>(
    library: &Library,
    backup: &Backup,
    command: impl FnOnce(&Path) -> Result<T, Error>,
) -> Result<T, Error> {
    let result = attempt(library, command);
    backup.changed();
    result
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
    let root = library
        .root
        .as_deref()
        .map_err(|problem| Error::Other(problem.clone()))?;
    Ok(paths.shown(root))
}

#[tauri::command(async)]
pub(crate) fn create_project(
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    folder: String,
    project: String,
    draft: String,
    text: String,
    copy: String,
) -> Result<Option<String>, Error> {
    change(&library, &backup, |root| {
        let warning =
            super::project::create_project(root, &folder, &project, &draft, &text, &copy)?;
        library.saw(&folder, &draft, &text);
        Ok(warning)
    })
}

#[tauri::command(async)]
pub(crate) fn write_project(
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    folder: String,
    was: String,
    project: String,
) -> Result<(), Error> {
    change(&library, &backup, |root| {
        super::project::write_project(root, &folder, &was, &project)
    })
}

#[tauri::command(async)]
pub(crate) fn rename_project(
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    folder: String,
    to: String,
    was: String,
    project: String,
) -> Result<super::project::ProjectRename, Error> {
    change(&library, &backup, |root| {
        let renamed = super::project::rename_project(root, &folder, &to, &was, &project)?;
        if folder != renamed.folder {
            library.moved_project(&folder, Some(&renamed.folder));
        }
        Ok(renamed)
    })
}

#[tauri::command(async)]
pub(crate) fn delete_project(
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    folder: String,
    version: String,
) -> Result<(), Error> {
    change(&library, &backup, |root| {
        super::project::delete_project(root, &folder, &version)?;
        library.moved_project(&folder, None);
        Ok(())
    })
}

#[allow(clippy::too_many_arguments)]
#[tauri::command(async)]
pub(crate) fn create_draft(
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    folder: String,
    draft: String,
    text: String,
    copy: String,
    was: String,
    project: String,
) -> Result<(), Error> {
    change(&library, &backup, |root| {
        super::draft::create_draft(root, &folder, &draft, &text, &copy, &was, &project)?;
        library.saw(&folder, &draft, &text);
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

fn attempt_save(
    library: &Library,
    backup: &Backup,
    command: impl FnOnce(&Path) -> Result<bool, Error>,
) -> Result<(), Error> {
    let result = attempt(library, command);
    if !matches!(result, Ok(false) | Err(Error::Changed(_))) {
        backup.changed();
    }
    result.map(drop)
}

#[tauri::command(async)]
pub(crate) fn write_draft(
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    folder: String,
    draft: String,
    text: String,
    copy: String,
) -> Result<(), Error> {
    attempt_save(&library, &backup, |root| {
        library
            .save(root, &folder, &draft, &text, &copy)
            .map(|()| true)
    })
}

#[tauri::command(async)]
pub(crate) fn reconcile_copy(
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    folder: String,
    draft: String,
    copy: String,
) -> Result<(), Error> {
    attempt_save(&library, &backup, |root| {
        library.reconcile_copy(root, &folder, &draft, &copy)
    })
}

#[allow(clippy::too_many_arguments)]
#[tauri::command(async)]
pub(crate) fn rename_draft(
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    folder: String,
    draft: String,
    to: String,
    was: String,
    project: String,
    checkpoint: super::draft::DraftCheckpoint,
) -> Result<super::draft::DraftRename, Error> {
    change(&library, &backup, |root| {
        let renamed =
            super::draft::rename_draft(root, &folder, &draft, &to, &was, &project, checkpoint)?;
        library.moved(&folder, &draft, &renamed.file);
        Ok(renamed)
    })
}

#[tauri::command(async)]
pub(crate) fn delete_draft(
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    folder: String,
    draft: String,
    was: String,
    project: String,
) -> Result<Option<String>, Error> {
    change(&library, &backup, |root| {
        let seen = library.holds(&folder, &draft);
        let warning = super::draft::delete_draft(root, &folder, &draft, seen, &was, &project)?;
        library.forget(&folder, &draft);
        Ok(warning)
    })
}

#[tauri::command(async)]
pub(crate) fn read_dictionary(library: State<'_, Library>) -> Result<String, Error> {
    attempt(&library, super::dictionary::read_dictionary)
}

#[tauri::command(async)]
pub(crate) fn add_to_dictionary(
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    word: String,
) -> Result<(), Error> {
    change(&library, &backup, |root| {
        super::dictionary::add_word(root, &word)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backup::{Setup, TIMING};
    use crate::github::Anonymous;
    use crate::library::fixtures::*;
    use crate::test_support::{github, pull, sandboxed};
    use std::time::Duration;

    #[test]
    fn a_save_or_copy_repair_refused_because_the_draft_changed_does_not_tell_backup() {
        let trial = Trial::new();
        let git = sandboxed(&trial.dir);
        git.init(&trial.root).unwrap();
        git.commit(&trial.root).unwrap();
        git.connect(&trial.root, github(&trial.dir).to_str().unwrap())
            .unwrap();
        let library = Library::new(Some(trial.root.clone()), None);
        let backup = Backup::start(
            Setup {
                git,
                root: Ok(trial.root.clone()),
                held: None,
                busy: library.busy(),
                timing: TIMING,
            },
            Anonymous::Sandboxed(sandboxed(&trial.dir)),
            |_| {},
        );
        backup.launched(Duration::from_secs(10));
        let (folder, draft) = ("Salt Line", "First Draft.tir");
        library.saw(folder, draft, FIRST);
        let save = || {
            attempt_save(&library, &backup, |root| {
                library
                    .save(root, folder, draft, REWRITE, REWRITE_COPY)
                    .map(|()| true)
            })
        };
        let repair = || {
            attempt_save(&library, &backup, |root| {
                library.reconcile_copy(root, folder, draft, FIRST_COPY)
            })
        };
        repair().unwrap();
        let file = trial.root.join("Salt Line/drafts/First Draft.tir");
        pull(&file, PULLED);
        assert!(matches!(save(), Err(Error::Changed(_))));
        assert!(matches!(repair(), Err(Error::Changed(_))));
        assert!(!backup.status().pending);
        pull(&file, FIRST);
        save().unwrap();
        assert!(backup.status().pending);
    }
}
