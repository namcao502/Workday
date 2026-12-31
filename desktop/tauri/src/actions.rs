use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use tauri::{AppHandle, Manager};

use crate::bridge::{confirm, navigate_app, show_error_page};
use crate::confirms::Confirms;
use crate::notify::notify;
use crate::paths::language;
use crate::presence;
use crate::repo_update::{self, PullError};
use crate::server::node_host::{append_log, NodeServerHost};
use crate::server::source::{select, ServerSource};
use crate::server::{Restart, ServerProcess, ServerStartResult};
use crate::settings::DesktopSettings;
use crate::text::dialog_title;
use crate::text::ShellStrings;
use crate::update::{
    bundled_update_arguments, download_setup, evaluate_release, fetch_latest_release,
    update_arguments, update_script_path, DownloadError, ReleaseCheck, SetupAsset,
    BUNDLED_UPDATE_SCRIPT,
};
use crate::window::save_bounds;
use crate::window::Rect;

pub type BusyListener = Box<dyn Fn(bool) + Send + Sync>;

pub struct AppState {
    pub data_dir: PathBuf,
    pub port: u16,
    pub log_path: PathBuf,
    pub text: ShellStrings,
    pub settings: Mutex<DesktopSettings>,
    // Chosen once at startup; None when neither a repo nor the bundled server exists.
    pub server_source: Option<ServerSource>,
    pub confirms: Mutex<Confirms>,
    pub server: tokio::sync::Mutex<ServerProcess>,
    pub is_server_busy: AtomicBool,
    pub is_quitting: AtomicBool,
    pub is_restart_failure_shown: AtomicBool,
    // A saved maximize waits for the first show, so a --minimized start stays hidden.
    pub is_maximize_pending: AtomicBool,
    pub last_posted_maximized: Mutex<Option<bool>>,
    // The window's bounds while neither maximized nor minimized; saved as the restore size.
    pub normal_bounds: Mutex<Option<Rect>>,
    // Task 4's tray sets this to disable "Build && restart" while a restart runs.
    pub busy_listener: OnceLock<BusyListener>,
}

impl AppState {
    pub fn is_auto_restart_enabled(&self) -> bool {
        self.settings
            .lock()
            .map(|settings| settings.is_server_auto_restart_enabled)
            .unwrap_or(true)
    }

    fn set_server_busy(&self, is_busy: bool) {
        self.is_server_busy.store(is_busy, Ordering::SeqCst);
        if let Some(listener) = self.busy_listener.get() {
            listener(is_busy);
        }
    }
}

pub async fn restart_server(app: &AppHandle, restart: Restart) -> ServerStartResult {
    let state = app.state::<AppState>();
    state.set_server_busy(true);
    // A bundled server has nothing to build, so it gets no "building" toast either.
    if restart != Restart::Plain && matches!(state.server_source, Some(ServerSource::Repo { .. })) {
        notify(app, &state.text.building);
    }

    let result = state
        .server
        .lock()
        .await
        .restart(state.server_source.as_ref(), &state.log_path, restart)
        .await
        // npm or node could not be started at all; report it like a failed build instead of crashing the shell.
        .unwrap_or(ServerStartResult::BuildFailed);
    let notify_failure = |message: &str| {
        let log = state.log_path.display().to_string();
        notify(app, &message.replace("{path}", &log));
    };
    match result {
        ServerStartResult::Started => {
            navigate_app(app);
            notify(app, &state.text.server_restarted);
        }
        ServerStartResult::BuildFailed => notify_failure(&state.text.build_failed),
        ServerStartResult::InstallFailed => notify_failure(&state.text.update_npm_install_failed),
        other => show_error_page(app, other),
    }
    state.set_server_busy(false);
    result
}

pub async fn confirm_and_restart(app: &AppHandle, restart: Restart) {
    let state = app.state::<AppState>();
    let text = &state.text;
    if state.is_server_busy.load(Ordering::SeqCst) {
        return;
    }
    let is_confirmed = confirm(
        app,
        &dialog_title(&text.build_and_restart),
        &text.build_and_restart_confirm,
        &text.build_and_restart_action,
        Some(&text.cancel),
    )
    .await;
    if is_confirmed {
        restart_server(app, restart).await;
    }
}

