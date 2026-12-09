//! Starts Tir. The Rust side keeps the window's settings and the library,
//! backs the library up with git, shows system dialogs, forwards native
//! accessibility announcements, and holds the window open on closing
//! until the page has saved (architecture, design rule 3).

mod backup;
mod backup_open;
mod closing;
mod dialogs;
mod files;
mod git;
mod github;
mod instance;
mod library;
mod settings;
mod sync;
#[cfg(test)]
mod test_support;

use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WebviewWindowBuilder, WindowEvent};

/// `TIR_CONFIG_DIR`, which tests and trial runs set to a temporary
/// directory, for the settings and, unless they name one, the library;
/// made absolute, so the library's folders are found and synced.
fn sandbox() -> Option<PathBuf> {
    std::env::var_os("TIR_CONFIG_DIR")
        .filter(|dir| !dir.is_empty())
        .map(PathBuf::from)
        .map(|dir| std::path::absolute(&dir).unwrap_or(dir))
}

/// Where Tir keeps its settings: Tir's config directory
/// (`~/.config/dev.tir.desktop` on Linux), or `TIR_CONFIG_DIR` when set.
fn settings_dir(app: &AppHandle) -> Result<PathBuf, String> {
    match sandbox() {
        Some(dir) => Ok(dir),
        None => app
            .path()
            .app_config_dir()
            .map_err(|error| error.to_string()),
    }
}

/// The settings file's text, or `None` when there is none yet.
#[tauri::command(async)]
fn read_settings(app: AppHandle) -> Result<Option<String>, String> {
    settings::read(&settings_dir(&app)?).map_err(|error| error.to_string())
}

/// Replaces the settings file with `text`, which must name the library the
/// file named when Tir started: the page keeps that field and may not move
/// the library (architecture, "File access").
#[tauri::command(async)]
fn write_settings(
    app: AppHandle,
    library: State<'_, library::Library>,
    backup: State<'_, backup::Backup>,
    text: String,
) -> Result<(), String> {
    if settings::library(&text).as_deref() != library.configured() {
        return Err("The settings may not move the library.".into());
    }
    backup.write_settings(&settings_dir(&app)?, &text)
}

/// The library, where the settings file says or in its default place
/// (`library::root`). A settings file Tir cannot read names none.
fn find_library(app: &AppHandle) -> library::Library {
    let configured = settings_dir(app)
        .ok()
        .and_then(|dir| settings::read(&dir).ok().flatten())
        .and_then(|text| settings::library(&text));
    let home = app.path().home_dir().ok();
    let root = library::root(configured.as_deref(), home.as_deref(), sandbox().as_deref());
    library::Library::new(root, configured)
}

/// The machine's git, or in a sandbox (`TIR_CONFIG_DIR`) git reading only
/// the sandbox's `gitconfig` and reaching only files, so a trial run never
/// uses the writer's login or GitHub (architecture, "Running and checking").
fn find_git() -> git::Git {
    match sandbox() {
        Some(dir) => git::Git::sandboxed(dir.join("gitconfig")),
        None => git::Git::system(),
    }
}

/// How Tir asks what anyone without a login sees of a repository: GitHub's
/// API, or in a sandbox git reading only `gitconfig-anonymous`, which a
/// trial points at the repositories it counts as public.
fn find_anonymous() -> github::Anonymous {
    match sandbox() {
        Some(dir) => {
            github::Anonymous::Sandboxed(git::Git::sandboxed(dir.join("gitconfig-anonymous")))
        }
        None => github::Anonymous::Api,
    }
}

/// How backup stands, for the page to show at first; later changes come as
/// `tir://backup`.
#[tauri::command]
fn backup_status(backup: State<'_, backup::Backup>) -> backup::Status {
    backup.status()
}

