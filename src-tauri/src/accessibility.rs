use crate::error::Error;
use gtk::glib::subclass::SignalId;
use gtk::prelude::{GtkWindowExt, ObjectExt, WidgetExt};
use tauri::WebviewWindow;

const ATK_LIVE_POLITE: i32 = 1;

#[tauri::command]
pub(crate) fn announce_spelling(window: WebviewWindow, message: String) -> Result<(), Error> {
    let window = window
        .gtk_window()
        .map_err(|error| Error::Other(error.to_string()))?;
    if !window.is_active() {
        return Ok(());
    }
    if message.contains('\0') {
        return Err(Error::Refused(
            "Accessibility announcements cannot contain NUL.".into(),
        ));
    }
    let accessible = window
        .accessible()
        .ok_or_else(|| Error::Other("No window accessibility object".into()))?;
    let signal = SignalId::lookup("notification", accessible.type_())
        .ok_or_else(|| Error::Other("ATK does not support accessibility notifications".into()))?;
    accessible.emit::<()>(signal, &[&message, &ATK_LIVE_POLITE]);
    Ok(())
}
