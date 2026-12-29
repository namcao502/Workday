use std::fs;
use std::path::{Path, PathBuf};

use serde_json::Value;

const DEFAULT_PORT: u16 = 4870;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Language {
    En,
    Vi,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Theme {
    Light,
    Dark,
}

pub fn data_dir(env: &dyn Fn(&str) -> Option<String>) -> PathBuf {
    if let Some(data_dir) = env("WORKMATE_DATA_DIR") {
        if !data_dir.is_empty() {
            return PathBuf::from(data_dir);
        }
    }
    let app_data = PathBuf::from(env("APPDATA").unwrap_or_default());
    let folder = app_data.join("Workmate");
    // The app was called Workday until 2026-12: its folder is used until it is renamed (as in dataDir.ts).
    let old = app_data.join("Workday");
    if !folder.exists() && old.exists() {
        return old;
    }
    folder
}

fn valid_port(candidate: u64) -> Option<u16> {
    u16::try_from(candidate).ok().filter(|port| *port >= 1)
}

pub fn port(data_dir: &Path, env: &dyn Fn(&str) -> Option<String>) -> u16 {
    if let Some(port) = env("WORKMATE_PORT")
        .and_then(|text| text.parse::<u64>().ok())
        .and_then(valid_port)
    {
        return port;
    }
    read_config(data_dir)
        .and_then(|config| config.get("port").and_then(Value::as_u64))
        .and_then(valid_port)
        .unwrap_or(DEFAULT_PORT)
}

pub fn language(data_dir: &Path) -> Language {
    match config_string(data_dir, "language").as_deref() {
        Some("vi") => Language::Vi,
        _ => Language::En,
    }
}

pub fn theme(data_dir: &Path) -> Theme {
    match config_string(data_dir, "theme").as_deref() {
        Some("dark") => Theme::Dark,
        _ => Theme::Light,
    }
}

pub fn find_server_dir(start: &Path) -> Option<PathBuf> {
    start
        .ancestors()
        .find(|directory| {
            directory
                .join("packages")
                .join("server")
                .join("dist")
                .join("main.js")
                .is_file()
        })
        .map(Path::to_path_buf)
}

fn config_string(data_dir: &Path, key: &str) -> Option<String> {
    read_config(data_dir)?
        .get(key)?
        .as_str()
        .map(str::to_string)
}

// A missing, unreadable or non-object config.json is treated as no config at all.
fn read_config(data_dir: &Path) -> Option<Value> {
    let text = fs::read_to_string(data_dir.join("config.json")).ok()?;
    let value: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    value.is_object().then_some(value)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    fn env_of<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |name| {
            pairs
                .iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| value.to_string())
        }
    }

    fn write_config(dir: &Path, json: &str) {
        fs::write(dir.join("config.json"), json).unwrap();
    }

    #[test]
    fn data_dir_uses_workmate_data_dir_when_set() {
        let env = env_of(&[
            ("WORKMATE_DATA_DIR", r"D:\data"),
            ("APPDATA", r"C:\Roaming"),
        ]);
        assert_eq!(data_dir(&env), PathBuf::from(r"D:\data"));
    }

    #[test]
    fn data_dir_falls_back_to_appdata_workmate() {
        let env = env_of(&[("APPDATA", r"C:\Roaming")]);
        assert_eq!(
            data_dir(&env),
            PathBuf::from(r"C:\Roaming").join("Workmate")
        );
        let empty = env_of(&[("WORKMATE_DATA_DIR", ""), ("APPDATA", r"C:\Roaming")]);
        assert_eq!(
            data_dir(&empty),
            PathBuf::from(r"C:\Roaming").join("Workmate")
        );
    }

    #[test]
    fn data_dir_keeps_the_old_folder_until_the_new_one_is_there() {
        let app_data = tempfile::tempdir().unwrap();
        let root = app_data.path().to_str().unwrap().to_string();
        let env = |name: &str| (name == "APPDATA").then(|| root.clone());
        fs::create_dir(app_data.path().join("Workday")).unwrap();
        assert_eq!(data_dir(&env), app_data.path().join("Workday"));
        fs::create_dir(app_data.path().join("Workmate")).unwrap();
        assert_eq!(data_dir(&env), app_data.path().join("Workmate"));
    }

    #[test]
    fn port_prefers_valid_environment_port() {
        let dir = tempdir().unwrap();
        write_config(dir.path(), r#"{"port":5000}"#);
        assert_eq!(
            port(dir.path(), &env_of(&[("WORKMATE_PORT", "4999")])),
            4999
        );
    }

    #[test]
    fn port_reads_config_port_when_environment_port_invalid() {
        let dir = tempdir().unwrap();
        write_config(dir.path(), r#"{"port":5000}"#);
        for invalid in ["abc", "0", "70000", ""] {
            assert_eq!(
                port(dir.path(), &env_of(&[("WORKMATE_PORT", invalid)])),
                5000
            );
        }
    }

    #[test]
    fn port_defaults_4870_when_config_missing_or_corrupt() {
        let dir = tempdir().unwrap();
        let env = env_of(&[]);
        assert_eq!(port(dir.path(), &env), 4870);
        write_config(dir.path(), "{oops");
        assert_eq!(port(dir.path(), &env), 4870);
        write_config(dir.path(), r#"{"port":0}"#);
        assert_eq!(port(dir.path(), &env), 4870);
    }

    #[test]
    fn language_reads_config_language() {
        let dir = tempdir().unwrap();
        write_config(dir.path(), r#"{"language":"vi"}"#);
        assert_eq!(language(dir.path()), Language::Vi);
    }

    #[test]
    fn language_defaults_english() {
        let dir = tempdir().unwrap();
        assert_eq!(language(dir.path()), Language::En);
        write_config(dir.path(), r#"{"language":"fr"}"#);
        assert_eq!(language(dir.path()), Language::En);
    }

    #[test]
    fn theme_reads_config_theme() {
        let dir = tempdir().unwrap();
        write_config(dir.path(), r#"{"theme":"dark"}"#);
        assert_eq!(theme(dir.path()), Theme::Dark);
    }

    #[test]
    fn theme_defaults_light() {
        let dir = tempdir().unwrap();
        assert_eq!(theme(dir.path()), Theme::Light);
        write_config(dir.path(), "[1]");
        assert_eq!(theme(dir.path()), Theme::Light);
    }

    #[test]
    fn find_server_dir_walks_up_to_repo_root() {
        let root = tempdir().unwrap();
        let dist = root.path().join("packages").join("server").join("dist");
        fs::create_dir_all(&dist).unwrap();
        fs::write(dist.join("main.js"), "").unwrap();
        let nested = root.path().join("desktop").join("tauri").join("target");
        fs::create_dir_all(&nested).unwrap();
        assert_eq!(find_server_dir(&nested), Some(root.path().to_path_buf()));
    }

    #[test]
    fn find_server_dir_returns_none_when_no_server_build() {
        let root = tempdir().unwrap();
        assert_eq!(find_server_dir(root.path()), None);
    }
}