// The page's update button: everything a clone can be behind on, in one go.
pub async fn update_server(app: &AppHandle) {
    let state = app.state::<AppState>();
    if let Some(ServerSource::Repo { dir }) = &state.server_source {
        let check_dir = dir.clone();
        let behind =
            tauri::async_runtime::spawn_blocking(move || repo_update::check(&check_dir)).await;
        if let Ok(Ok(count)) = behind {
            if count > 0 {
                update_repo(app, dir, count).await;
                return;
            }
        }
    }
    confirm_and_restart(app, Restart::InstallAndBuild).await;
}

pub async fn keep_server_alive(app: &AppHandle) {
    let state = app.state::<AppState>();
    // A build, restart or quit in progress takes the server down on purpose.
    if !state.is_auto_restart_enabled() || state.is_quitting.load(Ordering::SeqCst) {
        return;
    }
    if state
        .is_server_busy
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }

    let result = state
        .server
        .lock()
        .await
        .keep_alive(state.server_source.as_ref(), &state.log_path)
        .await;
    match result {
        Ok(Some(ServerStartResult::Started)) => {
            append_log(
                &state.log_path,
                "server did not answer twice in a row; started it again",
            );
            state
                .is_restart_failure_shown
                .store(false, Ordering::SeqCst);
            navigate_app(app);
            notify(app, &state.text.server_restarted_automatically);
        }
        Ok(Some(failed @ (ServerStartResult::NoServerDir | ServerStartResult::TimedOut))) => {
            report_restart_failure(
                app,
                &format!("server did not answer; starting it again failed: {failed:?}"),
            );
        }
        Ok(_) => {}
        Err(error) => report_restart_failure(
            app,
            &format!("server did not answer; node could not be started: {error}"),
        ),
    }
    state.is_server_busy.store(false, Ordering::SeqCst);
}

fn report_restart_failure(app: &AppHandle, log_text: &str) {
    let state = app.state::<AppState>();
    append_log(&state.log_path, log_text);
    // The keep-alive retries every 30 s; one toast is enough until a start succeeds.
    if !state.is_restart_failure_shown.swap(true, Ordering::SeqCst) {
        let log = state.log_path.display().to_string();
        notify(
            app,
            &state.text.server_restart_failed.replace("{path}", &log),
        );
    }
}

const KEEP_ALIVE_INTERVAL: Duration = Duration::from_secs(30);
const SERVER_START_TIMEOUT: Duration = Duration::from_secs(30);
const SERVER_POLL_INTERVAL: Duration = Duration::from_millis(500);

pub fn new_app_state(data_dir: PathBuf, port: u16, resource_dir: Option<PathBuf>) -> AppState {
    let host = Arc::new(NodeServerHost::new(port));
    let settings = DesktopSettings::load(&data_dir);
    let exe = std::env::current_exe().ok();
    let server_source = select(
        settings.server_dir.as_deref().map(Path::new),
        exe.as_deref().and_then(Path::parent),
        resource_dir.as_deref(),
    );
    AppState {
        server_source,
        log_path: data_dir.join("desktop").join("server.log"),
        text: ShellStrings::for_language(language(&data_dir)),
        settings: Mutex::new(settings),
        confirms: Mutex::new(Confirms::default()),
        server: tokio::sync::Mutex::new(ServerProcess::new(
            host,
            SERVER_START_TIMEOUT,
            SERVER_POLL_INTERVAL,
        )),
        is_server_busy: AtomicBool::new(false),
        is_quitting: AtomicBool::new(false),
        is_restart_failure_shown: AtomicBool::new(false),
        is_maximize_pending: AtomicBool::new(false),
        last_posted_maximized: Mutex::new(None),
        normal_bounds: Mutex::new(None),
        busy_listener: OnceLock::new(),
        data_dir,
        port,
    }
}

// Starts the server if nobody else did, shows the app or the error page, then the keep-alive and presence loops.
pub async fn start(app: AppHandle) {
    let state = app.state::<AppState>();
    let result = state
        .server
        .lock()
        .await
        .ensure_running(state.server_source.as_ref(), &state.log_path)
        .await;
    match result {
        Ok(ServerStartResult::AlreadyRunning | ServerStartResult::Started) => navigate_app(&app),
        Ok(other) => show_error_page(&app, other),
        Err(error) => {
            append_log(
                &state.log_path,
                &format!("node could not be started: {error}"),
            );
            show_error_page(&app, ServerStartResult::TimedOut);
        }
    }

    presence::start(state.port);
    loop {
        tokio::time::sleep(KEEP_ALIVE_INTERVAL).await;
        keep_server_alive(&app).await;
    }
}

