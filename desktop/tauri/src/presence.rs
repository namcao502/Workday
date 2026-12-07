// Tells the server whether the user is at this PC, so phone pushes wait while they are, as Teams does.

use std::ffi::c_void;
use std::time::{Duration, Instant};

use serde_json::json;
use windows::core::PWSTR;
use windows::Win32::System::RemoteDesktop::{
    WTSFreeMemory, WTSQuerySessionInformationW, WTSSessionInfoEx, WTSINFOEXW,
    WTS_CURRENT_SERVER_HANDLE, WTS_CURRENT_SESSION, WTS_SESSIONSTATE_LOCK,
};
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

const LOCK_CHECK_INTERVAL: Duration = Duration::from_secs(5);
const REPORT_INTERVAL: Duration = Duration::from_secs(30);
const POST_TIMEOUT: Duration = Duration::from_secs(2);

pub fn idle_seconds_between(tick_count: u32, last_input_tick: u32) -> u32 {
    tick_count.wrapping_sub(last_input_tick) / 1000
}

fn idle_seconds() -> u32 {
    let mut info = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    if !unsafe { GetLastInputInfo(&mut info) }.as_bool() {
        return 0;
    }
    idle_seconds_between(unsafe { GetTickCount() }, info.dwTime)
}

fn is_session_locked() -> bool {
    let mut buffer = PWSTR::null();
    let mut byte_count = 0u32;
    unsafe {
        if WTSQuerySessionInformationW(
            Some(WTS_CURRENT_SERVER_HANDLE),
            WTS_CURRENT_SESSION,
            WTSSessionInfoEx,
            &mut buffer,
            &mut byte_count,
        )
        .is_err()
        {
            return false;
        }
        let info = &*(buffer.0 as *const WTSINFOEXW);
        let is_locked = info.Level == 1
            && info.Data.WTSInfoExLevel1.SessionFlags == WTS_SESSIONSTATE_LOCK as i32;
        WTSFreeMemory(buffer.0 as *mut c_void);
        is_locked
    }
}

// The server is down or restarting when this fails; the next tick reports again.
async fn report(url: String, is_locked: bool) {
    let body = json!({ "idleSeconds": idle_seconds(), "locked": is_locked });
    let _ = tauri::async_runtime::spawn_blocking(move || {
        ureq::AgentBuilder::new()
            .timeout(POST_TIMEOUT)
            .build()
            .post(&url)
            .set("Content-Type", "application/json")
            .send_string(&body.to_string())
            .is_ok()
    })
    .await;
}

// Checks the lock every 5 s and reports at once when it changes, otherwise every 30 s.
pub fn start(port: u16) {
    let url = format!("http://127.0.0.1:{port}/api/presence");
    tauri::async_runtime::spawn(async move {
        let mut last_locked: Option<bool> = None;
        let mut last_report = Instant::now();
        loop {
            let is_locked = is_session_locked();
            if last_locked != Some(is_locked) || last_report.elapsed() >= REPORT_INTERVAL {
                last_locked = Some(is_locked);
                last_report = Instant::now();
                report(url.clone(), is_locked).await;
            }
            tokio::time::sleep(LOCK_CHECK_INTERVAL).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn idle_seconds_between_returns_whole_seconds_since_the_last_input() {
        assert_eq!(idle_seconds_between(10_000, 10_000), 0);
        assert_eq!(idle_seconds_between(10_999, 10_000), 0);
        assert_eq!(idle_seconds_between(75_500, 10_000), 65);
    }

    #[test]
    fn idle_seconds_between_handles_a_wrapped_tick_count() {
        // The 32-bit tick count wraps after 49.7 days of uptime.
        assert_eq!(idle_seconds_between(2_000, u32::MAX - 2_999), 5);
    }
}
