pub(crate) mod import;
pub(crate) mod library_location;
pub(crate) mod message;

use std::path::{Path, PathBuf};
use tauri::WebviewWindow;
use tauri_plugin_dialog::DialogExt;

const FOUNTAIN: &str = "fountain";
const FDX: &str = "fdx";

pub(crate) fn backup_folder(window: &WebviewWindow) -> Result<Option<PathBuf>, String> {
    window
        .dialog()
        .file()
        .set_parent(window)
        .set_title("Choose a separate empty folder for the backup")
        .blocking_pick_folder()
        .map(|picked| picked.into_path().map_err(|error| error.to_string()))
        .transpose()
}

pub(crate) fn confirm_opening_backup(window: &WebviewWindow, library: &Path, url: &str) -> bool {
    message::ask(
        window.clone(),
        "Open GitHub backup".into(),
        format!(
            "Repository:\n{url}\n\nLibrary folder:\n{}\n\nTir will restart and open this backup.",
            library.display()
        ),
        "Open and restart".into(),
    )
}

fn has_extension(path: &Path, extension: &str) -> bool {
    path.extension()
        .is_some_and(|found| found.eq_ignore_ascii_case(extension))
}
