use std::ffi::c_void;

use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, Url, WebviewWindow, WebviewWindowBuilder, Wry};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2, ICoreWebView2_24, COREWEBVIEW2_PERMISSION_KIND,
    COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ, COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS,
    COREWEBVIEW2_PERMISSION_STATE_ALLOW,
};
use webview2_com::{
    take_pwstr, NotificationReceivedEventHandler, PermissionRequestedEventHandler,
    WebMessageReceivedEventHandler,
};
use windows::core::{Interface, HSTRING, PWSTR};
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::{
    MessageBoxW, IDYES, MB_ICONQUESTION, MB_ICONWARNING, MB_OK, MB_YESNO, SW_SHOWNORMAL,
};

use crate::actions::{restart_server, update_server, AppState};
use crate::confirms::confirm_message;
use crate::links::is_external;
use crate::messages::{parse_message, ShellCommand};
use crate::notify::show_web_notification;
use crate::server::{Restart, ServerStartResult};
use crate::text::error_page;
use crate::window::{post_window_state, show_window, window_action, MAIN_LABEL};

type MainWindowBuilder<'a> = WebviewWindowBuilder<'a, Wry, AppHandle>;

// The blank page Tauri serves before the server answers; is_external would send it to the browser.
fn is_shell_page(url: &Url) -> bool {
    url.host_str() == Some("tauri.localhost") || url.scheme() == "tauri"
}

fn open_in_browser(url: &str) {
    // No default browser registered: staying on the app page is the safe fallback.
    unsafe {
        ShellExecuteW(
            None,
            &HSTRING::from("open"),
            &HSTRING::from(url),
            None,
            None,
            SW_SHOWNORMAL,
        );
    }
}

// Navigation, new windows, the title and page loads go through Tauri's own hooks on wry's handlers.
pub fn configure_builder<'a>(
    app: &AppHandle,
    builder: MainWindowBuilder<'a>,
) -> MainWindowBuilder<'a> {
    let navigation_app = app.clone();
    builder
        .on_navigation(move |url| {
            let state = navigation_app.state::<AppState>();
            if !is_shell_page(url) && is_external(url.as_str(), state.port) {
                open_in_browser(url.as_str());
                return false;
            }
            // The page is replaced, so its open questions are answered no until the next one says ready.
            if let Ok(mut confirms) = state.confirms.lock() {
                confirms.page_left();
            }
            true
        })
        .on_new_window(|url, _| {
            if url.scheme() == "http" || url.scheme() == "https" {
                open_in_browser(url.as_str());
            }
            NewWindowResponse::Deny
        })
        .on_document_title_changed(|window, title| {
            let title = if title.is_empty() { "Workmate" } else { &title };
            let _ = window.set_title(title);
        })
        .on_page_load(|window, payload| {
            // A fresh page has not heard the state yet, so repeat it even when it did not change.
            if payload.event() == PageLoadEvent::Finished {
                post_window_state(window.app_handle(), true);
            }
        })
}

// Adds the shell's own WebView2 handlers; wry's IPC handler only reads string messages, the page posts objects.
pub fn attach(app: &AppHandle, window: &WebviewWindow) {
    let app = app.clone();
    let _ = window.with_webview(move |webview| unsafe {
        if let Ok(core) = webview.controller().CoreWebView2() {
            let _ = add_handlers(&app, &core);
        }
    });
}

// Notifications for the toasts; clipboard read for Paste in the page's own right-click menu.
fn is_granted_permission(kind: COREWEBVIEW2_PERMISSION_KIND) -> bool {
    kind == COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS
        || kind == COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ
}

unsafe fn add_handlers(app: &AppHandle, core: &ICoreWebView2) -> windows::core::Result<()> {
    let mut token = 0i64;
    let message_app = app.clone();
    core.add_WebMessageReceived(
        &WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else {
                return Ok(());
            };
            // The init script sends every message as JSON text; a string that is not JSON is ignored.
            let mut text = PWSTR::null();
            if args.TryGetWebMessageAsString(&mut text).is_ok() {
                handle_message(&message_app, &take_pwstr(text));
            }
            Ok(())
        })),
        &mut token,
    )?;

    core.add_PermissionRequested(
        &PermissionRequestedEventHandler::create(Box::new(|_, args| {
            let Some(args) = args else {
                return Ok(());
            };
            let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
            args.PermissionKind(&mut kind)?;
            if is_granted_permission(kind) {
                args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
            }
            Ok(())
        })),
        &mut token,
    )?;

    let notification_app = app.clone();
    core.cast::<ICoreWebView2_24>()?.add_NotificationReceived(
        &NotificationReceivedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else {
                return Ok(());
            };
            args.SetHandled(true)?;
            show_web_notification(&notification_app, args.Notification()?);
            Ok(())
        })),
        &mut token,
    )?;
    Ok(())
}

