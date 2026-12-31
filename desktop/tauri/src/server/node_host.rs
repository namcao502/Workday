use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use super::netstat::listener_process_ids;
use super::source::{launch_command, ServerSource};
use super::{RunningServer, ServerHost};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const HEALTH_TIMEOUT: Duration = Duration::from_secs(2);

type SharedLog = Arc<Mutex<File>>;

pub struct NodeServerHost {
    port: u16,
}

impl NodeServerHost {
    pub fn new(port: u16) -> Self {
        Self { port }
    }
}

struct RunningNode {
    process_id: u32,
    has_exited: Arc<AtomicBool>,
}

impl RunningServer for RunningNode {
    fn has_exited(&mut self) -> bool {
        self.has_exited.load(Ordering::SeqCst)
    }

    fn kill_tree(&mut self) {
        kill_process_tree(self.process_id);
    }
}

#[async_trait::async_trait]
impl ServerHost for NodeServerHost {
    async fn is_healthy(&self) -> bool {
        let url = format!("http://127.0.0.1:{}/api/health", self.port);
        tokio::task::spawn_blocking(move || {
            ureq::AgentBuilder::new()
                .timeout(HEALTH_TIMEOUT)
                .build()
                .get(&url)
                .call()
                .is_ok()
        })
        .await
        .unwrap_or(false)
    }

    fn start(&self, source: &ServerSource, log_path: &Path) -> io::Result<Box<dyn RunningServer>> {
        let log = open_shared_log(log_path)?;
        let launch = launch_command(source);
        let mut command = Command::new(&launch.program);
        command.args(&launch.args);
        let (mut child, readers) = spawn_logged(command, &launch.cwd, &log)?;

        let process_id = child.id();
        write_stamped(&log, &format!("server started, pid {process_id}"));
        let has_exited = Arc::new(AtomicBool::new(false));
        let exited_flag = has_exited.clone();
        thread::spawn(move || {
            let status = child.wait();
            exited_flag.store(true, Ordering::SeqCst);
            // The exit code is the one clue left when a server stops without printing anything.
            let code = status
                .ok()
                .and_then(|status| status.code())
                .map_or_else(|| "unknown".to_string(), |code| code.to_string());
            for reader in readers {
                let _ = reader.join();
            }
            write_stamped(&log, &format!("server exited with code {code}"));
        });
        Ok(Box::new(RunningNode {
            process_id,
            has_exited,
        }))
    }

    async fn build(&self, source: &ServerSource, log_path: &Path) -> io::Result<bool> {
        // Only a repo has anything to build.
        let ServerSource::Repo { dir } = source else {
            return Ok(true);
        };
        let server_dir = dir.clone();
        let log_path = log_path.to_path_buf();
        tokio::task::spawn_blocking(move || run_build(&server_dir, &log_path))
            .await
            .map_err(io::Error::other)?
    }

    async fn install(&self, source: &ServerSource, log_path: &Path) -> io::Result<bool> {
        // Only a repo has packages to install.
        let ServerSource::Repo { dir } = source else {
            return Ok(true);
        };
        let server_dir = dir.clone();
        let log_path = log_path.to_path_buf();
        tokio::task::spawn_blocking(move || npm_install(&server_dir, &log_path))
            .await
            .map_err(io::Error::other)?
    }

    fn stop_listener(&self) {
        let output = Command::new("netstat")
            .args(["-ano", "-p", "TCP"])
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::null())
            .output();
        let Ok(output) = output else {
            return;
        };
        let text = String::from_utf8_lossy(&output.stdout);
        for process_id in listener_process_ids(&text, self.port) {
            kill_process_tree(process_id);
        }
    }
}

fn run_build(server_dir: &Path, log_path: &Path) -> io::Result<bool> {
    run_npm(server_dir, "npm run build", "build", log_path)
}

// After a pull that changed package-lock.json; its output goes to the server log like a build's.
fn npm_install(server_dir: &Path, log_path: &Path) -> io::Result<bool> {
    run_npm(server_dir, "npm install", "npm install", log_path)
}

fn run_npm(
    server_dir: &Path,
    command_line: &str,
    label: &str,
    log_path: &Path,
) -> io::Result<bool> {
    let log = open_shared_log(log_path)?;
    write_line(&log, &format!("==== {label} {} ====", timestamp()));
    let mut command = Command::new("cmd.exe");
    command.args(["/c", command_line]);
    let (mut child, readers) = spawn_logged(command, server_dir, &log)?;
    let status = child.wait()?;
    for reader in readers {
        let _ = reader.join();
    }
    Ok(status.success())
}

// Spawns hidden with stdout and stderr copied line by line into the log.
fn spawn_logged(
    mut command: Command,
    server_dir: &Path,
    log: &SharedLog,
) -> io::Result<(Child, Vec<JoinHandle<()>>)> {
    let mut child = command
        .current_dir(server_dir)
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let mut readers = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        readers.push(pipe_to_log(stdout, log.clone()));
    }
    if let Some(stderr) = child.stderr.take() {
        readers.push(pipe_to_log(stderr, log.clone()));
    }
    Ok((child, readers))
}

fn pipe_to_log<R: Read + Send + 'static>(stream: R, log: SharedLog) -> JoinHandle<()> {
    thread::spawn(move || {
        for line in BufReader::new(stream).split(b'\n') {
            let Ok(bytes) = line else {
                break;
            };
            write_line(&log, String::from_utf8_lossy(&bytes).trim_end_matches('\r'));
        }
    })
}

fn kill_process_tree(process_id: u32) {
    let _ = Command::new("taskkill")
        .args(["/PID", &process_id.to_string(), "/T", "/F"])
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

fn open_shared_log(log_path: &Path) -> io::Result<SharedLog> {
    if let Some(parent) = log_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)?;
    Ok(Arc::new(Mutex::new(file)))
}

fn write_line(log: &SharedLog, text: &str) {
    if let Ok(mut file) = log.lock() {
        let _ = writeln!(file, "{text}");
    }
}

fn write_stamped(log: &SharedLog, text: &str) {
    write_line(log, &format!("[{}] {text}", timestamp()));
}

fn timestamp() -> String {
    chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string()
}

/// Appends "[yyyy-MM-dd HH:mm:ss] text"; the log is a diagnostic, so I/O errors are ignored.
pub fn append_log(log_path: &Path, text: &str) {
    if let Ok(log) = open_shared_log(log_path) {
        write_stamped(&log, text);
    }
}
