use std::path::Path;

use crate::paths::Language;
use crate::server::ServerStartResult;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ShellStrings {
    pub open_workmate: String,
    pub start_with_windows: String,
    pub quit: String,
    pub error_title: String,
    pub error_no_server_dir: String,
    pub error_no_server: String,
    pub error_timed_out: String,
    pub error_log_path: String,
    pub build_and_restart: String,
    pub build_and_restart_confirm: String,
    pub building: String,
    pub server_restarted: String,
    pub build_failed: String,
    pub update_app: String,
    pub update_app_confirm: String,
    pub update_app_no_script: String,
    pub update_app_up_to_date: String,
    pub update_app_available: String,
    pub update_app_failed: String,
    pub update_app_hash_mismatch: String,
    pub update_found_repo: String,
    pub update_found_release: String,
    pub update_repo_confirm: String,
    pub update_repo_dirty: String,
    pub update_npm_install_failed: String,
    pub auto_restart_server: String,
    pub server_restarted_automatically: String,
    pub server_restart_failed: String,
    pub build_and_restart_action: String,
    pub update_app_action: String,
    pub cancel: String,
    pub ok: String,
}

impl ShellStrings {
    pub fn for_language(language: Language) -> Self {
        match language {
            Language::En => Self::english(),
            Language::Vi => Self::vietnamese(),
        }
    }

    fn english() -> Self {
        Self {
            open_workmate: "Open Workmate".to_string(),
            start_with_windows: "Start with Windows".to_string(),
            quit: "Quit".to_string(),
            error_title: "Workmate could not start".to_string(),
            error_no_server_dir: "The Workmate server folder was not found. Set serverDir in desktop.json or run npm run build.".to_string(),
            error_no_server: "The Workmate server was not found in this installation. Reinstall Workmate.".to_string(),
            error_timed_out: "The Workmate server did not answer in time.".to_string(),
            error_log_path: "Server log".to_string(),
            build_and_restart: "Build && restart server".to_string(),
            build_and_restart_confirm: "Build Workmate and restart the server? Running Claude sessions will be stopped.".to_string(),
            building: "Building Workmate...".to_string(),
            server_restarted: "Server restarted.".to_string(),
            build_failed: "Build failed; the old server keeps running. Log: {path}".to_string(),
            update_app: "Update desktop app".to_string(),
            update_app_confirm: "Build and reinstall the desktop app and reopen it? The window closes for a moment; the server keeps running.".to_string(),
            update_app_no_script: "The install script was not found in the Workmate folder (deploy/windows/install-desktop.ps1).".to_string(),
            update_app_up_to_date: "Workmate is already up to date (v{version}).".to_string(),
            update_app_available: "Workmate v{latest} is available (you have v{current}). Download and install it? The window closes for a moment; the server restarts.".to_string(),
            update_app_failed: "The update failed: {error}".to_string(),
            update_app_hash_mismatch: "The downloaded installer did not match its checksum and was deleted.".to_string(),
            update_found_repo: "{count} new changes to Workmate are on GitHub. Click to update.".to_string(),
            update_found_release: "Workmate v{latest} is available. Click to update.".to_string(),
            update_repo_confirm: "{count} new changes to Workmate are on GitHub. Pull them, build and restart the server? Running Claude sessions stop. If the desktop app changed too, it reinstalls and reopens.".to_string(),
            update_repo_dirty: "The Workmate folder has uncommitted changes, so the update was not pulled. Commit or stash them, then update again.".to_string(),
            update_npm_install_failed: "npm install failed; the server runs on what was there before. Log: {path}".to_string(),
            auto_restart_server: "Restart the server if it stops".to_string(),
            server_restarted_automatically: "The server had stopped; it is running again.".to_string(),
            server_restart_failed: "The server stopped and could not be started again. Log: {path}".to_string(),
            build_and_restart_action: "Build and restart".to_string(),
            update_app_action: "Update".to_string(),
            cancel: "Cancel".to_string(),
            ok: "OK".to_string(),
        }
    }

