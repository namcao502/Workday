use std::cell::RefCell;
use std::sync::atomic::{AtomicU64, Ordering};

use tauri::AppHandle;
use tauri_winrt_notification::Toast;
use webview2_com::take_pwstr;
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Notification;
use windows::core::PWSTR;

use crate::window::show_window;

const TOAST_TITLE: &str = "Workday";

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

fn show_toast(app: &AppHandle, body: &str, id: u64) -> bool {
    let clicked_app = app.clone();
    let dismissed_app = app.clone();
    Toast::new(&app_id(app))
        .title(TOAST_TITLE)
        .text1(body)
        .on_activated(move |_| {
            let app = clicked_app.clone();
            let _ = clicked_app.run_on_main_thread(move || {
                show_window(&app);
                if let Some(notification) = take_current(id) {
                    let _ = unsafe { notification.ReportClicked() };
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
        show_toast(&app_, &body, id);
    });
}

// Runs on the main thread, from WebView2's NotificationReceived.
pub fn show_web_notification(app: &AppHandle, notification: ICoreWebView2Notification) {
    let body = unsafe {
        let mut body = PWSTR::null();
        if notification.Body(&mut body).is_err() {
            return;
        }
        take_pwstr(body)
    };
    let id = NEXT_TOAST_ID.fetch_add(1, Ordering::SeqCst);
    CURRENT.with(|current| *current.borrow_mut() = Some((id, notification.clone())));
    if show_toast(app, &body, id) {
        let _ = unsafe { notification.ReportShown() };
    }
}