/// Runs `work` with backup on a thread of its own: it may wait minutes for
/// GitHub, and an async command's own thread is one the runtime shares.
async fn blocking<T: Send + 'static>(
    app: AppHandle,
    work: impl FnOnce(&backup::Backup) -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || work(&app.state::<backup::Backup>()))
        .await
        .map_err(|error| error.to_string())
}

/// Records the library's changes and pushes them now; how backup stands
/// once it has.
#[tauri::command]
async fn back_up_now(app: AppHandle) -> Result<Option<backup::Status>, String> {
    blocking(app, backup::Backup::now).await
}

/// Asks GitHub again after a pause, and pushes if it has nothing this
/// machine lacks; how backup stands once it has.
#[tauri::command]
async fn resume_backup(app: AppHandle) -> Result<Option<backup::Status>, String> {
    blocking(app, backup::Backup::now).await
}

/// How backup stands once its first check with GitHub since launch has
/// finished, waiting at most `within` milliseconds: the page brings in what
/// GitHub has before it opens the last draft.
#[tauri::command]
async fn backup_at_launch(app: AppHandle, within: u64) -> Result<backup::Status, String> {
    let within = std::time::Duration::from_millis(within.min(10_000));
    blocking(app, move |backup| backup.launched(within)).await
}

/// The window has regained focus: Tir asks GitHub, unless it did a moment ago.
#[tauri::command]
fn glance_at_github(backup: State<'_, backup::Backup>) {
    backup.glance();
}

/// Brings in what GitHub has, when it is simply ahead and nothing here is
/// at risk (`sync.rs`); `keep` is the draft on screen, as
/// `folder/drafts/file.tir`, when it may not change, though it may go when
/// GitHub deleted it and `may_delete` says so.
#[tauri::command]
async fn bring_in(
    app: AppHandle,
    keep: Option<String>,
    may_delete: bool,
) -> Result<sync::forward::BroughtIn, String> {
    blocking(app, move |backup| {
        let keep = match keep.as_deref() {
            None => sync::forward::Keep::Nothing,
            Some(draft) if may_delete => sync::forward::Keep::DraftUnlessDeleted(draft),
            Some(draft) => sync::forward::Keep::Draft(draft),
        };
        backup.bring_in(keep)
    })
    .await
}

/// Finishes a previously journaled fast-forward before opening a draft.
#[tauri::command]
async fn recover_inbound(app: AppHandle) -> Result<Option<sync::forward::BroughtIn>, String> {
    blocking(app, backup::Backup::recover_inbound).await
}

/// How this machine's history and GitHub's differ, once the library's
/// changes are recorded, for the page to plan their combination; or the
/// plan of one that stopped part way.
#[tauri::command]
async fn describe_divergence(app: AppHandle) -> Result<sync::describe::Described, String> {
    blocking(app, backup::Backup::describe).await
}

/// Applies the page's plan for combining both machines' changes, and
/// records the result with both histories as parents.
#[tauri::command]
async fn combine(
    app: AppHandle,
    plan: sync::combine::Plan,
) -> Result<sync::combine::Combination, String> {
    blocking(app, move |backup| backup.combine(plan)).await
}

/// Connects the repository at `address`, once it is checked; what came of it.
#[tauri::command]
async fn connect_repository(app: AppHandle, address: String) -> Result<backup::Checked, String> {
    blocking(app, move |backup| backup.connect(&address)).await
}

#[tauri::command]
async fn open_existing_backup(
    app: AppHandle,
    window: tauri::WebviewWindow,
    address: String,
) -> Result<bool, String> {
    let config = settings_dir(&app)?;
    let installed = blocking(app.clone(), move |backup| {
        backup.open_existing(
            &config,
            &address,
            || dialogs::backup_folder(&window),
            |path, url| {
                dialogs::ask(
                    window.clone(),
                    "Open GitHub backup".into(),
                    format!(
                        "Repository:\n{url}\n\nLibrary folder:\n{}\n\nTir will restart and open this backup.",
                        path.display()
                    ),
                    "Open and restart".into(),
                )
            },
        )
    })
    .await??;
    if installed {
        app.request_restart();
    }
    Ok(installed)
}

