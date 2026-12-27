mod accessibility;
mod backup;
mod backup_open;
mod closing;
mod dialogs;
mod error;
mod export;
mod files;
mod git;
mod github;
mod instance;
mod library;
mod library_move;
mod paths;
mod reveal;
mod settings;
mod sync;
#[cfg(test)]
mod test_support;

use backup::Backup;
use dialogs::library_location::LibraryLocation;
use error::Error;
use instance::Instance;
use library::Library;
use library_move::{Mover, Outcome};
use paths::Paths;
use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, Manager, RunEvent, State, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

const LONGEST_LAUNCH_WAIT: Duration = Duration::from_secs(10);

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[tauri::command(async)]
fn read_settings(instance: State<'_, Instance>) -> Result<Option<String>, Error> {
    Ok(settings::read(instance.settings())?)
}

#[tauri::command(async)]
fn write_settings(
    instance: State<'_, Instance>,
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    text: String,
) -> Result<(), Error> {
    settings::keeps_library(&text, library.configured())?;
    Ok(backup.write_settings(instance.settings(), &text)?)
}

#[tauri::command]
fn backup_status(backup: State<'_, Backup>) -> backup::Status {
    backup.status()
}

async fn on_backup_thread<T: Send + 'static>(
    app: AppHandle,
    work: impl FnOnce(&Backup) -> T + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(move || work(&app.state::<Backup>()))
        .await
        .map_err(|error| Error::Other(error.to_string()))
}

#[tauri::command]
async fn back_up_now(app: AppHandle) -> Result<Option<backup::Status>, Error> {
    on_backup_thread(app, Backup::now).await
}

#[tauri::command]
async fn backup_at_launch(app: AppHandle, within: u64) -> Result<backup::Status, Error> {
    let within = Duration::from_millis(within).min(LONGEST_LAUNCH_WAIT);
    on_backup_thread(app, move |backup| backup.launched(within)).await
}

#[tauri::command]
fn glance_at_github(backup: State<'_, Backup>) {
    backup.glance();
}

#[tauri::command]
async fn bring_in(
    app: AppHandle,
    keep: sync::forward::Keep,
) -> Result<sync::forward::BroughtIn, Error> {
    on_backup_thread(app, move |backup| backup.bring_in(&keep)).await
}

#[tauri::command]
async fn recover_inbound(app: AppHandle) -> Result<Option<sync::forward::BroughtIn>, Error> {
    on_backup_thread(app, Backup::recover_inbound).await
}

#[tauri::command]
async fn describe_divergence(app: AppHandle) -> Result<sync::describe::Described, Error> {
    on_backup_thread(app, Backup::describe).await
}

#[tauri::command]
async fn combine(
    app: AppHandle,
    plan: sync::combine::Plan,
) -> Result<sync::combine::Combination, Error> {
    on_backup_thread(app, move |backup| backup.combine(plan)).await
}

#[tauri::command]
async fn connect_repository(app: AppHandle, address: String) -> Result<backup::Checked, Error> {
    on_backup_thread(app, move |backup| backup.connect(&address)).await
}

#[tauri::command]
async fn open_existing_backup(
    app: AppHandle,
    window: WebviewWindow,
    instance: State<'_, Instance>,
    address: String,
) -> Result<bool, Error> {
    let settings = instance.settings().to_path_buf();
    let installed = on_backup_thread(app.clone(), move |backup| {
        backup.open_existing(
            &settings,
            &address,
            || dialogs::backup_folder(&window),
            |library, url| dialogs::confirm_opening_backup(&window, library, url),
        )
    })
    .await??;
    if installed {
        app.request_restart();
    }
    Ok(installed)
}

