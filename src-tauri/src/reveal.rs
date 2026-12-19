use gtk::gio;
use gtk::gio::prelude::FileExt;
use gtk::glib::{self, ToVariant, Variant};
use std::path::Path;

const FILE_MANAGER: &str = "org.freedesktop.FileManager1";
const FILE_MANAGER_OBJECT: &str = "/org/freedesktop/FileManager1";
const SHOW_ITEMS: &str = "ShowItems";
const NO_STARTUP_ID: &str = "";
const LONGEST_WAIT_MS: i32 = 10_000;

pub(crate) enum NotSelected {
    NoFileManager,
    Unanswered(String),
}

pub(crate) fn in_its_folder(file: &Path) -> Result<(), String> {
    selecting_else_opening_the_folder(file, select_in_file_manager, open_with_default_handler)
}

pub(crate) fn selecting_else_opening_the_folder(
    file: &Path,
    select: impl FnOnce(&Path) -> Result<(), NotSelected>,
    open: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<(), String> {
    let folder = file
        .parent()
        .ok_or_else(|| "it is not in a folder".to_owned())?;
    match select(file) {
        Ok(()) => Ok(()),
        Err(NotSelected::Unanswered(reason)) => Err(reason),
        Err(NotSelected::NoFileManager) => open(folder),
    }
}

fn show_items(file: &Path) -> Variant {
    let uris = vec![gio::File::for_path(file).uri().to_string()];
    (uris, NO_STARTUP_ID).to_variant()
}

fn select_in_file_manager(file: &Path) -> Result<(), NotSelected> {
    let bus = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE)
        .map_err(|_| NotSelected::NoFileManager)?;
    bus.call_sync(
        Some(FILE_MANAGER),
        FILE_MANAGER_OBJECT,
        FILE_MANAGER,
        SHOW_ITEMS,
        Some(&show_items(file)),
        None,
        gio::DBusCallFlags::NONE,
        LONGEST_WAIT_MS,
        gio::Cancellable::NONE,
    )
    .map(drop)
    .map_err(not_selected)
}

fn not_selected(error: glib::Error) -> NotSelected {
    if error.matches(gio::IOErrorEnum::TimedOut) {
        NotSelected::Unanswered(error.message().to_owned())
    } else {
        NotSelected::NoFileManager
    }
}

fn open_with_default_handler(folder: &Path) -> Result<(), String> {
    let uri = gio::File::for_path(folder).uri();
    gio::AppInfo::launch_default_for_uri(&uri, gio::AppLaunchContext::NONE)
        .map_err(|error| error.message().to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    const EXPORT: &str = "/home/writer/Downloads/Salt-Line_2.pdf";

    fn shown(
        select: Result<(), NotSelected>,
        open: Result<(), String>,
    ) -> (Result<(), String>, Vec<String>) {
        let asked = RefCell::new(Vec::new());
        let result = selecting_else_opening_the_folder(
            Path::new(EXPORT),
            |file| {
                asked
                    .borrow_mut()
                    .push(format!("select {}", file.display()));
                select
            },
            |folder| {
                asked
                    .borrow_mut()
                    .push(format!("open {}", folder.display()));
                open
            },
        );
        (result, asked.into_inner())
    }

    #[test]
    fn selects_the_file_in_the_file_manager_and_opens_nothing() {
        assert_eq!(
            shown(Ok(()), Err("unused".into())),
            (Ok(()), vec![format!("select {EXPORT}")])
        );
    }

    #[test]
    fn opens_the_folder_never_the_file_when_no_file_manager_answers() {
        assert_eq!(
            shown(Err(NotSelected::NoFileManager), Ok(())),
            (
                Ok(()),
                vec![
                    format!("select {EXPORT}"),
                    "open /home/writer/Downloads".to_owned()
                ]
            )
        );
    }

    #[test]
    fn gives_the_folder_handlers_reason_when_neither_can_show_it() {
        let (result, _) = shown(
            Err(NotSelected::NoFileManager),
            Err("No application is registered as handling this file".into()),
        );
        assert_eq!(
            result,
            Err("No application is registered as handling this file".into())
        );
    }

    #[test]
    fn opens_the_folder_only_when_no_file_manager_is_there_to_answer() {
        let absent = glib::Error::new(gio::IOErrorEnum::Failed, "The name is not activatable");
        assert!(matches!(not_selected(absent), NotSelected::NoFileManager));
        let slow = glib::Error::new(gio::IOErrorEnum::TimedOut, "Timeout was reached");
        assert!(matches!(
            not_selected(slow),
            NotSelected::Unanswered(reason) if reason == "Timeout was reached"
        ));
    }

    #[test]
    fn opens_no_second_window_when_the_file_manager_is_slow_to_answer() {
        assert_eq!(
            shown(
                Err(NotSelected::Unanswered("Timeout was reached".into())),
                Ok(())
            ),
            (
                Err("Timeout was reached".into()),
                vec![format!("select {EXPORT}")]
            )
        );
    }

    #[test]
    fn asks_the_file_manager_for_the_one_file_by_its_escaped_address() {
        let asked = show_items(Path::new("/home/writer/Downloads/Tomás Redux_2.fountain"));
        assert_eq!(asked.type_().as_str(), "(ass)");
        assert_eq!(
            asked.to_string(),
            "(['file:///home/writer/Downloads/Tom%C3%A1s%20Redux_2.fountain'], '')"
        );
    }
}
