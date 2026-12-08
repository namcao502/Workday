use std::path::{Path, PathBuf};

use crate::paths::find_server_dir;

const SERVER_SCRIPT: [&str; 4] = ["packages", "server", "dist", "main.js"];

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ServerSource {
    // The repo's build: node from PATH, started in the repo folder.
    Repo { dir: PathBuf },
    // The server shipped inside the installer: its own node.exe, started in the app folder.
    Bundled { node: PathBuf, app: PathBuf },
}

pub struct LaunchCommand {
    pub program: PathBuf,
    pub cwd: PathBuf,
    pub args: Vec<String>,
}

fn has_server_script(dir: &Path) -> bool {
    SERVER_SCRIPT
        .iter()
        .fold(dir.to_path_buf(), |path, part| path.join(part))
        .is_file()
}

pub fn select(
    settings_server_dir: Option<&Path>,
    exe_dir: Option<&Path>,
    resource_dir: Option<&Path>,
) -> Option<ServerSource> {
    if let Some(dir) = settings_server_dir.filter(|dir| has_server_script(dir)) {
        return Some(ServerSource::Repo {
            dir: dir.to_path_buf(),
        });
    }
    if let Some(dir) = exe_dir.and_then(find_server_dir) {
        return Some(ServerSource::Repo { dir });
    }
    let server = resource_dir?.join("server");
    let node = server.join("node.exe");
    let app = server.join("app");
    (node.is_file() && has_server_script(&app)).then_some(ServerSource::Bundled { node, app })
}

pub fn launch_command(source: &ServerSource) -> LaunchCommand {
    let (program, cwd) = match source {
        ServerSource::Repo { dir } => (PathBuf::from("node"), dir.clone()),
        ServerSource::Bundled { node, app } => (node.clone(), app.clone()),
    };
    LaunchCommand {
        program,
        cwd,
        args: vec![
            "--env-file-if-exists=.env".to_string(),
            SERVER_SCRIPT.join("/"),
        ],
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    fn touch(path: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "").unwrap();
    }

    fn make_repo(root: &Path) {
        touch(&root.join("packages/server/dist/main.js"));
    }

    fn make_bundle(resources: &Path) {
        touch(&resources.join("server/node.exe"));
        touch(&resources.join("server/app/packages/server/dist/main.js"));
    }

    #[test]
    fn select_prefers_repo_server_dir() {
        let repo = tempdir().unwrap();
        let resources = tempdir().unwrap();
        make_repo(repo.path());
        make_bundle(resources.path());
        assert_eq!(
            select(Some(repo.path()), None, Some(resources.path())),
            Some(ServerSource::Repo {
                dir: repo.path().to_path_buf()
            })
        );
    }

    #[test]
    fn select_finds_repo_above_exe() {
        let repo = tempdir().unwrap();
        make_repo(repo.path());
        let exe_dir = repo.path().join("desktop/tauri/target");
        fs::create_dir_all(&exe_dir).unwrap();
        assert_eq!(
            select(None, Some(&exe_dir), None),
            Some(ServerSource::Repo {
                dir: repo.path().to_path_buf()
            })
        );
    }

    #[test]
    fn select_falls_back_to_bundled_when_server_dir_is_broken() {
        let broken = tempdir().unwrap();
        let exe_dir = tempdir().unwrap();
        let resources = tempdir().unwrap();
        make_bundle(resources.path());
        let source = select(
            Some(broken.path()),
            Some(exe_dir.path()),
            Some(resources.path()),
        );
        assert_eq!(
            source,
            Some(ServerSource::Bundled {
                node: resources.path().join("server/node.exe"),
                app: resources.path().join("server/app"),
            })
        );
    }

    #[test]
    fn select_uses_bundled_server_without_repo() {
        let resources = tempdir().unwrap();
        make_bundle(resources.path());
        assert!(matches!(
            select(None, None, Some(resources.path())),
            Some(ServerSource::Bundled { .. })
        ));
    }

    #[test]
    fn select_none_when_nothing_found() {
        let resources = tempdir().unwrap();
        touch(&resources.path().join("server/node.exe"));
        assert_eq!(select(None, None, Some(resources.path())), None);
        assert_eq!(select(None, None, None), None);
    }

    #[test]
    fn node_command_for_bundled_uses_bundled_node() {
        let source = ServerSource::Bundled {
            node: PathBuf::from(r"C:\res\server\node.exe"),
            app: PathBuf::from(r"C:\res\server\app"),
        };
        let command = launch_command(&source);
        assert_eq!(command.program, PathBuf::from(r"C:\res\server\node.exe"));
        assert_eq!(command.cwd, PathBuf::from(r"C:\res\server\app"));
        assert_eq!(
            command.args,
            ["--env-file-if-exists=.env", "packages/server/dist/main.js"]
        );
        let repo = launch_command(&ServerSource::Repo {
            dir: PathBuf::from(r"C:\repo"),
        });
        assert_eq!(repo.program, PathBuf::from("node"));
        assert_eq!(repo.cwd, PathBuf::from(r"C:\repo"));
    }
}
