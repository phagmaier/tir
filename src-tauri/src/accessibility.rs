use gtk::glib::subclass::SignalId;
use gtk::prelude::{GtkWindowExt, ObjectExt, WidgetExt};
use tauri::WebviewWindow;

const ATK_LIVE_POLITE: i32 = 1;

#[tauri::command]
pub fn announce_spelling(window: WebviewWindow, message: String) -> Result<(), String> {
    let window = window.gtk_window().map_err(|error| error.to_string())?;
    if !window.is_active() {
        return Ok(());
    }
    if message.contains('\0') {
        return Err("Accessibility announcements cannot contain NUL.".into());
    }
    let accessible = window
        .accessible()
        .ok_or("No window accessibility object")?;
    let signal = SignalId::lookup("notification", accessible.type_())
        .ok_or("ATK does not support accessibility notifications")?;
    accessible.emit::<()>(signal, &[&message, &ATK_LIVE_POLITE]);
    Ok(())
}
