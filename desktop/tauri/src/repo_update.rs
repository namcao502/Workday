use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const SHELL_DIR: &str = "desktop/tauri/";
const LOCK_FILE: &str = "package-lock.json";

#[derive(Debug, PartialEq, Eq)]
pub enum PullError {
    // Uncommitted changes to tracked files: pulling could clash with work in progress.
    Dirty,
    Failed(String),
}

#[derive(Debug, PartialEq, Eq)]
pub struct Pulled {
    pub changed: Vec<String>,
}

// The count `git rev-list --count` prints.
pub fn behind_count(stdout: &str) -> Option<u32> {
    stdout.trim().parse().ok()
}

// `git status --porcelain` output with untracked files (??) left out: they never block a fast-forward.
pub fn is_clean(porcelain: &str) -> bool {
    porcelain
        .lines()
        .all(|line| line.trim().is_empty() || line.starts_with("??"))
}

pub fn needs_npm_install(changed: &[String]) -> bool {
    changed.iter().any(|path| path == LOCK_FILE)
}

pub fn touches_shell(changed: &[String]) -> bool {
    changed.iter().any(|path| path.starts_with(SHELL_DIR))
}

fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    let output = Command::new("git")
        .args(args)
        .current_dir(dir)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|error| format!("git could not start: {error}"))?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        Err(format!(
            "git {} failed: {}",
            args.join(" "),
            String::from_utf8_lossy(&output.stderr).trim()
        ))
    }
}

// Commits on the upstream branch this clone does not have yet.
pub fn check(dir: &Path) -> Result<u32, String> {
    git(dir, &["fetch", "--quiet"])?;
    let stdout = git(dir, &["rev-list", "--count", "HEAD..@{u}"])?;
    behind_count(&stdout).ok_or_else(|| format!("unexpected rev-list output: {stdout}"))
}

// Fast-forward only: a clone with its own commits on top is left for its owner to merge.
pub fn pull(dir: &Path) -> Result<Pulled, PullError> {
    let status = git(dir, &["status", "--porcelain"]).map_err(PullError::Failed)?;
    if !is_clean(&status) {
        return Err(PullError::Dirty);
    }
    let before = git(dir, &["rev-parse", "HEAD"]).map_err(PullError::Failed)?;
    git(dir, &["pull", "--ff-only", "--quiet"]).map_err(PullError::Failed)?;
    let range = format!("{}..HEAD", before.trim());
    let names = git(dir, &["diff", "--name-only", &range]).map_err(PullError::Failed)?;
    let changed = names
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| line.trim().to_string())
        .collect();
    Ok(Pulled { changed })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    fn paths(list: &[&str]) -> Vec<String> {
        list.iter().map(|path| path.to_string()).collect()
    }

    fn run(dir: &Path, args: &[&str]) {
        git(dir, args).unwrap();
    }

    // A clone of a one-commit origin, with an identity so commits work on any machine.
    fn clone_of_origin() -> (tempfile::TempDir, std::path::PathBuf, std::path::PathBuf) {
        let root = tempdir().unwrap();
        let origin = root.path().join("origin");
        let clone = root.path().join("clone");
        fs::create_dir_all(&origin).unwrap();
        run(&origin, &["init", "--quiet", "--initial-branch=main"]);
        run(&origin, &["config", "user.email", "t@example.com"]);
        run(&origin, &["config", "user.name", "T"]);
        fs::write(origin.join("a.txt"), "one").unwrap();
        run(&origin, &["add", "."]);
        run(&origin, &["commit", "--quiet", "-m", "one"]);
        let clone_text = clone.display().to_string();
        run(root.path(), &["clone", "--quiet", "origin", &clone_text]);
        (root, origin, clone)
    }

    fn commit_in(dir: &Path, file: &str, text: &str) {
        let path = dir.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
        run(dir, &["add", "."]);
        run(dir, &["commit", "--quiet", "-m", file]);
    }

    #[test]
    fn behind_count_reads_the_count() {
        assert_eq!(behind_count("3\n"), Some(3));
        assert_eq!(behind_count("0"), Some(0));
        assert_eq!(behind_count("x"), None);
    }

    #[test]
    fn untracked_files_do_not_block_a_pull() {
        assert!(is_clean(""));
        assert!(is_clean("?? notes.txt\n"));
        assert!(!is_clean(" M packages/server/src/app.ts\n?? notes.txt\n"));
    }

    #[test]
    fn a_lock_change_needs_npm_install() {
        assert!(needs_npm_install(&paths(&[
            "README.md",
            "package-lock.json"
        ])));
        assert!(!needs_npm_install(&paths(&[
            "packages/server/package.json"
        ])));
    }

    #[test]
    fn only_desktop_tauri_paths_touch_the_shell() {
        assert!(touches_shell(&paths(&["desktop/tauri/src/main.rs"])));
        assert!(!touches_shell(&paths(&[
            "packages/client/src/App.tsx",
            "desktop/README.md"
        ])));
    }

    #[test]
    fn check_counts_new_commits_and_pull_lists_the_changed_files() {
        let (_root, origin, clone) = clone_of_origin();
        assert_eq!(check(&clone), Ok(0));
        commit_in(&origin, "desktop/tauri/src/x.rs", "fn x() {}");
        commit_in(&origin, "package-lock.json", "{}");
        assert_eq!(check(&clone), Ok(2));
        let pulled = pull(&clone).unwrap();
        assert_eq!(
            pulled.changed,
            paths(&["desktop/tauri/src/x.rs", "package-lock.json"])
        );
        assert_eq!(check(&clone), Ok(0));
    }

    #[test]
    fn pull_refuses_a_dirty_repo() {
        let (_root, origin, clone) = clone_of_origin();
        commit_in(&origin, "b.txt", "two");
        fs::write(clone.join("a.txt"), "edited").unwrap();
        assert_eq!(pull(&clone), Err(PullError::Dirty));
        assert!(!clone.join("b.txt").exists());
    }
}
