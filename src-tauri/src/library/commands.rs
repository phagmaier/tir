use super::Library;
use crate::backup::Backup;
use crate::git::Git;
use std::io;
use std::path::Path;
use tauri::{AppHandle, Manager, State};

fn attempt<T>(library: &Library, command: impl FnOnce(&Path) -> io::Result<T>) -> io::Result<T> {
    let _one_at_a_time = library
        .busy
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let root = library
        .root
        .as_deref()
        .map_err(|problem| io::Error::other(problem.clone()))?;
    if let Some(&held) = library.held.get() {
        super::still_held(root, held)?;
    }
    if crate::sync::forwarding(root) || crate::sync::combining(root) {
        return Err(io::Error::other(
            "Tir must finish bringing in changes before opening or editing this library.",
        ));
    }
    command(root)
}

fn run<T>(library: &Library, command: impl FnOnce(&Path) -> io::Result<T>) -> Result<T, String> {
    attempt(library, command).map_err(|error| error.to_string())
}

fn change<T>(
    library: &Library,
    backup: &Backup,
    command: impl FnOnce(&Path) -> io::Result<T>,
) -> Result<T, String> {
    let result = run(library, command);
    backup.changed();
    result
}

#[tauri::command(async)]
pub(crate) fn list_library(
    library: State<'_, Library>,
    git: State<'_, Git>,
) -> Result<super::listing::Listing, String> {
    let (root, mut listing) = run(&library, |root| {
        Ok((root.to_owned(), super::listing::list(root)?))
    })?;
    library.date(&root, &git, &mut listing);
    Ok(listing)
}

#[tauri::command(async)]
pub(crate) fn library_place(app: AppHandle, library: State<'_, Library>) -> Result<String, String> {
    let root = library.root.as_deref().map_err(Clone::clone)?;
    Ok(super::shown(root, app.path().home_dir().ok().as_deref()))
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
) -> Result<Option<String>, String> {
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
) -> Result<(), String> {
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
) -> Result<super::project::ProjectRename, String> {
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
) -> Result<(), String> {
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
) -> Result<(), String> {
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
) -> Result<String, String> {
    run(&library, |root| {
        super::draft::read_draft(root, &folder, &draft)
    })
}

#[tauri::command(async)]
pub(crate) fn open_draft(
    library: State<'_, Library>,
    folder: String,
    draft: String,
) -> Result<String, String> {
    run(&library, |root| {
        let text = super::draft::read_draft(root, &folder, &draft)?;
        library.saw(&folder, &draft, &text);
        Ok(text)
    })
}

#[derive(serde::Serialize)]
pub(crate) struct SaveFailed {
    message: String,
    changed: bool,
}

fn attempt_save(
    library: &Library,
    backup: &Backup,
    command: impl FnOnce(&Path) -> io::Result<bool>,
) -> Result<(), SaveFailed> {
    let result = attempt(library, command);
    let wrote_or_may_have =
        !matches!(result, Ok(false)) && !result.as_ref().is_err_and(super::changed);
    if wrote_or_may_have {
        backup.changed();
    }
    result.map(drop).map_err(|error| SaveFailed {
        message: error.to_string(),
        changed: super::changed(&error),
    })
}

#[tauri::command(async)]
pub(crate) fn write_draft(
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    folder: String,
    draft: String,
    text: String,
    copy: String,
) -> Result<(), SaveFailed> {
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
) -> Result<(), SaveFailed> {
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
) -> Result<super::draft::DraftRename, String> {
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
) -> Result<Option<String>, String> {
    change(&library, &backup, |root| {
        let seen = library.holds(&folder, &draft);
        let warning = super::draft::delete_draft(root, &folder, &draft, seen, &was, &project)?;
        library.forget(&folder, &draft);
        Ok(warning)
    })
}

#[tauri::command(async)]
pub(crate) fn read_dictionary(library: State<'_, Library>) -> Result<String, String> {
    run(&library, super::dictionary::read_dictionary)
}

#[tauri::command(async)]
pub(crate) fn add_to_dictionary(
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    word: String,
) -> Result<(), String> {
    change(&library, &backup, |root| {
        super::dictionary::add_word(root, &word)
    })
}
