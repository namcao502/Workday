use std::path::Path;
use std::time::Duration;

use tauri::AppHandle;
use windows::core::{BOOL, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::System::Threading::{
    AttachThreadInput, GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW,
    PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::WindowsAndMessaging::{
    AllowSetForegroundWindow, BringWindowToTop, EnumWindows, GetForegroundWindow, GetWindow,
    GetWindowTextLengthW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, SetForegroundWindow,
    ShowWindow, ASFW_ANY, GW_OWNER, SW_RESTORE,
};

const EDITOR_RAISE_DELAY: Duration = Duration::from_millis(500);
const EDITOR_PROCESS_NAME: &str = "Code.exe";

// The shell is the foreground window, so it may let any process (VS Code, Explorer) come to the front.
pub fn allow_any_foreground() {
    let _ = unsafe { AllowSetForegroundWindow(ASFW_ANY) };
}

// Give VS Code a moment to open the file and surface its window, then force that window to the front.
pub fn raise_editor_soon(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(EDITOR_RAISE_DELAY).await;
        let _ = app.run_on_main_thread(|| {
            if let Some(editor) = find_editor_window() {
                force_foreground(editor);
            }
        });
    });
}

fn process_file_name(process_id: u32) -> Option<String> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process_id).ok()?;
        let mut buffer = [0u16; 1024];
        let mut length = buffer.len() as u32;
        let result = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &mut length,
        );
        let _ = CloseHandle(process);
        result.ok()?;
        let path = String::from_utf16_lossy(&buffer[..length as usize]);
        Path::new(&path)
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
    }
}

// A main window: visible, titled and not owned by another window (VS Code's tooltips and popups are owned).
fn is_editor_main_window(window: HWND) -> bool {
    unsafe {
        if !IsWindowVisible(window).as_bool() || GetWindowTextLengthW(window) == 0 {
            return false;
        }
        if GetWindow(window, GW_OWNER).is_ok_and(|owner| !owner.is_invalid()) {
            return false;
        }
        let mut process_id = 0u32;
        GetWindowThreadProcessId(window, Some(&mut process_id));
        process_file_name(process_id)
            .is_some_and(|name| name.eq_ignore_ascii_case(EDITOR_PROCESS_NAME))
    }
}

unsafe extern "system" fn collect_editor_window(window: HWND, found: LPARAM) -> BOOL {
    if is_editor_main_window(window) {
        // SAFETY: found points at the Option<HWND> owned by find_editor_window for the whole enumeration.
        let found = unsafe { &mut *(found.0 as *mut Option<HWND>) };
        *found = Some(window);
        return BOOL(0);
    }
    BOOL(1)
}

fn find_editor_window() -> Option<HWND> {
    let mut found: Option<HWND> = None;
    let _ = unsafe {
        EnumWindows(
            Some(collect_editor_window),
            LPARAM(&mut found as *mut Option<HWND> as isize),
        )
    };
    found
}

// Attach to the foreground thread's input so Windows lets SetForegroundWindow through its block.
fn force_foreground(window: HWND) {
    unsafe {
        if IsIconic(window).as_bool() {
            let _ = ShowWindow(window, SW_RESTORE);
        }
        let current_thread = GetCurrentThreadId();
        let foreground_thread = GetWindowThreadProcessId(GetForegroundWindow(), None);
        let _ = AttachThreadInput(current_thread, foreground_thread, true);
        let _ = SetForegroundWindow(window);
        let _ = BringWindowToTop(window);
        let _ = AttachThreadInput(current_thread, foreground_thread, false);
    }
}