pub fn toggle_auto_restart(app: &AppHandle) {
    let state = app.state::<AppState>();
    let Ok(mut settings) = state.settings.lock() else {
        return;
    };
    settings.is_server_auto_restart_enabled = !settings.is_server_auto_restart_enabled;
    // The choice still applies to this run when it cannot be saved.
    let _ = settings.save(&state.data_dir);
}

// The repo path leaves the server running, so Claude sessions survive and the reopened app finds it.
pub async fn update_app(app: &AppHandle) {
    let state = app.state::<AppState>();
    if matches!(state.server_source, Some(ServerSource::Bundled { .. })) {
        update_bundled(app).await;
        return;
    }
    let text = &state.text;
    let title = dialog_title(&text.update_app);
    let repo_dir = match &state.server_source {
        Some(ServerSource::Repo { dir }) => Some(dir.as_path()),
        _ => None,
    };
    // New commits upstream: pull them; otherwise rebuild the shell from this clone as before.
    if let Some(dir) = repo_dir {
        let check_dir = dir.to_path_buf();
        let behind =
            tauri::async_runtime::spawn_blocking(move || repo_update::check(&check_dir)).await;
        if let Ok(Ok(count)) = behind {
            if count > 0 {
                update_repo(app, dir, count).await;
                return;
            }
        }
    }
    let Some(script) = update_script_path(repo_dir) else {
        confirm(app, &title, &text.update_app_no_script, &text.ok, None).await;
        return;
    };
    let is_confirmed = confirm(
        app,
        &title,
        &text.update_app_confirm,
        &text.update_app_action,
        Some(&text.cancel),
    )
    .await;
    if !is_confirmed {
        return;
    }

    let log = state.data_dir.join("desktop").join("update.log");
    let _ = std::fs::create_dir_all(state.data_dir.join("desktop"));
    let arguments = update_arguments(&script, std::process::id(), &log);
    if spawn_hidden("powershell.exe", &arguments).is_err() {
        notify(app, &text.update_app_no_script);
        return;
    }
    exit_app(app);
}

// Pull, npm install when the lock changed, build and restart the server; reinstall the shell if it changed.
async fn update_repo(app: &AppHandle, dir: &Path, count: u32) {
    let state = app.state::<AppState>();
    let text = &state.text;
    if state.is_server_busy.load(Ordering::SeqCst) {
        return;
    }
    let message = text
        .update_repo_confirm
        .replace("{count}", &count.to_string());
    let title = dialog_title(&text.update_app);
    let is_confirmed = confirm(
        app,
        &title,
        &message,
        &text.update_app_action,
        Some(&text.cancel),
    )
    .await;
    if !is_confirmed {
        return;
    }
    let log = state.data_dir.join("desktop").join("update.log");
    let pull_dir = dir.to_path_buf();
    let pulled = match tauri::async_runtime::spawn_blocking(move || repo_update::pull(&pull_dir))
        .await
        .map_err(|error| PullError::Failed(error.to_string()))
        .and_then(|result| result)
    {
        Ok(pulled) => pulled,
        Err(PullError::Dirty) => return notify(app, &text.update_repo_dirty),
        Err(PullError::Failed(error)) => {
            append_log(&log, &format!("update: pull failed: {error}"));
            return notify(app, &text.update_app_failed.replace("{error}", &error));
        }
    };
    append_log(
        &log,
        &format!("update: pulled {} changed files", pulled.changed.len()),
    );
    let restart = if repo_update::needs_npm_install(&pulled.changed) {
        Restart::InstallAndBuild
    } else {
        Restart::Build
    };
    if restart_server(app, restart).await == ServerStartResult::InstallFailed {
        return;
    }
    if !repo_update::touches_shell(&pulled.changed) {
        return;
    }
    let Some(script) = update_script_path(Some(dir)) else {
        return notify(app, &text.update_app_no_script);
    };
    let arguments = update_arguments(&script, std::process::id(), &log);
    if spawn_hidden("powershell.exe", &arguments).is_err() {
        return notify(app, &text.update_app_no_script);
    }
    exit_app(app);
}

