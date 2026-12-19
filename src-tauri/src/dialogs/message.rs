use crate::instance::Refused;
use crate::library_move::{Unsettled, Why};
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

#[derive(Debug, PartialEq)]
struct Refusal {
    title: &'static str,
    body: String,
    kind: MessageDialogKind,
    exit_code: i32,
}

impl Refusal {
    fn already_open(title: &'static str, body: String) -> Self {
        Self {
            title,
            body,
            kind: MessageDialogKind::Info,
            exit_code: 0,
        }
    }

    fn cannot_start(what: &str, error: &io::Error) -> Self {
        Self {
            title: "Tir could not start",
            body: format!("{what} Your drafts were not opened or saved.\n\n{error}"),
            kind: MessageDialogKind::Error,
            exit_code: 1,
        }
    }
}

fn refusal(refused: &Refused, paths: &Paths) -> Refusal {
    match refused {
        Refused::SettingsOpen => Refusal::already_open(
            "Tir is already open",
            "Switch to its window. A second Tir would show the same drafts, and either could \
             save over what was written in the other."
                .into(),
        ),
        Refused::LibraryOpen(library) => Refusal::already_open(
            "The library is already open",
            format!(
                "Another Tir is using the library at {}. Switch to it, or close it first: \
                 two Tirs on one library could each save over what was written in the other.",
                paths.shown(library)
            ),
        ),
        Refused::Settings(error) => {
            Refusal::cannot_start("Tir could not check whether it is already open.", error)
        }
        Refused::Library(library, error) => Refusal::cannot_start(
            &format!(
                "Tir could not open the library at {}.",
                paths.shown(library)
            ),
            error,
        ),
        Refused::Move(unsettled) => Refusal {
            title: "Tir could not finish moving the library",
            body: unfinished_move(unsettled, paths),
            kind: MessageDialogKind::Error,
            exit_code: 1,
        },
    }
}

fn unfinished_move(unsettled: &Unsettled, paths: &Paths) -> String {
    let (note, from, to, why) = match unsettled {
        Unsettled::Unreadable { note, error } => {
            return format!(
                "Tir was moving the library and didn't finish, and it can't read its note about \
                 the move. Your drafts were not opened or saved.\n\nFind the library folder, set \
                 “library” in the settings.json beside {} to its path, delete the note and start \
                 Tir again.\n\n{error}",
                paths.shown(note)
            );
        }
        Unsettled::Unfinished {
            note,
            from,
            to,
            why,
        } => (paths.shown(note), paths.shown(from), paths.shown(to), why),
    };
    let moving = format!("Tir was moving the library from {from} to {to} and didn't finish");
    let misplaced = |found: &str| {
        format!(
            "{moving}, and {found}. Your drafts were not opened or saved.\n\nLeave the library \
             folder at one of those two places with nothing at the other, then start Tir again. \
             Tir recognises the folder it moved, not a copy: to open a copy instead, delete the \
             note {note} and set “library” in the settings.json beside it to the copy's path."
        )
    };
    let failed = |problem: &str, advice: &str, error: &io::Error| {
        format!(
            "{moving}, and {problem}. Your drafts were not opened or saved.\n\n{advice} If it \
             keeps happening, delete the note {note} and set “library” in the settings.json \
             beside it to the library's path.\n\n{error}"
        )
    };
    match why {
        Why::Both => misplaced("now something is at both places"),
        Why::Neither => misplaced("now the library is at neither place"),
        Why::Stranger(path) => misplaced(&format!(
            "what is now at {} isn't the folder it moved",
            paths.shown(path)
        )),
        Why::Unchecked(path, error) => failed(
            &format!("it can't check {}", paths.shown(path)),
            "Start Tir again once it can reach both places.",
            error,
        ),
        Why::NotSaved(error) => failed(
            "it couldn't make sure its settings name where the library is",
            "Start Tir again to finish the move.",
            error,
        ),
        Why::NoteKept(error) => failed(
            "it couldn't remove its note about the move",
            "Start Tir again to finish the move.",
            error,
        ),
    }
}

