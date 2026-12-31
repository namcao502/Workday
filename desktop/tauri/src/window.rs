use std::sync::atomic::Ordering;

use tauri::window::Color;
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

use crate::actions::AppState;
use crate::messages::WindowAction;
use crate::paths::Theme;
use crate::settings::WindowBounds;

pub const MAIN_LABEL: &str = "main";

const DEFAULT_WIDTH: i32 = 1280;
const DEFAULT_HEIGHT: i32 = 800;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

// wry's own WebMessageReceived handler fails on a non-string message, and WebView2 then skips the
// shell's handler; so the page's object messages are sent as JSON text.
const INIT_SCRIPT: &str = "window.__workmateDesktop = true;
window.__workmateDesktopCanUpdate = true;
(() => {
  const webview = window.chrome && window.chrome.webview;
  if (!webview) { return; }
  const post = webview.postMessage.bind(webview);
  webview.postMessage = (message) => post(typeof message === 'string' ? message : JSON.stringify(message));
})();";

pub fn initial_bounds(
    saved: Option<&WindowBounds>,
    monitors: &[Rect],
    primary: Rect,
) -> (Rect, bool) {
    if let Some(saved) = saved {
        let rect = Rect {
            x: saved.x,
            y: saved.y,
            width: saved.width,
            height: saved.height,
        };
        if monitors.iter().any(|monitor| intersects(monitor, &rect)) {
            // A screen-filling restore size would make "restore" a no-op; use the default on that screen.
            return match filled_monitor(&rect, monitors) {
                Some(monitor) => (default_rect(monitor), saved.maximized),
                None => (rect, saved.maximized),
            };
        }
    }
    (default_rect(primary), false)
}

fn default_rect(monitor: Rect) -> Rect {
    let width = DEFAULT_WIDTH.min(monitor.width);
    let height = DEFAULT_HEIGHT.min(monitor.height);
    Rect {
        x: monitor.x + (monitor.width - width) / 2,
        y: monitor.y + (monitor.height - height) / 2,
        width,
        height,
    }
}

// The monitor under the rect's centre, when the rect is at least its work area's size (a maximized window's
// rect spills 8px onto its neighbours, so the centre picks the right one).
fn filled_monitor(rect: &Rect, monitors: &[Rect]) -> Option<Rect> {
    let (center_x, center_y) = (rect.x + rect.width / 2, rect.y + rect.height / 2);
    monitors
        .iter()
        .find(|monitor| {
            center_x >= monitor.x
                && center_x < monitor.x + monitor.width
                && center_y >= monitor.y
                && center_y < monitor.y + monitor.height
        })
        .filter(|monitor| rect.width >= monitor.width && rect.height >= monitor.height)
        .copied()
}

pub fn fills_a_work_area(rect: &Rect, monitors: &[Rect]) -> bool {
    filled_monitor(rect, monitors).is_some()
}

// A shared edge is not an overlap, as with .NET's Rectangle.IntersectsWith.
fn intersects(a: &Rect, b: &Rect) -> bool {
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

fn to_rect(area: &tauri::PhysicalRect<i32, u32>) -> Rect {
    let to_i32 = |value: u32| i32::try_from(value).unwrap_or(i32::MAX);
    Rect {
        x: area.position.x,
        y: area.position.y,
        width: to_i32(area.size.width),
        height: to_i32(area.size.height),
    }
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN_LABEL)
}

