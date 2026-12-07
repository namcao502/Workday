use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use tauri::{AppHandle, Manager};

use crate::bridge::{confirm, navigate_app, show_error_page};
use crate::confirms::Confirms;
use crate::notify::notify;
use crate::paths::{find_server_dir, language};
use crate::presence;
use crate::server::node_host::{append_log, NodeServerHost};
use crate::server::{ServerProcess, ServerStartResult};
use crate::settings::DesktopSettings;
use crate::text::dialog_title;
use crate::text::ShellStrings;
use crate::update::{update_arguments, update_script_path};
use crate::window::save_bounds;
use crate::window::Rect;

pub type BusyListener = Box<dyn Fn(bool) + Send + Sync>;

pub struct AppState {
    pub data_dir: PathBuf,
    pub port: u16,
    pub log_path: PathBuf,
    pub text: ShellStrings,
    pub settings: Mutex<DesktopSettings>,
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
    pub fn server_dir(&self) -> Option<PathBuf> {
        let configured = self
            .settings
            .lock()
            .ok()
            .and_then(|settings| settings.server_dir.clone());
        configured.map(PathBuf::from).or_else(|| {
            let exe = std::env::current_exe().ok()?;
            find_server_dir(exe.parent()?)
        })
    }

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

pub async fn restart_server(app: &AppHandle, is_build_needed: bool) {
    let state = app.state::<AppState>();
    state.set_server_busy(true);
    if is_build_needed {
        notify(app, &state.text.building);
    }

    let server_dir = state.server_dir();
    let result = state
        .server
        .lock()
        .await
        .restart(server_dir.as_deref(), &state.log_path, is_build_needed)
        .await;
    let build_failed = || {
        let log = state.log_path.display().to_string();
        notify(app, &state.text.build_failed.replace("{path}", &log));
    };
    match result {
        Ok(ServerStartResult::Started) => {
            navigate_app(app);
            notify(app, &state.text.server_restarted);
        }
        Ok(ServerStartResult::BuildFailed) => build_failed(),
        Ok(other) => show_error_page(app, other),
        // npm or node could not be started at all; report it like a failed build instead of crashing the shell.
        Err(_) => build_failed(),
    }
    state.set_server_busy(false);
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

    let server_dir = state.server_dir();
    let result = state
        .server
        .lock()
        .await
        .keep_alive(server_dir.as_deref(), &state.log_path)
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

pub fn new_app_state(data_dir: PathBuf, port: u16) -> AppState {
    let host = Arc::new(NodeServerHost::new(port));
    AppState {
        log_path: data_dir.join("desktop").join("server.log"),
        text: ShellStrings::for_language(language(&data_dir)),
        settings: Mutex::new(DesktopSettings::load(&data_dir)),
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
    let server_dir = state.server_dir();
    let result = state
        .server
        .lock()
        .await
        .ensure_running(server_dir.as_deref(), &state.log_path)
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

// The server is left running, so Claude sessions survive and the reopened app finds it.
pub async fn update_app(app: &AppHandle) {
    let state = app.state::<AppState>();
    let text = &state.text;
    let title = dialog_title(&text.update_app);
    let Some(script) = update_script_path(state.server_dir().as_deref()) else {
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
