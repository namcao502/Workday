use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Manager};

use crate::actions::{update_app, AppState};
use crate::notify::notify_then;
use crate::repo_update;
use crate::server::node_host::append_log;
use crate::server::source::ServerSource;
use crate::update::{evaluate_release, fetch_latest_release, ReleaseCheck};

// Long enough not to slow the start; the server and window come first.
const FIRST_CHECK_DELAY: Duration = Duration::from_secs(120);
const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Found {
    Commits(u32),
    Release(String),
}

// Each update is told once per run; more commits, or a newer release, are a new update.
pub fn should_tell(found: &Found, last_told: Option<&Found>) -> bool {
    match (found, last_told) {
        (Found::Commits(0), _) => false,
        (Found::Commits(count), Some(Found::Commits(told))) => count > told,
        (Found::Release(version), Some(Found::Release(told))) => version != told,
        _ => true,
    }
}

// Errors (offline, git missing) only reach update.log: a background check never interrupts.
async fn find_update(app: &AppHandle) -> Option<Found> {
    let state = app.state::<AppState>();
    let log = state.data_dir.join("desktop").join("update.log");
    let result = match state.server_source.clone() {
        Some(ServerSource::Repo { dir }) => tauri::async_runtime::spawn_blocking(move || {
            repo_update::check(&dir).map(Found::Commits)
        })
        .await
        .map_err(|error| error.to_string())
        .and_then(|checked| checked),
        Some(ServerSource::Bundled { .. }) => {
            let current = app.package_info().version.to_string();
            tauri::async_runtime::spawn_blocking(move || {
                fetch_latest_release().and_then(|json| evaluate_release(&json, &current))
            })
            .await
            .map_err(|error| error.to_string())
            .and_then(|checked| checked)
            .map(|checked| match checked {
                ReleaseCheck::Newer(asset) => Found::Release(asset.version),
                ReleaseCheck::UpToDate => Found::Commits(0),
            })
        }
        None => return None,
    };
    match result {
        Ok(found) => Some(found),
        Err(error) => {
            append_log(&log, &format!("update check failed: {error}"));
            None
        }
    }
}

fn tell(app: &AppHandle, found: &Found) {
    let text = &app.state::<AppState>().text;
    let body = match found {
        Found::Commits(count) => text
            .update_found_repo
            .replace("{count}", &count.to_string()),
        Found::Release(version) => text.update_found_release.replace("{latest}", version),
    };
    let on_click = Arc::new(|app: &AppHandle| {
        let app = app.clone();
        tauri::async_runtime::spawn(async move { update_app(&app).await });
    });
    notify_then(app, &body, on_click);
}

pub async fn start(app: AppHandle) {
    tokio::time::sleep(FIRST_CHECK_DELAY).await;
    let mut last_told: Option<Found> = None;
    loop {
        if let Some(found) = find_update(&app).await {
            if should_tell(&found, last_told.as_ref()) {
                tell(&app, &found);
                last_told = Some(found);
            }
        }
        tokio::time::sleep(CHECK_INTERVAL).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_new_is_never_told() {
        assert!(!should_tell(&Found::Commits(0), None));
    }

    #[test]
    fn an_update_is_told_once_until_it_grows() {
        let three = Found::Commits(3);
        assert!(should_tell(&three, None));
        assert!(!should_tell(&three, Some(&three)));
        assert!(should_tell(&Found::Commits(5), Some(&three)));
    }

    #[test]
    fn a_newer_release_is_told_again() {
        let first = Found::Release("0.1.2".to_string());
        assert!(should_tell(&first, None));
        assert!(!should_tell(&first, Some(&first)));
        assert!(should_tell(
            &Found::Release("0.1.3".to_string()),
            Some(&first)
        ));
    }
}