pub(crate) fn refuse_start(app: &AppHandle, refused: Refused, paths: &Paths) {
    let Refusal {
        title,
        body,
        kind,
        exit_code,
    } = refusal(&refused, paths);
    let exit = app.clone();
    app.dialog()
        .message(dialog_description(body))
        .title(title)
        .kind(kind)
        .show(move |_| exit.exit(exit_code));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::{Path, PathBuf};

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

    #[test]
    fn another_tir_on_the_settings_or_the_library_is_explained_and_exits_cleanly() {
        let paths = Paths::at_home(Path::new("/home/you"));
        assert_eq!(
            refusal(&Refused::SettingsOpen, &paths),
            Refusal {
                title: "Tir is already open",
                body: "Switch to its window. A second Tir would show the same drafts, and either \
                       could save over what was written in the other."
                    .into(),
                kind: MessageDialogKind::Info,
                exit_code: 0,
            }
        );
        assert_eq!(
            refusal(
                &Refused::LibraryOpen(PathBuf::from("/home/you/Screenplays")),
                &paths
            ),
            Refusal {
                title: "The library is already open",
                body: "Another Tir is using the library at ~/Screenplays. Switch to it, or close \
                       it first: two Tirs on one library could each save over what was written \
                       in the other."
                    .into(),
                kind: MessageDialogKind::Info,
                exit_code: 0,
            }
        );
    }

    #[test]
    fn a_settings_or_library_folder_tir_cannot_claim_is_explained_and_exits_as_failed() {
        let paths = Paths::at_home(Path::new("/home/you"));
        assert_eq!(
            refusal(
                &Refused::Settings(io::Error::other("Read-only file system")),
                &paths
            ),
            Refusal {
                title: "Tir could not start",
                body: "Tir could not check whether it is already open. Your drafts were not \
                       opened or saved.\n\nRead-only file system"
                    .into(),
                kind: MessageDialogKind::Error,
                exit_code: 1,
            }
        );
        assert_eq!(
            refusal(
                &Refused::Library(
                    PathBuf::from("/home/you/Screenplays"),
                    io::Error::other("Permission denied")
                ),
                &paths
            ),
            Refusal {
                title: "Tir could not start",
                body: "Tir could not open the library at ~/Screenplays. Your drafts were not \
                       opened or saved.\n\nPermission denied"
                    .into(),
                kind: MessageDialogKind::Error,
                exit_code: 1,
            }
        );
    }

    fn unfinished(why: Why) -> Refused {
        Refused::Move(Unsettled::Unfinished {
            note: PathBuf::from("/home/you/.config/tir/library-move.json"),
            from: PathBuf::from("/home/you/Screenplays"),
            to: PathBuf::from("/srv/Scripts"),
            why,
        })
    }

    #[test]
    fn an_unfinished_move_names_both_places_and_the_note_and_exits_as_failed() {
        let paths = Paths::at_home(Path::new("/home/you"));
        let moving = "Tir was moving the library from ~/Screenplays to /srv/Scripts and didn't \
                      finish";
        let misplaced = "Your drafts were not opened or saved.\n\nLeave the library folder at \
                         one of those two places with nothing at the other, then start Tir \
                         again. Tir recognises the folder it moved, not a copy: to open a copy \
                         instead, delete the note ~/.config/tir/library-move.json and set \
                         “library” in the settings.json beside it to the copy's path.";
        let escape = " If it keeps happening, delete the note ~/.config/tir/library-move.json \
                      and set “library” in the settings.json beside it to the library's path.";
        for (why, body) in [
            (
                Why::Both,
                format!("{moving}, and now something is at both places. {misplaced}"),
            ),
            (
                Why::Neither,
                format!("{moving}, and now the library is at neither place. {misplaced}"),
            ),
            (
                Why::Stranger(PathBuf::from("/srv/Scripts")),
                format!(
                    "{moving}, and what is now at /srv/Scripts isn't the folder it moved. \
                     {misplaced}"
                ),
            ),
            (
                Why::Unchecked(
                    PathBuf::from("/srv/Scripts"),
                    io::Error::other("Permission denied"),
                ),
                format!(
                    "{moving}, and it can't check /srv/Scripts. Your drafts were not opened or \
                     saved.\n\nStart Tir again once it can reach both places.{escape}\n\nPermission \
                     denied"
                ),
            ),
            (
                Why::NotSaved(io::Error::other("Read-only file system")),
                format!(
                    "{moving}, and it couldn't make sure its settings name where the library is. \
                     Your drafts were not opened or saved.\n\nStart Tir again to finish the \
                     move.{escape}\n\nRead-only file system"
                ),
            ),
            (
                Why::NoteKept(io::Error::other("Read-only file system")),
                format!(
                    "{moving}, and it couldn't remove its note about the move. Your drafts were \
                     not opened or saved.\n\nStart Tir again to finish the move.{escape}\n\n\
                     Read-only file system"
                ),
            ),
        ] {
            assert_eq!(
                refusal(&unfinished(why), &paths),
                Refusal {
                    title: "Tir could not finish moving the library",
                    body,
                    kind: MessageDialogKind::Error,
                    exit_code: 1,
                }
            );
        }
    }

    #[test]
    fn a_move_note_tir_cannot_read_is_named_with_where_to_set_the_library() {
        let paths = Paths::at_home(Path::new("/home/you"));
        let refused = Refused::Move(Unsettled::Unreadable {
            note: PathBuf::from("/home/you/.config/tir/library-move.json"),
            error: io::Error::other("expected value at line 1 column 1"),
        });
        assert_eq!(
            refusal(&refused, &paths).body,
            "Tir was moving the library and didn't finish, and it can't read its note about the \
             move. Your drafts were not opened or saved.\n\nFind the library folder, set \
             “library” in the settings.json beside ~/.config/tir/library-move.json to its path, \
             delete the note and start Tir again.\n\nexpected value at line 1 column 1"
        );
    }
}