#[tauri::command]
async fn move_library(app: AppHandle, window: WebviewWindow, name: String) -> Result<(), Error> {
    let state = app.clone();
    on_backup_thread(app.clone(), move |backup| {
        let paths = state.state::<Paths>();
        let instance = state.state::<Instance>();
        let git = state.state::<git::Git>();
        let resolved = || paths.resolved_library();
        let shown = |path: &Path| paths.shown(path);
        let mover = Mover {
            settings: instance.settings(),
            git: &git,
            resolved: &resolved,
            shown: &shown,
        };
        let waiting = || {
            let _ = window.emit("tir://library-move", ());
        };
        let location = state.state::<LibraryLocation>().kept();
        if let Outcome::Explained { title, message } =
            backup.move_library(&mover, location.as_deref(), &name, waiting)?
        {
            dialogs::message::tell(window.clone(), title.into(), message);
        }
        Ok::<(), String>(())
    })
    .await??;
    app.request_restart();
    Ok(())
}

#[tauri::command]
async fn backup_of(
    app: AppHandle,
    folder: String,
    draft: Option<String>,
) -> Result<git::coverage::Coverage, Error> {
    on_backup_thread(app, move |backup| {
        backup.coverage(&folder, draft.as_deref())
    })
    .await
}

pub fn run() {
    paths::refuse_debug_build_outside_a_trial();
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(dialogs::import::ImportFolder::default())
        .manage(LibraryLocation::default())
        .manage(closing::Closing::default())
        .manage(export::Exports::default())
        .setup(|app| launch(app.handle()))
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event
                && window.state::<closing::Closing>().hold(window)
            {
                api.prevent_close();
            }
        })
        .invoke_handler(tauri::generate_handler![
            read_settings,
            write_settings,
            library::commands::list_library,
            library::commands::library_place,
            library::commands::show_library,
            library::commands::create_project,
            library::commands::write_project,
            library::commands::rename_project,
            library::commands::delete_project,
            library::commands::create_draft,
            library::commands::read_draft,
            library::commands::open_draft,
            library::commands::write_draft,
            library::commands::reconcile_copy,
            library::commands::rename_draft,
            library::commands::delete_draft,
            library::commands::list_versions,
            library::commands::read_version,
            library::commands::read_dictionary,
            library::commands::add_to_dictionary,
            accessibility::announce,
            backup_status,
            back_up_now,
            connect_repository,
            open_existing_backup,
            move_library,
            dialogs::library_location::library_move_place,
            dialogs::library_location::choose_library_location,
            backup_of,
            backup_at_launch,
            glance_at_github,
            bring_in,
            recover_inbound,
            describe_divergence,
            combine,
            dialogs::import::open_script,
            export::export_fountain,
            export::export_fdx,
            export::export_pdf,
            export::show_export,
            dialogs::message::ask,
            dialogs::message::tell,
            closing::hold_close,
            closing::close_window,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Tir");
    app.run(|app, event| {
        if let RunEvent::Exit = event {
            finish(app);
        }
    });
}

fn launch(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let paths = Paths::find(app);
    let (mut library, instance) = match paths.open() {
        Ok(opened) => opened,
        Err(refused) => {
            dialogs::message::refuse_start(app, refused, &paths);
            return Ok(());
        }
    };
    if let Some(folder) = instance.library() {
        library.hold(folder);
    }
    let git = paths.git();
    let backup = Backup::start(
        backup::Setup {
            git: git.clone(),
            library: library.handle().clone(),
            timing: backup::TIMING,
        },
        paths.anonymous(),
        backup_status_events(app),
    );
    app.manage(paths);
    app.manage(git);
    app.manage(library);
    app.manage(backup);
    app.manage(instance);
    open_window(app)
}

fn backup_status_events(app: &AppHandle) -> impl Fn(&backup::Status) + Send + Sync + 'static {
    let app = app.clone();
    move |status| {
        let _ = app.emit("tir://backup", status);
    }
}

fn open_window(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let window = app
        .config()
        .app
        .windows
        .first()
        .ok_or("No window to open.")?;
    WebviewWindowBuilder::from_config(app, window)?.build()?;
    Ok(())
}

fn finish(app: &AppHandle) {
    let Some(instance) = app.try_state::<Instance>() else {
        return;
    };
    app.state::<Library>().finish_commands();
    app.state::<Backup>().finish(|| instance.release());
}
