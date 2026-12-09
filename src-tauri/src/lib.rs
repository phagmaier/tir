mod accessibility;
mod backup;
mod backup_open;
mod closing;
mod dialogs;
mod files;
mod git;
mod github;
mod instance;
mod library;
mod paths;
mod settings;
mod sync;
#[cfg(test)]
mod test_support;

use backup::Backup;
use instance::Instance;
use library::Library;
use paths::Paths;
use std::error::Error;
use std::path::Path;
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, Manager, RunEvent, State, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

const LONGEST_LAUNCH_WAIT: Duration = Duration::from_secs(10);

#[tauri::command(async)]
fn read_settings(instance: State<'_, Instance>) -> Result<Option<String>, String> {
    settings::read(instance.settings()).map_err(|error| error.to_string())
}

#[tauri::command(async)]
fn write_settings(
    instance: State<'_, Instance>,
    library: State<'_, Library>,
    backup: State<'_, Backup>,
    text: String,
) -> Result<(), String> {
    if settings::library(&text).as_deref() != library.configured() {
        return Err("The settings may not move the library.".into());
    }
    backup.write_settings(instance.settings(), &text)
}

#[tauri::command]
fn backup_status(backup: State<'_, Backup>) -> backup::Status {
    backup.status()
}

async fn on_backup_thread<T: Send + 'static>(
    app: AppHandle,
    work: impl FnOnce(&Backup) -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || work(&app.state::<Backup>()))
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn back_up_now(app: AppHandle) -> Result<Option<backup::Status>, String> {
    on_backup_thread(app, Backup::now).await
}

#[tauri::command]
async fn resume_backup(app: AppHandle) -> Result<Option<backup::Status>, String> {
    on_backup_thread(app, Backup::now).await
}

#[tauri::command]
async fn backup_at_launch(app: AppHandle, within: u64) -> Result<backup::Status, String> {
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
    keep: Option<String>,
    may_delete: bool,
) -> Result<sync::forward::BroughtIn, String> {
    on_backup_thread(app, move |backup| {
        let keep = match keep.as_deref() {
            None => sync::forward::Keep::Nothing,
            Some(draft) if may_delete => sync::forward::Keep::DraftUnlessDeleted(draft),
            Some(draft) => sync::forward::Keep::Draft(draft),
        };
        backup.bring_in(keep)
    })
    .await
}

#[tauri::command]
async fn recover_inbound(app: AppHandle) -> Result<Option<sync::forward::BroughtIn>, String> {
    on_backup_thread(app, Backup::recover_inbound).await
}

#[tauri::command]
async fn describe_divergence(app: AppHandle) -> Result<sync::describe::Described, String> {
    on_backup_thread(app, Backup::describe).await
}

#[tauri::command]
async fn combine(
    app: AppHandle,
    plan: sync::combine::Plan,
) -> Result<sync::combine::Combination, String> {
    on_backup_thread(app, move |backup| backup.combine(plan)).await
}

#[tauri::command]
async fn connect_repository(app: AppHandle, address: String) -> Result<backup::Checked, String> {
    on_backup_thread(app, move |backup| backup.connect(&address)).await
}

#[tauri::command]
async fn open_existing_backup(
    app: AppHandle,
    window: WebviewWindow,
    instance: State<'_, Instance>,
    address: String,
) -> Result<bool, String> {
    let settings = instance.settings().to_path_buf();
    let installed = on_backup_thread(app.clone(), move |backup| {
        backup.open_existing(
            &settings,
            &address,
            || dialogs::backup_folder(&window),
            |library, url| confirm_opening_backup(&window, library, url),
        )
    })
    .await??;
    if installed {
        app.request_restart();
    }
    Ok(installed)
}

fn confirm_opening_backup(window: &WebviewWindow, library: &Path, url: &str) -> bool {
    dialogs::message::ask(
        window.clone(),
        "Open GitHub backup".into(),
        format!(
            "Repository:\n{url}\n\nLibrary folder:\n{}\n\nTir will restart and open this backup.",
            library.display()
        ),
        "Open and restart".into(),
    )
}

#[tauri::command]
async fn backup_of(
    app: AppHandle,
    folder: String,
    draft: Option<String>,
) -> Result<git::tree::Coverage, String> {
    on_backup_thread(app, move |backup| {
        backup.coverage(&folder, draft.as_deref())
    })
    .await
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(dialogs::import::ImportFolder::default())
        .manage(closing::Closing::default())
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
            library::commands::read_dictionary,
            library::commands::add_to_dictionary,
            accessibility::announce_spelling,
            backup_status,
            back_up_now,
            resume_backup,
            connect_repository,
            open_existing_backup,
            backup_of,
            backup_at_launch,
            glance_at_github,
            bring_in,
            recover_inbound,
            describe_divergence,
            combine,
            dialogs::import::open_script,
            dialogs::export::export_fountain,
            dialogs::export::export_fdx,
            dialogs::export::export_pdf,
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

fn launch(app: &AppHandle) -> Result<(), Box<dyn Error>> {
    let paths = Paths::find(app);
    let library = paths.library();
    let instance = match paths.claim(&library) {
        Ok(instance) => instance,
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
            root: library.root().map(Path::to_path_buf).map_err(str::to_owned),
            held: instance.library(),
            busy: library.busy(),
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

fn open_window(app: &AppHandle) -> Result<(), Box<dyn Error>> {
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
