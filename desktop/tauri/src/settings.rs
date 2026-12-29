use std::fs;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

fn default_true() -> bool {
    true
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub maximized: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSettings {
    pub server_dir: Option<String>,
    pub window: Option<WindowBounds>,
    #[serde(default = "default_true")]
    pub is_server_auto_restart_enabled: bool,
}

impl Default for DesktopSettings {
    fn default() -> Self {
        Self {
            server_dir: None,
            window: None,
            is_server_auto_restart_enabled: true,
        }
    }
}

impl DesktopSettings {
    // A missing or corrupt desktop.json gives empty settings.
    pub fn load(data_dir: &Path) -> Self {
        fs::read_to_string(data_dir.join("desktop.json"))
            .ok()
            // Windows PowerShell 5.1 (install-desktop.ps1) writes UTF-8 with a byte order mark.
            .and_then(|text| serde_json::from_str(text.trim_start_matches('\u{feff}')).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, data_dir: &Path) -> io::Result<()> {
        fs::create_dir_all(data_dir)?;
        let file_path = data_dir.join("desktop.json");
        let temporary_path = data_dir.join("desktop.json.tmp");
        let json = serde_json::to_string_pretty(self).map_err(io::Error::other)?;
        fs::write(&temporary_path, json)?;
        fs::rename(&temporary_path, &file_path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn settings_read_a_file_with_a_byte_order_mark() {
        let dir = tempdir().expect("temp dir");
        fs::write(
            dir.path().join("desktop.json"),
            "\u{feff}{\"serverDir\": \"C:\\\\Repo\"}",
        )
        .expect("write");
        let settings = DesktopSettings::load(dir.path());
        assert_eq!(settings.server_dir.as_deref(), Some("C:\\Repo"));
    }

    fn empty() -> DesktopSettings {
        DesktopSettings {
            server_dir: None,
            window: None,
            is_server_auto_restart_enabled: true,
        }
    }

    #[test]
    fn settings_round_trip() {
        let dir = tempdir().unwrap();
        let settings = DesktopSettings {
            server_dir: Some(r"C:\Project\Workmate".to_string()),
            window: Some(WindowBounds {
                x: 10,
                y: 20,
                width: 1200,
                height: 800,
                maximized: true,
            }),
            is_server_auto_restart_enabled: false,
        };
        settings.save(dir.path()).unwrap();
        assert_eq!(DesktopSettings::load(dir.path()), settings);
        assert!(!dir.path().join("desktop.json.tmp").exists());
    }

    #[test]
    fn settings_load_returns_empty_when_file_corrupt() {
        let dir = tempdir().unwrap();
        assert_eq!(DesktopSettings::load(dir.path()), empty());
        fs::write(dir.path().join("desktop.json"), "{oops").unwrap();
        assert_eq!(DesktopSettings::load(dir.path()), empty());
    }

    #[test]
    fn settings_load_keeps_auto_restart_on_when_file_has_no_value() {
        let dir = tempdir().unwrap();
        fs::write(
            dir.path().join("desktop.json"),
            r#"{"serverDir":null,"window":null}"#,
        )
        .unwrap();
        assert!(DesktopSettings::load(dir.path()).is_server_auto_restart_enabled);
    }

    #[test]
    fn settings_read_a_file_written_by_the_dotnet_shell() {
        let dir = tempdir().unwrap();
        let json = r#"{
  "serverDir": "C:\\Project\\Workmate",
  "window": { "x": 5, "y": 6, "width": 1000, "height": 700, "maximized": false },
  "isServerAutoRestartEnabled": false
}"#;
        fs::write(dir.path().join("desktop.json"), json).unwrap();
        let loaded = DesktopSettings::load(dir.path());
        assert_eq!(loaded.server_dir.as_deref(), Some(r"C:\Project\Workmate"));
        assert_eq!(
            loaded.window,
            Some(WindowBounds {
                x: 5,
                y: 6,
                width: 1000,
                height: 700,
                maximized: false
            })
        );
        assert!(!loaded.is_server_auto_restart_enabled);
    }
}