// Built hidden, so the saved bounds apply before the first paint; a --minimized start stays hidden.
pub fn create_main_window(
    app: &AppHandle,
    theme: Theme,
    is_start_minimized: bool,
) -> tauri::Result<WebviewWindow> {
    let state = app.state::<AppState>();
    let background = match theme {
        Theme::Dark => Color(0x19, 0x19, 0x19, 0xff),
        Theme::Light => Color(0xff, 0xff, 0xff, 0xff),
    };
    let builder = WebviewWindowBuilder::new(app, MAIN_LABEL, WebviewUrl::App("index.html".into()))
        .title("Workmate")
        .decorations(false)
        .shadow(true)
        .background_color(background)
        .data_directory(state.data_dir.join("desktop").join("webview"))
        .initialization_script(INIT_SCRIPT)
        // Tauri's own handler swallows WebView2's drag events on Windows, which kills the page's HTML5 drag and drop
        // (reordering workspace tabs, dropping a file on the chat). The shell does not use Tauri's DragDropEvent.
        .disable_drag_drop_handler()
        .visible(false);
    let window = crate::bridge::configure_builder(app, builder).build()?;
    set_taskbar_icon(&window);

    apply_bounds(&state, &window);
    let event_app = app.clone();
    window.on_window_event(move |event| handle_window_event(&event_app, event));
    crate::bridge::attach(app, &window);
    if !is_start_minimized {
        show_window(app);
    }
    Ok(window)
}

// Tauri sets only the small icon; the taskbar reads the big one and shows a blank icon without it.
fn set_taskbar_icon(window: &WebviewWindow) {
    use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{SendMessageW, ICON_BIG, WM_SETICON};

    let (Ok(hwnd), Some(icon)) = (window.hwnd(), load_app_icon()) else {
        return;
    };
    unsafe {
        SendMessageW(
            HWND(hwnd.0),
            WM_SETICON,
            Some(WPARAM(ICON_BIG as usize)),
            Some(LPARAM(icon.0 as isize)),
        );
    }
}

// The exe's icon resource at the system's large icon size; Windows keeps it for the process lifetime.
fn load_app_icon() -> Option<windows::Win32::UI::WindowsAndMessaging::HICON> {
    use windows::core::PCWSTR;
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, LoadImageW, HICON, IMAGE_ICON, LR_DEFAULTCOLOR, SM_CXICON, SM_CYICON,
    };

    unsafe {
        let module = GetModuleHandleW(PCWSTR::null()).ok()?;
        let resource =
            PCWSTR(tauri::utils::platform::WINDOWS_APP_ICON_RESOURCE_ID as usize as *const u16);
        let handle = LoadImageW(
            Some(module.into()),
            resource,
            IMAGE_ICON,
            GetSystemMetrics(SM_CXICON),
            GetSystemMetrics(SM_CYICON),
            LR_DEFAULTCOLOR,
        )
        .ok()?;
        Some(HICON(handle.0))
    }
}

fn apply_bounds(state: &AppState, window: &WebviewWindow) {
    let monitors: Vec<Rect> = window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|monitor| to_rect(monitor.work_area()))
        .collect();
    let fallback = Rect {
        x: 0,
        y: 0,
        width: DEFAULT_WIDTH,
        height: DEFAULT_HEIGHT,
    };
    let primary = window
        .primary_monitor()
        .ok()
        .flatten()
        .map(|monitor| to_rect(monitor.work_area()))
        .or_else(|| monitors.first().copied())
        .unwrap_or(fallback);
    let saved = state
        .settings
        .lock()
        .ok()
        .and_then(|settings| settings.window.clone());
    let (rect, is_maximized) = initial_bounds(saved.as_ref(), &monitors, primary);

    let _ = window.set_position(PhysicalPosition::new(rect.x, rect.y));
    let width = u32::try_from(rect.width.max(1)).unwrap_or(1);
    let height = u32::try_from(rect.height.max(1)).unwrap_or(1);
    let _ = window.set_size(PhysicalSize::new(width, height));
    if let Ok(mut normal_bounds) = state.normal_bounds.lock() {
        *normal_bounds = Some(rect);
    }
    state
        .is_maximize_pending
        .store(is_maximized, Ordering::SeqCst);
}

// Show, restore from minimized (SW_RESTORE keeps a minimized maximized window maximized) and focus.
pub fn show_window(app: &AppHandle) {
    let Some(window) = main_window(app) else {
        return;
    };
    let _ = window.show();
    if window.is_minimized().unwrap_or(false) {
        let _ = window.unminimize();
    }
    if app
        .state::<AppState>()
        .is_maximize_pending
        .swap(false, Ordering::SeqCst)
    {
        let _ = window.maximize();
    }
    let _ = window.set_focus();
}

