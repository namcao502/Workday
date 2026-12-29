use std::cell::RefCell;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use tauri::AppHandle;
use tauri_winrt_notification::Toast;
use webview2_com::take_pwstr;
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Notification;
use windows::core::PWSTR;

use crate::window::show_window;

const TOAST_TITLE: &str = "Workmate";

static NEXT_TOAST_ID: AtomicU64 = AtomicU64::new(1);

thread_local! {
    // The web notification behind the last toast; COM objects stay on the main thread that created them.
    static CURRENT: RefCell<Option<(u64, ICoreWebView2Notification)>> = const { RefCell::new(None) };
}

// An unregistered AppUserModelID shows nothing, and only the installed shortcut registers ours.
fn app_id(app: &AppHandle) -> String {
    if cfg!(debug_assertions) {
        Toast::POWERSHELL_APP_ID.to_string()
    } else {
        app.config().identifier.clone()
    }
}

fn take_current(id: u64) -> Option<ICoreWebView2Notification> {
    CURRENT.with(|current| {
        let mut current = current.borrow_mut();
        let is_match = matches!(current.as_ref(), Some((current_id, _)) if *current_id == id);
        if is_match {
            current.take().map(|(_, notification)| notification)
        } else {
            None
        }
    })
}

// A web notification carries its text in the title (the client passes it there) and maybe a body.
fn toast_lines(title: &str, body: &str) -> (String, String) {
    let (title, body) = (title.trim(), body.trim());
    if title.is_empty() {
        (TOAST_TITLE.to_string(), body.to_string())
    } else {
        (title.to_string(), body.to_string())
    }
}

pub type ToastAction = Arc<dyn Fn(&AppHandle) + Send + Sync>;

fn show_toast(
    app: &AppHandle,
    title: &str,
    body: &str,
    id: u64,
    on_click: Option<ToastAction>,
) -> bool {
    let clicked_app = app.clone();
    let dismissed_app = app.clone();
    let (title, body) = toast_lines(title, body);
    Toast::new(&app_id(app))
        .title(&title)
        .text1(&body)
        .on_activated(move |_| {
            let app = clicked_app.clone();
            let on_click = on_click.clone();
            let _ = clicked_app.run_on_main_thread(move || {
                show_window(&app);
                if let Some(notification) = take_current(id) {
                    let _ = unsafe { notification.ReportClicked() };
                }
                if let Some(action) = &on_click {
                    action(&app);
                }
            });
            Ok(())
        })
        .on_dismissed(move |_| {
            let _ = dismissed_app.run_on_main_thread(move || {
                if let Some(notification) = take_current(id) {
                    let _ = unsafe { notification.ReportClosed() };
                }
            });
            Ok(())
        })
        .show()
        .is_ok()
}

// A plain toast; it drops the web notification held for the last one, so a click is not reported to it.
pub fn notify(app: &AppHandle, body: &str) {
    let app_ = app.clone();
    let body = body.to_string();
    let _ = app.run_on_main_thread(move || {
        CURRENT.with(|current| current.borrow_mut().take());
        let id = NEXT_TOAST_ID.fetch_add(1, Ordering::SeqCst);
        show_toast(&app_, "", &body, id, None);
    });
}

// A toast that runs `on_click` (after showing the window) when it is clicked.
pub fn notify_then(app: &AppHandle, body: &str, on_click: ToastAction) {
    let app_ = app.clone();
    let body = body.to_string();
    let _ = app.run_on_main_thread(move || {
        CURRENT.with(|current| current.borrow_mut().take());
        let id = NEXT_TOAST_ID.fetch_add(1, Ordering::SeqCst);
        show_toast(&app_, "", &body, id, Some(on_click));
    });
}

// Runs on the main thread, from WebView2's NotificationReceived.
pub fn show_web_notification(app: &AppHandle, notification: ICoreWebView2Notification) {
    let (title, body) = unsafe {
        let mut title = PWSTR::null();
        let mut body = PWSTR::null();
        if notification.Title(&mut title).is_err() || notification.Body(&mut body).is_err() {
            return;
        }
        (take_pwstr(title), take_pwstr(body))
    };
    let id = NEXT_TOAST_ID.fetch_add(1, Ordering::SeqCst);
    CURRENT.with(|current| *current.borrow_mut() = Some((id, notification.clone())));
    if show_toast(app, &title, &body, id, None) {
        let _ = unsafe { notification.ReportShown() };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn toast_shows_the_web_notification_title_and_body() {
        assert_eq!(
            toast_lines("PROJ-1 moved to Done", ""),
            ("PROJ-1 moved to Done".to_string(), String::new())
        );
        assert_eq!(
            toast_lines("New message", "Hello"),
            ("New message".to_string(), "Hello".to_string())
        );
    }

    #[test]
    fn toast_falls_back_to_the_app_name_without_a_title() {
        assert_eq!(
            toast_lines("  ", "Server restarted"),
            ("Workmate".to_string(), "Server restarted".to_string())
        );
    }
}
