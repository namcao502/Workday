use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::Value;
use sha2::{Digest, Sha256};

const LATEST_RELEASE_URL: &str = "https://api.github.com/repos/namcao502/Workmate/releases/latest";
const DOWNLOAD_PREFIX: &str = "https://github.com/namcao502/Workmate/releases/download/";
const USER_AGENT: &str = "Workmate-desktop";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const API_READ_TIMEOUT: Duration = Duration::from_secs(30);
const DOWNLOAD_READ_TIMEOUT: Duration = Duration::from_secs(120);

// Waits for the shell, stops the bundled node, runs the NSIS setup silently and always reopens the app.
pub const BUNDLED_UPDATE_SCRIPT: &str = r#"param([int]$WaitPid, [string]$Setup, [string]$Exe, [string]$LogPath)
function Log($message) {
    Add-Content -LiteralPath $LogPath -Value ("[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message)
}
try {
    Log "bundled update: waiting for pid $WaitPid"
    Wait-Process -Id $WaitPid -Timeout 60 -ErrorAction SilentlyContinue
    $serverDir = (Join-Path (Split-Path -Parent $Exe) 'server') + '\'
    $bundledNode = @(Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object {
        $_.Path -and $_.Path.StartsWith($serverDir, [System.StringComparison]::OrdinalIgnoreCase)
    })
    foreach ($process in $bundledNode) {
        Log "stopping bundled node, pid $($process.Id)"
        Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
    }
    # A killed process still locks its files for a moment; the installer could not overwrite them.
    $bundledNode | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
    Log "running $Setup /S"
    $setup = Start-Process -FilePath $Setup -ArgumentList '/S' -Wait -PassThru
    if ($setup.ExitCode -ne 0) {
        Log "setup exited with code $($setup.ExitCode); reopening the app anyway"
    }
    Remove-Item -LiteralPath $Setup -Force -ErrorAction SilentlyContinue
} catch {
    Log "bundled update failed: $_"
}
Start-Process -FilePath $Exe
Log "reopened $Exe"
"#;

#[derive(Debug, PartialEq, Eq)]
pub struct SetupAsset {
    pub version: String,
    pub url: String,
    pub sha256: String,
}

pub fn parse_version(tag: &str) -> Option<(u64, u64, u64)> {
    let mut parts = tag.strip_prefix('v').unwrap_or(tag).split('.');
    let mut next = || parts.next()?.parse::<u64>().ok();
    let version = (next()?, next()?, next()?);
    parts.next().is_none().then_some(version)
}

pub fn is_newer(latest: &str, current: &str) -> bool {
    match (parse_version(latest), parse_version(current)) {
        (Some(latest), Some(current)) => latest > current,
        _ => false,
    }
}

pub fn pick_setup_asset(json: &Value) -> Option<SetupAsset> {
    let version = json
        .get("tag_name")?
        .as_str()?
        .strip_prefix('v')?
        .to_string();
    parse_version(&version)?;
    let name = format!("Workmate_{version}_x64-setup.exe");
    let asset = json
        .get("assets")?
        .as_array()?
        .iter()
        .find(|asset| asset.get("name").and_then(Value::as_str) == Some(name.as_str()))?;
    let url = asset.get("browser_download_url")?.as_str()?;
    if !url.starts_with(DOWNLOAD_PREFIX) {
        return None;
    }
    let sha256 = asset.get("digest")?.as_str()?.strip_prefix("sha256:")?;
    let is_hex = sha256.len() == 64 && sha256.bytes().all(|byte| byte.is_ascii_hexdigit());
    is_hex.then(|| SetupAsset {
        version,
        url: url.to_string(),
        sha256: sha256.to_ascii_lowercase(),
    })
}

pub fn bundled_update_arguments(
    script: &Path,
    setup: &Path,
    pid: u32,
    exe: &Path,
    log: &Path,
) -> Vec<String> {
    vec![
        "-NoProfile".to_string(),
        "-ExecutionPolicy".to_string(),
        "Bypass".to_string(),
        "-File".to_string(),
        script.display().to_string(),
        "-WaitPid".to_string(),
        pid.to_string(),
        "-Setup".to_string(),
        setup.display().to_string(),
        "-Exe".to_string(),
        exe.display().to_string(),
        "-LogPath".to_string(),
        log.display().to_string(),
    ]
}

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

pub enum ReleaseCheck {
    UpToDate,
    Newer(SetupAsset),
}

pub fn evaluate_release(json: &Value, current: &str) -> Result<ReleaseCheck, String> {
    let tag = json
        .get("tag_name")
        .and_then(Value::as_str)
        .ok_or("the release has no tag")?;
    if !is_newer(tag, current) {
        return Ok(ReleaseCheck::UpToDate);
    }
    pick_setup_asset(json)
        .map(ReleaseCheck::Newer)
        .ok_or_else(|| format!("release {tag} has no verifiable installer"))
}

fn agent(read_timeout: Duration) -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(CONNECT_TIMEOUT)
        .timeout_read(read_timeout)
        .build()
}

pub fn fetch_latest_release() -> Result<Value, String> {
    agent(API_READ_TIMEOUT)
        .get(LATEST_RELEASE_URL)
        .set("User-Agent", USER_AGENT)
        .set("Accept", "application/vnd.github+json")
        .call()
        .map_err(|error| error.to_string())?
        .into_string()
        .map_err(|error| error.to_string())
        .and_then(|body| serde_json::from_str(&body).map_err(|error| error.to_string()))
}

pub fn sha256_of_file(path: &Path) -> io::Result<String> {
    let mut hasher = Sha256::new();
    io::copy(&mut File::open(path)?, &mut hasher)?;
    Ok(format!("{:x}", hasher.finalize()))
}