fn handle_message(app: &AppHandle, json: &str) {
    let Some(command) = parse_message(json) else {
        return;
    };
    let state = app.state::<AppState>();
    match command {
        ShellCommand::Window(action) => window_action(app, action),
        ShellCommand::ServerRestart => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { restart_server(&app, Restart::Plain).await });
        }
        ShellCommand::ServerUpdate => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { update_server(&app).await });
        }
        // The grant alone is too short-lived for the server's open round-trip, so the shell raises VS Code itself.
        ShellCommand::EditorAllowForeground => {
            crate::foreground::allow_any_foreground();
            crate::foreground::raise_editor_soon(app);
        }
        ShellCommand::ExplorerAllowForeground => crate::foreground::allow_any_foreground(),
        ShellCommand::ConfirmReady => {
            if let Ok(mut confirms) = state.confirms.lock() {
                confirms.page_ready();
            }
        }
        ShellCommand::ConfirmAnswer { id, answer } => {
            if let Ok(mut confirms) = state.confirms.lock() {
                confirms.answer(&id, answer);
            }
        }
    }
}

// WebView2 objects live on the main thread, so every call reaches them through with_webview.
fn with_core(app: &AppHandle, action: impl FnOnce(ICoreWebView2) + Send + 'static) {
    let Some(window) = app.get_webview_window(MAIN_LABEL) else {
        return;
    };
    let _ = window.with_webview(move |webview| {
        if let Ok(core) = unsafe { webview.controller().CoreWebView2() } {
            action(core);
        }
    });
}

pub fn post_json(app: &AppHandle, json: String) {
    with_core(app, move |core| {
        let _ = unsafe { core.PostWebMessageAsJson(&HSTRING::from(json)) };
    });
}

pub fn navigate_app(app: &AppHandle) {
    let port = app.state::<AppState>().port;
    let (Some(window), Ok(url)) = (
        app.get_webview_window(MAIN_LABEL),
        Url::parse(&format!("http://localhost:{port}/")),
    ) else {
        return;
    };
    let _ = window.navigate(url);
}

pub fn show_error_page(app: &AppHandle, result: ServerStartResult) {
    let state = app.state::<AppState>();
    let has_configured_dir = state
        .settings
        .lock()
        .map(|settings| settings.server_dir.is_some())
        .unwrap_or(false);
    let html = error_page(&state.text, result, &state.log_path, has_configured_dir);
    with_core(app, move |core| {
        let _ = unsafe { core.NavigateToString(&HSTRING::from(html)) };
    });
}

// In the app's own dialog when the app page is up; a message box when it is not (server down, error page).
pub async fn confirm(
    app: &AppHandle,
    title: &str,
    message: &str,
    confirm_label: &str,
    cancel_label: Option<&str>,
) -> bool {
    let state = app.state::<AppState>();
    let is_page_ready = state
        .confirms
        .lock()
        .map(|confirms| confirms.is_page_ready())
        .unwrap_or(false);
    if !is_page_ready || app.get_webview_window(MAIN_LABEL).is_none() {
        return message_box(app, title, message, cancel_label.is_some()).await;
    }

    show_window(app);
    let Ok((id, receiver)) = state.confirms.lock().map(|mut confirms| confirms.ask()) else {
        return false;
    };
    post_json(
        app,
        confirm_message(&id, title, message, confirm_label, cancel_label),
    );
    receiver.await.unwrap_or(false)
}

// A notice (no cancel button) shows OK only and answers false, as the .NET shell did.
async fn message_box(app: &AppHandle, title: &str, message: &str, is_question: bool) -> bool {
    let owner = app
        .get_webview_window(MAIN_LABEL)
        .filter(|window| window.is_visible().unwrap_or(false))
        .and_then(|window| window.hwnd().ok())
        .map_or(0, |hwnd| hwnd.0 as isize);
    let (title, message) = (HSTRING::from(title), HSTRING::from(message));
    let style = if is_question {
        MB_YESNO | MB_ICONQUESTION
    } else {
        MB_OK | MB_ICONWARNING
    };
    tauri::async_runtime::spawn_blocking(move || {
        let owner = HWND(owner as *mut c_void);
        let answer = unsafe { MessageBoxW(Some(owner), &message, &title, style) };
        is_question && answer == IDYES
    })
    .await
    .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_PERMISSION_KIND_CAMERA;

    #[test]
    fn grants_notifications_and_clipboard_read_only() {
        assert!(is_granted_permission(
            COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS
        ));
        assert!(is_granted_permission(
            COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ
        ));
        assert!(!is_granted_permission(COREWEBVIEW2_PERMISSION_KIND_CAMERA));
    }
}