// Bundled mode: install the latest GitHub release over this one, then reopen.
async fn update_bundled(app: &AppHandle) {
    let state = app.state::<AppState>();
    let text = &state.text;
    let log = state.data_dir.join("desktop").join("update.log");
    let fail = |message: &str| {
        append_log(&log, message);
        notify(app, &text.update_app_failed.replace("{error}", message));
    };
    let current = app.package_info().version.to_string();
    let checked = {
        let current = current.clone();
        tauri::async_runtime::spawn_blocking(move || {
            fetch_latest_release().and_then(|json| evaluate_release(&json, &current))
        })
        .await
    };
    let asset = match checked {
        Ok(Ok(ReleaseCheck::Newer(asset))) => asset,
        Ok(Ok(ReleaseCheck::UpToDate)) => {
            notify(
                app,
                &text.update_app_up_to_date.replace("{version}", &current),
            );
            return;
        }
        Ok(Err(error)) => return fail(&error),
        Err(error) => return fail(&error.to_string()),
    };

    let message = text
        .update_app_available
        .replace("{latest}", &asset.version)
        .replace("{current}", &current);
    let is_confirmed = confirm(
        app,
        &dialog_title(&text.update_app),
        &message,
        &text.update_app_action,
        Some(&text.cancel),
    )
    .await;
    if !is_confirmed {
        return;
    }
    install_bundled(app, asset, &log).await;
}

async fn install_bundled(app: &AppHandle, asset: SetupAsset, log: &Path) {
    let state = app.state::<AppState>();
    let text = &state.text;
    let tmp_dir = state.data_dir.join("tmp");
    let download_dir = tmp_dir.clone();
    let downloaded =
        tauri::async_runtime::spawn_blocking(move || download_setup(&asset, &download_dir)).await;
    let setup = match downloaded {
        Ok(Ok(setup)) => setup,
        Ok(Err(DownloadError::HashMismatch)) => {
            append_log(log, "update: the downloaded installer failed its checksum");
            notify(app, &text.update_app_hash_mismatch);
            return;
        }
        Ok(Err(DownloadError::Failed(error))) => {
            append_log(log, &format!("update: download failed: {error}"));
            notify(app, &text.update_app_failed.replace("{error}", &error));
            return;
        }
        Err(error) => {
            append_log(log, &format!("update: download task failed: {error}"));
            notify(
                app,
                &text
                    .update_app_failed
                    .replace("{error}", &error.to_string()),
            );
            return;
        }
    };

    let script = tmp_dir.join("update-bundled.ps1");
    let exe = std::env::current_exe();
    let started = exe.map_err(|error| error.to_string()).and_then(|exe| {
        std::fs::write(&script, BUNDLED_UPDATE_SCRIPT).map_err(|error| error.to_string())?;
        // Stop the server first so the installer can replace node.exe.
        let mut server = state.server.try_lock().map_err(|error| error.to_string())?;
        server.stop_if_owned();
        server.stop_listener();
        let arguments = bundled_update_arguments(&script, &setup, std::process::id(), &exe, log);
        spawn_hidden("powershell.exe", &arguments).map_err(|error| error.to_string())
    });
    match started {
        Ok(()) => exit_app(app),
        Err(error) => {
            append_log(
                log,
                &format!("update: could not start the installer: {error}"),
            );
            notify(app, &text.update_app_failed.replace("{error}", &error));
        }
    }
}

fn spawn_hidden(program: &str, arguments: &[String]) -> std::io::Result<()> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    std::process::Command::new(program)
        .args(arguments)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map(|_| ())
}

// Stops the server this shell started, then exits; waits for a running restart to release the server.
pub fn quit(app: &AppHandle) {
    // A build or restart holds the lock for minutes; quitting then must not wait for it.
    if let Ok(mut server) = app.state::<AppState>().server.try_lock() {
        server.stop_if_owned();
    }
    exit_app(app);
}

fn exit_app(app: &AppHandle) {
    app.state::<AppState>()
        .is_quitting
        .store(true, Ordering::SeqCst);
    save_bounds(app);
    let _ = app.remove_tray_by_id(crate::tray::TRAY_ID);
    app.exit(0);
}