/// How much of the project `folder`, or its draft `draft`, GitHub holds:
/// the warning before deleting it says.
#[tauri::command]
async fn backup_of(
    app: AppHandle,
    folder: String,
    draft: Option<String>,
) -> Result<git::tree::Coverage, String> {
    blocking(app, move |backup| {
        backup.coverage(&folder, draft.as_deref())
    })
    .await
}

/// WebKitGTK does not forward live-region changes to AT-SPI. Send the
/// script's message from the native window without moving keyboard focus.
#[tauri::command]
fn announce_spelling(window: tauri::WebviewWindow, message: String) -> Result<(), String> {
    use gtk::{
        glib::subclass::SignalId,
        prelude::{GtkWindowExt, ObjectExt, WidgetExt},
    };

    // A synchronous Tauri command runs on the GTK thread.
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
    // The ATK signal takes a gint, and gtk-rs 0.18 does not bind AtkLive.
    const ATK_LIVE_POLITE: i32 = 1;
    accessible.emit::<()>(signal, &[&message, &ATK_LIVE_POLITE]);
    Ok(())
}

pub fn run() {
    let app = tauri::Builder::default()
        // Its dialogs are shown from this side only: the page is given none
        // of the plugin's commands (capabilities/default.json).
        .plugin(tauri_plugin_dialog::init())
        .manage(dialogs::Dialogs::default())
        .manage(closing::Closing::default())
        .setup(|app| {
            app.manage(find_library(app.handle()));
            let library = app.state::<library::Library>();
            // The window (`create: false` in tauri.conf.json) is made only
            // after claiming the settings directory and the library.
            let claimed = match settings_dir(app.handle()) {
                Ok(dir) => instance::claim(&dir, library.root().ok()),
                Err(error) => Err(instance::Refused::Settings(std::io::Error::other(error))),
            };
            let held = match claimed {
                Ok(instance) => {
                    let held = instance.library();
                    if let Some(folder) = held {
                        library.hold(folder);
                    }
                    app.manage(instance);
                    held
                }
                Err(refused) => {
                    let home = app.path().home_dir().ok();
                    let place = library
                        .root()
                        .map(|root| library::shown(root, home.as_deref()))
                        .unwrap_or_default();
                    dialogs::refuse_start(app.handle(), refused, &place);
                    return Ok(());
                }
            };
            // Keep the instance's locks through the final backup.
            let emitter = app.handle().clone();
            let git = find_git();
            app.manage(git.clone());
            let backup = backup::Backup::start(
                backup::Setup {
                    git,
                    root: library.root().map(Path::to_path_buf).map_err(str::to_owned),
                    held,
                    busy: library.busy(),
                    timing: backup::TIMING,
                },
                find_anonymous(),
                move |status| {
                    let _ = emitter.emit("tir://backup", status);
                },
            );
            app.manage(backup);
            let window = app
                .config()
                .app
                .windows
                .first()
                .ok_or("No window to open.")?;
            WebviewWindowBuilder::from_config(app.handle(), window)?.build()?;
            Ok(())
        })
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
            announce_spelling,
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
            dialogs::open_script,
            dialogs::export_fountain,
            dialogs::export_fdx,
            dialogs::export_pdf,
            dialogs::ask,
            dialogs::tell,
            closing::hold_close,
            closing::close_window,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Tir");
    app.run(|app, event| {
        if let RunEvent::Exit = event {
            // A save or change under way when the window went finishes
            // first; hold the instance's locks through the final push so
            // the next Tir cannot race this one's update of the tracking ref.
            app.state::<library::Library>().finish_commands();
            let release = || {
                if let Some(instance) = app.try_state::<instance::Instance>() {
                    instance.release();
                }
            };
            match app.try_state::<backup::Backup>() {
                Some(backup) => backup.finish(release),
                None => release(),
            }
        }
    });
}
