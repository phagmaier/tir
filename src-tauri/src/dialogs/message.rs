use crate::instance::Refused;
use crate::paths::Paths;
use std::io;
use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

#[tauri::command(async)]
pub(crate) fn ask(window: WebviewWindow, title: String, question: String, yes: String) -> bool {
    window
        .dialog()
        .message(dialog_description(question))
        .title(dialog_label(title))
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            dialog_label(yes),
            "Cancel".into(),
        ))
        .parent(&window)
        .blocking_show()
}

#[tauri::command(async)]
pub(crate) fn tell(window: WebviewWindow, title: String, message: String) {
    window
        .dialog()
        .message(dialog_description(message))
        .title(dialog_label(title))
        .kind(MessageDialogKind::Error)
        .parent(&window)
        .blocking_show();
}

fn dialog_description(message: String) -> String {
    let message = dialog_label(message);
    if message.contains('%') {
        message.replace('%', "%%")
    } else {
        message
    }
}

fn dialog_label(text: String) -> String {
    if text.contains('\0') {
        text.replace('\0', "�")
    } else {
        text
    }
}

pub fn refuse_start(app: &AppHandle, refused: Refused, paths: &Paths) {
    match refused {
        Refused::SettingsOpen => tell_and_exit(
            app,
            "Tir is already open",
            "Switch to its window. A second Tir would show the same drafts, and either could \
             save over what was written in the other."
                .into(),
        ),
        Refused::LibraryOpen(library) => tell_and_exit(
            app,
            "The library is already open",
            format!(
                "Another Tir is using the library at {}. Switch to it, or close it first: \
                 two Tirs on one library could each save over what was written in the other.",
                paths.shown(&library)
            ),
        ),
        Refused::Settings(error) => cannot_start(
            app,
            "Tir could not check whether it is already open.",
            &error,
        ),
        Refused::Library(library, error) => cannot_start(
            app,
            &format!(
                "Tir could not open the library at {}.",
                paths.shown(&library)
            ),
            &error,
        ),
    }
}

fn tell_and_exit(app: &AppHandle, title: &str, message: String) {
    let exit = app.clone();
    app.dialog()
        .message(dialog_description(message))
        .title(title)
        .kind(MessageDialogKind::Info)
        .show(move |_| exit.exit(0));
}

fn cannot_start(app: &AppHandle, what: &str, error: &io::Error) {
    let exit = app.clone();
    app.dialog()
        .message(dialog_description(format!(
            "{what} Your drafts were not opened or saved.\n\n{error}"
        )))
        .title("Tir could not start")
        .kind(MessageDialogKind::Error)
        .show(move |_| exit.exit(1));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_dialog_body_doubles_percent_signs_because_rfd_formats_it() {
        assert_eq!(
            dialog_description("“Salt Line” is 100% saved.".into()),
            "“Salt Line” is 100%% saved."
        );
    }

    #[test]
    fn dialog_text_shows_a_nul_as_a_replacement_character() {
        assert_eq!(dialog_label("Salt\0Line".into()), "Salt\u{fffd}Line");
        assert_eq!(dialog_description("50%\0".into()), "50%%\u{fffd}");
    }
}
