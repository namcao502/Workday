use std::path::{Path, PathBuf};

// The tray's "Update desktop app": the repo's install script rebuilds and reinstalls the shell once this process exits.
pub fn update_script_path(server_dir: Option<&Path>) -> Option<PathBuf> {
    let script = server_dir?
        .join("deploy")
        .join("windows")
        .join("install-desktop.ps1");
    script.is_file().then_some(script)
}

pub fn update_arguments(script: &Path, pid: u32, log: &Path) -> Vec<String> {
    vec![
        "-NoProfile".to_string(),
        "-ExecutionPolicy".to_string(),
        "Bypass".to_string(),
        "-File".to_string(),
        script.display().to_string(),
        "-WaitPid".to_string(),
        pid.to_string(),
        "-Relaunch".to_string(),
        "-LogPath".to_string(),
        log.display().to_string(),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn update_script_path_returns_install_script_when_repo_has_it() {
        let repo = tempdir().unwrap();
        let script = repo
            .path()
            .join("deploy")
            .join("windows")
            .join("install-desktop.ps1");
        fs::create_dir_all(script.parent().unwrap()).unwrap();
        fs::write(&script, "").unwrap();
        assert_eq!(update_script_path(Some(repo.path())), Some(script));
    }

    #[test]
    fn update_script_path_none_when_script_or_repo_missing() {
        let repo = tempdir().unwrap();
        assert_eq!(update_script_path(Some(repo.path())), None);
        assert_eq!(update_script_path(None), None);
    }

    #[test]
    fn update_arguments_run_hidden_script_with_wait_relaunch_and_log() {
        let arguments = update_arguments(
            Path::new(r"C:\repo dir\install-desktop.ps1"),
            1234,
            Path::new(r"C:\data\update.log"),
        );
        assert_eq!(
            arguments,
            [
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                r"C:\repo dir\install-desktop.ps1",
                "-WaitPid",
                "1234",
                "-Relaunch",
                "-LogPath",
                r"C:\data\update.log",
            ]
        );
    }
}