pub enum DownloadError {
    Failed(String),
    HashMismatch,
}

// Downloads to a .part file, checks the digest, then renames; a bad file is deleted.
pub fn download_setup(asset: &SetupAsset, tmp_dir: &Path) -> Result<PathBuf, DownloadError> {
    let failed = |error: &dyn ToString| DownloadError::Failed(error.to_string());
    fs::create_dir_all(tmp_dir).map_err(|error| failed(&error))?;
    let part = tmp_dir.join("Workmate-setup.exe.part");
    let target = tmp_dir.join("Workmate-setup.exe");
    let response = agent(DOWNLOAD_READ_TIMEOUT)
        .get(&asset.url)
        .set("User-Agent", USER_AGENT)
        .call()
        .map_err(|error| failed(&error))?;
    let copied = File::create(&part)
        .and_then(|mut file| io::copy(&mut response.into_reader(), &mut file).map(|_| ()));
    if let Err(error) = copied {
        let _ = fs::remove_file(&part);
        return Err(failed(&error));
    }
    let digest = sha256_of_file(&part).map_err(|error| failed(&error))?;
    if digest != asset.sha256 {
        let _ = fs::remove_file(&part);
        return Err(DownloadError::HashMismatch);
    }
    fs::rename(&part, &target).map_err(|error| failed(&error))?;
    Ok(target)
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

    fn release(tag: &str, name: &str, url: &str, digest: &str) -> Value {
        serde_json::json!({
            "tag_name": tag,
            "assets": [
                { "name": "other.zip", "browser_download_url": url, "digest": digest },
                { "name": name, "browser_download_url": url, "digest": digest }
            ]
        })
    }

    const HASH: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const URL: &str =
        "https://github.com/namcao502/Workmate/releases/download/v0.2.0/Workmate_0.2.0_x64-setup.exe";

    fn good_release() -> Value {
        release(
            "v0.2.0",
            "Workmate_0.2.0_x64-setup.exe",
            URL,
            &format!("sha256:{HASH}"),
        )
    }

    #[test]
    fn parse_version_reads_three_numbers_with_optional_v() {
        assert_eq!(parse_version("v0.2.0"), Some((0, 2, 0)));
        assert_eq!(parse_version("1.10.3"), Some((1, 10, 3)));
        assert_eq!(parse_version("v1.2"), None);
        assert_eq!(parse_version("v1.2.3.4"), None);
        assert_eq!(parse_version("v1.2.x"), None);
    }

    #[test]
    fn is_newer_compares_numerically() {
        assert!(is_newer("v0.10.0", "0.9.0"));
        assert!(is_newer("v1.0.0", "0.9.9"));
        assert!(!is_newer("v0.1.0", "0.1.0"));
        assert!(!is_newer("v0.1.0", "0.2.0"));
        assert!(!is_newer("nightly", "0.2.0"));
    }

    #[test]
    fn pick_setup_asset_accepts_the_exact_asset() {
        let asset = pick_setup_asset(&good_release()).unwrap();
        assert_eq!(asset.version, "0.2.0");
        assert_eq!(asset.url, URL);
        assert_eq!(asset.sha256, HASH);
    }

    #[test]
    fn pick_setup_asset_rejects_anything_off() {
        let name = "Workmate_0.2.0_x64-setup.exe";
        let digest = format!("sha256:{HASH}");
        let foreign = "https://evil.example/Workmate_0.2.0_x64-setup.exe";
        assert!(pick_setup_asset(&release(
            "v0.2.0",
            "Workmate_0.3.0_x64-setup.exe",
            URL,
            &digest
        ))
        .is_none());
        assert!(pick_setup_asset(&release("v0.2.0", name, foreign, &digest)).is_none());
        assert!(pick_setup_asset(&release("v0.2.0", name, URL, "sha1:abc")).is_none());
        assert!(pick_setup_asset(&release("v0.2.0", name, URL, "sha256:abcd")).is_none());
        assert!(pick_setup_asset(&release("0.2.0", name, URL, &digest)).is_none());
        assert!(pick_setup_asset(&serde_json::json!({})).is_none());
    }

    #[test]
    fn evaluate_release_tells_up_to_date_from_newer() {
        assert!(matches!(
            evaluate_release(&good_release(), "0.2.0"),
            Ok(ReleaseCheck::UpToDate)
        ));
        assert!(matches!(
            evaluate_release(&good_release(), "0.1.0"),
            Ok(ReleaseCheck::Newer(_))
        ));
        let no_asset = serde_json::json!({ "tag_name": "v0.3.0", "assets": [] });
        assert!(evaluate_release(&no_asset, "0.1.0").is_err());
    }

    #[test]
    fn sha256_of_file_hashes_the_content() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.bin");
        fs::write(&file, "abc").unwrap();
        assert_eq!(
            sha256_of_file(&file).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn bundled_update_arguments_pass_pid_setup_exe_and_log() {
        let arguments = bundled_update_arguments(
            Path::new(r"C:\data\tmp\update-bundled.ps1"),
            Path::new(r"C:\data\tmp\Workmate-setup.exe"),
            42,
            Path::new(r"C:\Apps\Workmate\workmate-desktop.exe"),
            Path::new(r"C:\data\update.log"),
        );
        assert_eq!(
            arguments,
            [
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                r"C:\data\tmp\update-bundled.ps1",
                "-WaitPid",
                "42",
                "-Setup",
                r"C:\data\tmp\Workmate-setup.exe",
                "-Exe",
                r"C:\Apps\Workmate\workmate-desktop.exe",
                "-LogPath",
                r"C:\data\update.log",
            ]
        );
    }
}