// The X button and the page's close both hide to the tray; only Quit ends the app.
pub fn hide_window(app: &AppHandle) {
    save_bounds(app);
    if let Some(window) = main_window(app) {
        let _ = window.hide();
    }
}

pub fn save_bounds(app: &AppHandle) {
    let Some(window) = main_window(app) else {
        return;
    };
    let state = app.state::<AppState>();
    let is_maximized =
        window.is_maximized().unwrap_or(false) || state.is_maximize_pending.load(Ordering::SeqCst);
    let Some(rect) = state.normal_bounds.lock().ok().and_then(|bounds| *bounds) else {
        return;
    };
    let Ok(mut settings) = state.settings.lock() else {
        return;
    };
    settings.window = Some(WindowBounds {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        maximized: is_maximized,
    });
    // Losing the window position is harmless; never block hiding or quitting on it.
    let _ = settings.save(&state.data_dir);
}

fn track_normal_bounds(app: &AppHandle, window: &WebviewWindow) {
    let is_normal =
        !window.is_maximized().unwrap_or(true) && !window.is_minimized().unwrap_or(true);
    if !is_normal || !window.is_visible().unwrap_or(false) {
        return;
    }
    // set_size takes the inner size, so the inner size is what gets saved; the outer one grew each launch.
    let (Ok(position), Ok(size)) = (window.outer_position(), window.inner_size()) else {
        return;
    };
    let to_i32 = |value: u32| i32::try_from(value).unwrap_or(i32::MAX);
    let rect = Rect {
        x: position.x,
        y: position.y,
        width: to_i32(size.width),
        height: to_i32(size.height),
    };
    // On the way into maximized, Resized can fire before is_maximized turns true; that rect is not a restore size.
    let monitors: Vec<Rect> = window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|monitor| to_rect(monitor.work_area()))
        .collect();
    if fills_a_work_area(&rect, &monitors) {
        return;
    }
    if let Ok(mut normal_bounds) = app.state::<AppState>().normal_bounds.lock() {
        *normal_bounds = Some(rect);
    }
}

fn handle_window_event(app: &AppHandle, event: &WindowEvent) {
    match event {
        WindowEvent::CloseRequested { api, .. } => {
            if !app.state::<AppState>().is_quitting.load(Ordering::SeqCst) {
                api.prevent_close();
                hide_window(app);
            }
        }
        WindowEvent::Resized(_) => {
            if let Some(window) = main_window(app) {
                track_normal_bounds(app, &window);
            }
            post_window_state(app, false);
        }
        WindowEvent::Moved(_) => {
            if let Some(window) = main_window(app) {
                track_normal_bounds(app, &window);
            }
        }
        WindowEvent::ThemeChanged(_) => crate::tray_icon::refresh(app),
        _ => {}
    }
}

// A forced post repeats the state for a page that has not heard it yet.
pub fn post_window_state(app: &AppHandle, is_forced: bool) {
    let Some(window) = main_window(app) else {
        return;
    };
    let is_maximized = window.is_maximized().unwrap_or(false);
    let state = app.state::<AppState>();
    let Ok(mut last_posted) = state.last_posted_maximized.lock() else {
        return;
    };
    if !is_forced && *last_posted == Some(is_maximized) {
        return;
    }
    *last_posted = Some(is_maximized);
    let message = serde_json::json!({ "type": "windowState", "maximized": is_maximized });
    crate::bridge::post_json(app, message.to_string());
}