    fn vietnamese() -> Self {
        Self {
            open_workmate: "Mở Workmate".to_string(),
            start_with_windows: "Khởi động cùng Windows".to_string(),
            quit: "Thoát".to_string(),
            error_title: "Workmate không khởi động được".to_string(),
            error_no_server_dir: "Không tìm thấy thư mục server của Workmate. Đặt serverDir trong desktop.json hoặc chạy npm run build.".to_string(),
            error_no_server: "Không tìm thấy server của Workmate trong bản cài này. Hãy cài lại Workmate.".to_string(),
            error_timed_out: "Server của Workmate không phản hồi kịp.".to_string(),
            error_log_path: "Nhật ký server".to_string(),
            build_and_restart: "Build && khởi động lại server".to_string(),
            build_and_restart_confirm: "Build Workmate rồi khởi động lại server? Các phiên Claude đang chạy sẽ bị dừng.".to_string(),
            building: "Đang build Workmate...".to_string(),
            server_restarted: "Đã khởi động lại server.".to_string(),
            build_failed: "Build lỗi, server cũ vẫn chạy. Log: {path}".to_string(),
            update_app: "Cập nhật app desktop".to_string(),
            update_app_confirm: "Build và cài lại app desktop rồi mở lại? Cửa sổ sẽ tắt một lát, server vẫn chạy.".to_string(),
            update_app_no_script: "Không tìm thấy script cài trong thư mục Workmate (deploy/windows/install-desktop.ps1).".to_string(),
            update_app_up_to_date: "Workmate đã là bản mới nhất (v{version}).".to_string(),
            update_app_available: "Có Workmate v{latest} (đang dùng v{current}). Tải và cài? Cửa sổ sẽ tắt một lát, server sẽ chạy lại.".to_string(),
            update_app_failed: "Cập nhật lỗi: {error}".to_string(),
            update_app_hash_mismatch: "Bản cài tải về không khớp mã kiểm tra nên đã bị xóa.".to_string(),
            update_found_repo: "Có {count} thay đổi mới của Workmate trên GitHub. Bấm để cập nhật.".to_string(),
            update_found_release: "Đã có Workmate v{latest}. Bấm để cập nhật.".to_string(),
            update_repo_confirm: "Có {count} thay đổi mới của Workmate trên GitHub. Tải về, build và khởi động lại server? Các phiên Claude đang chạy sẽ dừng. Nếu app desktop cũng đổi, app sẽ được cài lại và mở lại.".to_string(),
            update_repo_dirty: "Thư mục Workmate có thay đổi chưa commit nên chưa tải bản cập nhật. Hãy commit hoặc stash rồi cập nhật lại.".to_string(),
            update_npm_install_failed: "npm install bị lỗi, server vẫn chạy bản trước đó. Log: {path}".to_string(),
            auto_restart_server: "Tự chạy lại server khi dừng".to_string(),
            server_restarted_automatically: "Server đã dừng và vừa được chạy lại.".to_string(),
            server_restart_failed: "Server đã dừng và không chạy lại được. Log: {path}".to_string(),
            build_and_restart_action: "Build và khởi động lại".to_string(),
            update_app_action: "Cập nhật".to_string(),
            cancel: "Hủy".to_string(),
            ok: "OK".to_string(),
        }
    }
}

// Menu labels double the ampersand to show a literal one; a dialog title shows it once.
pub fn dialog_title(menu_label: &str) -> String {
    menu_label.replace("&&", "&")
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

// has_configured_dir: desktop.json names a serverDir, so the "fix serverDir" hint applies; otherwise reinstall.
pub fn error_page(
    text: &ShellStrings,
    result: ServerStartResult,
    log_path: &Path,
    has_configured_dir: bool,
) -> String {
    let message = if result != ServerStartResult::NoServerDir {
        &text.error_timed_out
    } else if has_configured_dir {
        &text.error_no_server_dir
    } else {
        &text.error_no_server
    };
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><style>\
         body{{font-family:Segoe UI,sans-serif;margin:48px;color:#222}}code{{background:#eee;padding:2px 6px}}\
         </style></head><body><h2>{title}</h2><p>{message}</p><p>{log_label}: <code>{log}</code></p></body></html>",
        title = escape_html(&text.error_title),
        message = escape_html(message),
        log_label = escape_html(&text.error_log_path),
        log = escape_html(&log_path.display().to_string()),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::paths::Language;

    #[test]
    fn strings_follow_the_language_and_the_update_confirm_says_reinstall() {
        assert_eq!(ShellStrings::for_language(Language::En).quit, "Quit");
        assert_eq!(ShellStrings::for_language(Language::Vi).quit, "Thoát");
        assert!(ShellStrings::for_language(Language::En)
            .update_app_confirm
            .starts_with("Build and reinstall"));
        assert!(ShellStrings::for_language(Language::Vi)
            .update_app_confirm
            .starts_with("Build và cài lại"));
    }

    #[test]
    fn dialog_title_replaces_the_menu_ampersand_pair() {
        let text = ShellStrings::for_language(Language::En);
        assert_eq!(text.build_and_restart, "Build && restart server");
        assert_eq!(
            dialog_title(&text.build_and_restart),
            "Build & restart server"
        );
    }

    #[test]
    fn error_page_escapes_html_and_names_the_log() {
        let mut text = ShellStrings::for_language(Language::En).clone();
        text.error_title = "<b>Title</b>".to_string();
        let page = error_page(
            &text,
            ServerStartResult::TimedOut,
            Path::new(r"C:\logs\<x>&y.log"),
            false,
        );
        assert!(page.contains("&lt;b&gt;Title&lt;/b&gt;"));
        assert!(page.contains(r"C:\logs\&lt;x&gt;&amp;y.log"));
        assert!(page.contains(&text.error_timed_out));
        assert!(page.contains("Server log"));
        assert!(!page.contains("<b>Title"));

        let configured = error_page(
            &text,
            ServerStartResult::NoServerDir,
            Path::new("log"),
            true,
        );
        assert!(configured.contains(&text.error_no_server_dir));
        let missing = error_page(
            &text,
            ServerStartResult::NoServerDir,
            Path::new("log"),
            false,
        );
        assert!(missing.contains(&text.error_no_server));
    }
}