pub fn window_action(app: &AppHandle, action: WindowAction) {
    let Some(window) = main_window(app) else {
        return;
    };
    match action {
        WindowAction::Minimize => {
            let _ = window.minimize();
        }
        WindowAction::ToggleMaximize => {
            let _ = if window.is_maximized().unwrap_or(false) {
                window.unmaximize()
            } else {
                window.maximize()
            };
        }
        WindowAction::Close => hide_window(app),
        WindowAction::QueryState => post_window_state(app, true),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_app_icon_loads_from_the_exe_resource() {
        assert!(load_app_icon().is_some());
    }

    const PRIMARY: Rect = Rect {
        x: 0,
        y: 0,
        width: 1920,
        height: 1040,
    };
    const SECOND: Rect = Rect {
        x: 1920,
        y: 0,
        width: 2560,
        height: 1400,
    };

    fn saved(x: i32, y: i32, maximized: bool) -> WindowBounds {
        WindowBounds {
            x,
            y,
            width: 1000,
            height: 700,
            maximized,
        }
    }

    #[test]
    fn initial_bounds_keeps_saved_bounds_on_a_screen() {
        let on_second = saved(2000, 100, true);
        assert_eq!(
            initial_bounds(Some(&on_second), &[PRIMARY, SECOND], PRIMARY),
            (
                Rect {
                    x: 2000,
                    y: 100,
                    width: 1000,
                    height: 700
                },
                true
            )
        );

        // Only partly on the primary screen still counts.
        let partly = saved(-500, 50, false);
        assert_eq!(
            initial_bounds(Some(&partly), &[PRIMARY], PRIMARY),
            (
                Rect {
                    x: -500,
                    y: 50,
                    width: 1000,
                    height: 700
                },
                false
            )
        );
    }

    #[test]
    fn initial_bounds_centers_the_default_when_saved_is_off_screen_or_missing() {
        let centered = Rect {
            x: 320,
            y: 120,
            width: 1280,
            height: 800,
        };
        assert_eq!(initial_bounds(None, &[PRIMARY], PRIMARY), (centered, false));

        // The second monitor was unplugged; a maximized flag there does not carry over.
        let gone = saved(2000, 100, true);
        assert_eq!(
            initial_bounds(Some(&gone), &[PRIMARY], PRIMARY),
            (centered, false)
        );

        // Touching the edge is not on the screen.
        let touching = saved(1920, 0, false);
        assert_eq!(
            initial_bounds(Some(&touching), &[PRIMARY], PRIMARY),
            (centered, false)
        );
    }

    #[test]
    fn initial_bounds_replaces_saved_bounds_that_fill_the_screen() {
        // A maximized window's own rect, saved as its restore size: restoring it would fill the screen again.
        let full = WindowBounds {
            x: -8,
            y: -8,
            width: 1920,
            height: 1040,
            maximized: true,
        };
        assert_eq!(
            initial_bounds(Some(&full), &[PRIMARY, SECOND], PRIMARY),
            (
                Rect {
                    x: 320,
                    y: 120,
                    width: 1280,
                    height: 800
                },
                true
            )
        );

        // Centred on the monitor it filled, not the primary one.
        let full_on_second = WindowBounds {
            x: 1912,
            y: -8,
            width: 2560,
            height: 1400,
            maximized: true,
        };
        assert_eq!(
            initial_bounds(Some(&full_on_second), &[PRIMARY, SECOND], PRIMARY),
            (
                Rect {
                    x: 1920 + 640,
                    y: 300,
                    width: 1280,
                    height: 800
                },
                true
            )
        );
    }

    #[test]
    fn fills_a_work_area_only_when_the_rect_is_as_large_as_its_monitor() {
        let maximized = Rect {
            x: -8,
            y: -8,
            width: 1920,
            height: 1040,
        };
        assert!(fills_a_work_area(&maximized, &[PRIMARY, SECOND]));
        let normal = Rect {
            x: 100,
            y: 100,
            width: 1280,
            height: 800,
        };
        assert!(!fills_a_work_area(&normal, &[PRIMARY, SECOND]));
        // As wide as the primary screen but on the larger second one: still a normal window there.
        let wide_on_second = Rect {
            x: 2000,
            y: 0,
            width: 1920,
            height: 1040,
        };
        assert!(!fills_a_work_area(&wide_on_second, &[PRIMARY, SECOND]));
    }

    #[test]
    fn initial_bounds_shrinks_the_default_to_a_small_screen() {
        let small = Rect {
            x: 100,
            y: 50,
            width: 1024,
            height: 728,
        };
        assert_eq!(
            initial_bounds(None, &[small], small),
            (
                Rect {
                    x: 100,
                    y: 50,
                    width: 1024,
                    height: 728
                },
                false
            )
        );
    }
}
