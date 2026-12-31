pub mod netstat;
pub mod node_host;
pub mod source;

use std::io;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use source::ServerSource;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ServerStartResult {
    AlreadyRunning,
    Started,
    NoServerDir,
    TimedOut,
    BuildFailed,
    InstallFailed,
}

// What a restart does besides stopping and starting the server; a bundled server only restarts.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Restart {
    Plain,
    Build,
    InstallAndBuild,
}

pub trait RunningServer: Send + Sync {
    fn has_exited(&mut self) -> bool;
    fn kill_tree(&mut self);
}

#[async_trait::async_trait]
pub trait ServerHost: Send + Sync {
    async fn is_healthy(&self) -> bool;
    fn start(&self, source: &ServerSource, log_path: &Path) -> io::Result<Box<dyn RunningServer>>;
    async fn build(&self, source: &ServerSource, log_path: &Path) -> io::Result<bool>;
    async fn install(&self, source: &ServerSource, log_path: &Path) -> io::Result<bool>;
    fn stop_listener(&self);
}

// One missed check can be a busy event loop; two in a row means the server is gone.
const MISSED_CHECKS_BEFORE_RESTART: u32 = 2;

pub struct ServerProcess {
    host: Arc<dyn ServerHost>,
    timeout: Duration,
    poll_interval: Duration,
    owned: Option<Box<dyn RunningServer>>,
    missed_checks: u32,
}

impl ServerProcess {
    pub fn new(host: Arc<dyn ServerHost>, timeout: Duration, poll_interval: Duration) -> Self {
        Self {
            host,
            timeout,
            poll_interval,
            owned: None,
            missed_checks: 0,
        }
    }

    pub async fn ensure_running(
        &mut self,
        source: Option<&ServerSource>,
        log: &Path,
    ) -> io::Result<ServerStartResult> {
        if self.host.is_healthy().await {
            return Ok(ServerStartResult::AlreadyRunning);
        }
        let Some(source) = source else {
            return Ok(ServerStartResult::NoServerDir);
        };

        self.owned = Some(self.host.start(source, log)?);
        let deadline = Instant::now() + self.timeout;
        while Instant::now() < deadline {
            tokio::time::sleep(self.poll_interval).await;
            if self.host.is_healthy().await {
                return Ok(ServerStartResult::Started);
            }
        }
        Ok(ServerStartResult::TimedOut)
    }

    pub async fn restart(
        &mut self,
        source: Option<&ServerSource>,
        log: &Path,
        restart: Restart,
    ) -> io::Result<ServerStartResult> {
        let Some(source) = source else {
            return Ok(ServerStartResult::NoServerDir);
        };
        // A bundled server has nothing to build; it only restarts.
        let is_repo = matches!(source, ServerSource::Repo { .. });
        if is_repo && restart == Restart::Build && !self.host.build(source, log).await? {
            return Ok(ServerStartResult::BuildFailed);
        }

        self.stop_if_owned();
        // A server started elsewhere (npm start, a scheduled task) listens on the port too.
        self.host.stop_listener();
        if !self.wait_for_health(false).await {
            return Ok(ServerStartResult::TimedOut);
        }

        // npm cannot replace files a running server holds, so this one installs while it is down, and the server
        // comes back whatever the outcome.
        let prepared = if is_repo && restart == Restart::InstallAndBuild {
            self.install_and_build(source, log).await
        } else {
            Ok(ServerStartResult::Started)
        };
        self.owned = Some(self.host.start(source, log)?);
        if self.wait_for_health(true).await {
            prepared
        } else {
            Ok(ServerStartResult::TimedOut)
        }
    }

    // Started stands for "nothing failed".
    async fn install_and_build(
        &self,
        source: &ServerSource,
        log: &Path,
    ) -> io::Result<ServerStartResult> {
        if !self.host.install(source, log).await? {
            return Ok(ServerStartResult::InstallFailed);
        }
        if !self.host.build(source, log).await? {
            return Ok(ServerStartResult::BuildFailed);
        }
        Ok(ServerStartResult::Started)
    }

    // None while the server answers, or after a single miss; otherwise the result of starting it again.
    pub async fn keep_alive(
        &mut self,
        source: Option<&ServerSource>,
        log: &Path,
    ) -> io::Result<Option<ServerStartResult>> {
        if self.host.is_healthy().await {
            self.missed_checks = 0;
            return Ok(None);
        }

        self.missed_checks += 1;
        if self.missed_checks < MISSED_CHECKS_BEFORE_RESTART {
            return Ok(None);
        }

        self.missed_checks = 0;
        Ok(Some(self.ensure_running(source, log).await?))
    }

    // Also stops a server some other process started on the port.
    pub fn stop_listener(&self) {
        self.host.stop_listener();
    }

    pub fn stop_if_owned(&mut self) {
        if let Some(server) = self.owned.as_mut() {
            if !server.has_exited() {
                server.kill_tree();
            }
        }
    }

    async fn wait_for_health(&self, is_healthy_expected: bool) -> bool {
        let deadline = Instant::now() + self.timeout;
        while Instant::now() < deadline {
            if self.host.is_healthy().await == is_healthy_expected {
                return true;
            }
            tokio::time::sleep(self.poll_interval).await;
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::Mutex;

    #[derive(Default)]
    struct Shared {
        has_exited: AtomicBool,
        kill_count: AtomicU32,
        start_count: AtomicU32,
        calls: Mutex<Vec<String>>,
    }

    impl Shared {
        fn record(&self, call: &str) {
            if let Ok(mut calls) = self.calls.lock() {
                calls.push(call.to_string());
            }
        }

        fn calls(&self) -> Vec<String> {
            self.calls
                .lock()
                .map(|calls| calls.clone())
                .unwrap_or_default()
        }

        fn clear_calls(&self) {
            if let Ok(mut calls) = self.calls.lock() {
                calls.clear();
            }
        }
    }

    struct FakeRunning(Arc<Shared>);

    impl RunningServer for FakeRunning {
        fn has_exited(&mut self) -> bool {
            self.0.has_exited.load(Ordering::SeqCst)
        }

        fn kill_tree(&mut self) {
            self.0.kill_count.fetch_add(1, Ordering::SeqCst);
            self.0.record("KillTree");
        }
    }

    // Healthy once more than `healthy_after_checks` checks were made.
    struct CountingHost {
        shared: Arc<Shared>,
        healthy_after_checks: u32,
        check_count: AtomicU32,
    }

    fn counting_host(healthy_after_checks: u32) -> (Arc<CountingHost>, Arc<Shared>) {
        let shared = Arc::new(Shared::default());
        let host = Arc::new(CountingHost {
            shared: shared.clone(),
            healthy_after_checks,
            check_count: AtomicU32::new(0),
        });
        (host, shared)
    }

    #[async_trait::async_trait]
    impl ServerHost for CountingHost {
        async fn is_healthy(&self) -> bool {
            self.check_count.fetch_add(1, Ordering::SeqCst) >= self.healthy_after_checks
        }

        fn start(&self, _: &ServerSource, _: &Path) -> io::Result<Box<dyn RunningServer>> {
            self.shared.start_count.fetch_add(1, Ordering::SeqCst);
            Ok(Box::new(FakeRunning(self.shared.clone())))
        }

        async fn build(&self, _: &ServerSource, _: &Path) -> io::Result<bool> {
            Ok(true)
        }

        async fn install(&self, _: &ServerSource, _: &Path) -> io::Result<bool> {
            Ok(true)
        }

        fn stop_listener(&self) {}
    }

    struct RestartHost {
        shared: Arc<Shared>,
        is_server_up: AtomicBool,
        is_install_successful: AtomicBool,
        is_build_successful: bool,
        is_stop_effective: bool,
        is_start_effective: bool,
    }

    fn restart_host(
        is_server_up: bool,
        is_build_successful: bool,
        is_stop_effective: bool,
        is_start_effective: bool,
    ) -> (Arc<RestartHost>, Arc<Shared>) {
        let shared = Arc::new(Shared::default());
        let host = Arc::new(RestartHost {
            shared: shared.clone(),
            is_server_up: AtomicBool::new(is_server_up),
            is_install_successful: AtomicBool::new(true),
            is_build_successful,
            is_stop_effective,
            is_start_effective,
        });
        (host, shared)
    }

    #[async_trait::async_trait]
    impl ServerHost for RestartHost {
        async fn is_healthy(&self) -> bool {
            self.is_server_up.load(Ordering::SeqCst)
        }

        fn start(&self, _: &ServerSource, _: &Path) -> io::Result<Box<dyn RunningServer>> {
            self.shared.record("Start");
            self.is_server_up
                .store(self.is_start_effective, Ordering::SeqCst);
            Ok(Box::new(FakeRunning(self.shared.clone())))
        }

        async fn build(&self, _: &ServerSource, _: &Path) -> io::Result<bool> {
            self.shared.record("Build");
            Ok(self.is_build_successful)
        }

        async fn install(&self, _: &ServerSource, _: &Path) -> io::Result<bool> {
            self.shared.record("Install");
            Ok(self.is_install_successful.load(Ordering::SeqCst))
        }

        fn stop_listener(&self) {
            self.shared.record("StopListener");
            if self.is_stop_effective {
                self.is_server_up.store(false, Ordering::SeqCst);
            }
        }
    }

    // Answers the scripted values in order, then healthy.
    struct ScriptedHost {
        shared: Arc<Shared>,
        answers: Vec<bool>,
        check_count: AtomicU32,
    }

    fn scripted_host(answers: &[bool]) -> (Arc<ScriptedHost>, Arc<Shared>) {
        let shared = Arc::new(Shared::default());
        let host = Arc::new(ScriptedHost {
            shared: shared.clone(),
            answers: answers.to_vec(),
            check_count: AtomicU32::new(0),
        });
        (host, shared)
    }

    #[async_trait::async_trait]
    impl ServerHost for ScriptedHost {
        async fn is_healthy(&self) -> bool {
            let index = self.check_count.fetch_add(1, Ordering::SeqCst) as usize;
            self.answers.get(index).copied().unwrap_or(true)
        }

        fn start(&self, _: &ServerSource, _: &Path) -> io::Result<Box<dyn RunningServer>> {
            self.shared.start_count.fetch_add(1, Ordering::SeqCst);
            Ok(Box::new(FakeRunning(self.shared.clone())))
        }

        async fn build(&self, _: &ServerSource, _: &Path) -> io::Result<bool> {
            Ok(true)
        }

        async fn install(&self, _: &ServerSource, _: &Path) -> io::Result<bool> {
            Ok(true)
        }

        fn stop_listener(&self) {}
    }

    fn create(host: Arc<dyn ServerHost>) -> ServerProcess {
        ServerProcess::new(host, Duration::from_millis(200), Duration::from_millis(10))
    }

    fn dir() -> Option<ServerSource> {
        Some(ServerSource::Repo {
            dir: r"C:\repo".into(),
        })
    }

    fn bundled() -> Option<ServerSource> {
        Some(ServerSource::Bundled {
            node: r"C:\res\node.exe".into(),
            app: r"C:\res\app".into(),
        })
    }

    fn log() -> &'static Path {
        Path::new("log")
    }

    fn strings(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| value.to_string()).collect()
    }

    #[tokio::test]
    async fn ensure_running_does_not_start_when_already_healthy() {
        let (host, shared) = counting_host(0);
        let result = create(host)
            .ensure_running(dir().as_ref(), log())
            .await
            .unwrap();
        assert_eq!(result, ServerStartResult::AlreadyRunning);
        assert_eq!(shared.start_count.load(Ordering::SeqCst), 0);
    }

    #[tokio::test]
    async fn ensure_running_starts_once_and_waits_until_healthy() {
        let (host, shared) = counting_host(3);
        let result = create(host)
            .ensure_running(dir().as_ref(), log())
            .await
            .unwrap();
        assert_eq!(result, ServerStartResult::Started);
        assert_eq!(shared.start_count.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn ensure_running_times_out_when_never_healthy() {
        let (host, shared) = counting_host(u32::MAX);
        let result = create(host)
            .ensure_running(dir().as_ref(), log())
            .await
            .unwrap();
        assert_eq!(result, ServerStartResult::TimedOut);
        assert_eq!(shared.start_count.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn ensure_running_returns_no_server_dir_when_unknown() {
        let (host, shared) = counting_host(u32::MAX);
        let result = create(host).ensure_running(None, log()).await.unwrap();
        assert_eq!(result, ServerStartResult::NoServerDir);
        assert_eq!(shared.start_count.load(Ordering::SeqCst), 0);
    }

    #[tokio::test]
    async fn stop_if_owned_does_nothing_when_server_was_already_running() {
        let (host, shared) = counting_host(0);
        let mut server_process = create(host);
        server_process
            .ensure_running(dir().as_ref(), log())
            .await
            .unwrap();
        server_process.stop_if_owned();
        assert_eq!(shared.kill_count.load(Ordering::SeqCst), 0);
    }

    #[tokio::test]
    async fn stop_if_owned_kills_only_server_it_started_and_not_after_exit() {
        let (host, shared) = counting_host(1);
        let mut server_process = create(host);
        server_process
            .ensure_running(dir().as_ref(), log())
            .await
            .unwrap();

        server_process.stop_if_owned();
        assert_eq!(shared.kill_count.load(Ordering::SeqCst), 1);

        shared.has_exited.store(true, Ordering::SeqCst);
        server_process.stop_if_owned();
        assert_eq!(shared.kill_count.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn restart_returns_no_server_dir_when_unknown() {
        let (host, shared) = restart_host(true, true, true, true);
        let result = create(host)
            .restart(None, log(), Restart::Build)
            .await
            .unwrap();
        assert_eq!(result, ServerStartResult::NoServerDir);
        assert!(shared.calls().is_empty());
    }

    #[tokio::test]
    async fn restart_returns_build_failed_and_leaves_server_when_build_fails() {
        let (host, shared) = restart_host(true, false, true, true);
        let result = create(host)
            .restart(dir().as_ref(), log(), Restart::Build)
            .await
            .unwrap();
        assert_eq!(result, ServerStartResult::BuildFailed);
        assert_eq!(shared.calls(), strings(&["Build"]));
    }

    #[tokio::test]
    async fn restart_builds_stops_and_starts_in_that_order() {
        let (host, shared) = restart_host(true, true, true, true);
        let mut server_process = create(host);
        let result = server_process
            .restart(dir().as_ref(), log(), Restart::Build)
            .await
            .unwrap();
        assert_eq!(result, ServerStartResult::Started);
        assert_eq!(shared.calls(), strings(&["Build", "StopListener", "Start"]));
        server_process.stop_if_owned();
        assert_eq!(shared.kill_count.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn restart_skips_build_when_not_needed() {
        let (host, shared) = restart_host(true, true, true, true);
        let result = create(host)
            .restart(dir().as_ref(), log(), Restart::Plain)
            .await
            .unwrap();
        assert_eq!(result, ServerStartResult::Started);
        assert_eq!(shared.calls(), strings(&["StopListener", "Start"]));
    }

    #[tokio::test]
    async fn restart_installs_and_builds_while_the_server_is_down() {
        let (host, shared) = restart_host(true, true, true, true);
        let result = create(host)
            .restart(dir().as_ref(), log(), Restart::InstallAndBuild)
            .await
            .unwrap();
        assert_eq!(result, ServerStartResult::Started);
        assert_eq!(
            shared.calls(),
            strings(&["StopListener", "Install", "Build", "Start"])
        );
    }

    #[tokio::test]
    async fn restart_starts_the_server_again_when_install_or_build_fails() {
        let (host, shared) = restart_host(true, true, true, true);
        host.is_install_successful.store(false, Ordering::SeqCst);
        let result = create(host)
            .restart(dir().as_ref(), log(), Restart::InstallAndBuild)
            .await
            .unwrap();
        assert_eq!(result, ServerStartResult::InstallFailed);
        assert_eq!(
            shared.calls(),
            strings(&["StopListener", "Install", "Start"])
        );

        let (host, shared) = restart_host(true, false, true, true);
        let result = create(host)
            .restart(dir().as_ref(), log(), Restart::InstallAndBuild)
            .await
            .unwrap();
        assert_eq!(result, ServerStartResult::BuildFailed);
        assert_eq!(
            shared.calls(),
            strings(&["StopListener", "Install", "Build", "Start"])
        );
    }

    #[tokio::test]
    async fn restart_of_bundled_server_skips_build_even_when_asked() {
        let (host, shared) = restart_host(true, true, true, true);
        let result = create(host)
            .restart(bundled().as_ref(), log(), Restart::Build)
            .await
            .unwrap();
        assert_eq!(result, ServerStartResult::Started);
        assert_eq!(shared.calls(), strings(&["StopListener", "Start"]));
    }

    #[tokio::test]
    async fn restart_kills_owned_server_before_stopping_listener() {
        let (host, shared) = restart_host(false, true, true, true);
        let mut server_process = create(host);
        server_process
            .ensure_running(dir().as_ref(), log())
            .await
            .unwrap();
        shared.clear_calls();

        let result = server_process
            .restart(dir().as_ref(), log(), Restart::Build)
            .await
            .unwrap();

        assert_eq!(result, ServerStartResult::Started);
        assert_eq!(
            shared.calls(),
            strings(&["Build", "KillTree", "StopListener", "Start"])
        );
    }

    #[tokio::test]
    async fn restart_times_out_without_starting_when_old_server_never_stops() {
        let (host, shared) = restart_host(true, true, false, true);
        let result = create(host)
            .restart(dir().as_ref(), log(), Restart::Build)
            .await
            .unwrap();
        assert_eq!(result, ServerStartResult::TimedOut);
        assert_eq!(shared.calls(), strings(&["Build", "StopListener"]));
    }

    #[tokio::test]
    async fn restart_times_out_when_new_server_never_healthy() {
        let (host, shared) = restart_host(true, true, true, false);
        let result = create(host)
            .restart(dir().as_ref(), log(), Restart::Build)
            .await
            .unwrap();
        assert_eq!(result, ServerStartResult::TimedOut);
        assert_eq!(shared.calls(), strings(&["Build", "StopListener", "Start"]));
    }

    #[tokio::test]
    async fn keep_alive_does_nothing_when_healthy() {
        let (host, shared) = scripted_host(&[true]);
        let result = create(host)
            .keep_alive(dir().as_ref(), log())
            .await
            .unwrap();
        assert_eq!(result, None);
        assert_eq!(shared.start_count.load(Ordering::SeqCst), 0);
    }

    #[tokio::test]
    async fn keep_alive_waits_one_more_check_when_one_check_fails() {
        let (host, shared) = scripted_host(&[false]);
        let result = create(host)
            .keep_alive(dir().as_ref(), log())
            .await
            .unwrap();
        assert_eq!(result, None);
        assert_eq!(shared.start_count.load(Ordering::SeqCst), 0);
    }

    #[tokio::test]
    async fn keep_alive_starts_server_when_two_checks_in_a_row_fail() {
        // Two failed keep-alive checks, then ensure_running's own check fails, then the started server answers.
        let (host, shared) = scripted_host(&[false, false, false, true]);
        let mut server_process = create(host);
        assert_eq!(
            server_process
                .keep_alive(dir().as_ref(), log())
                .await
                .unwrap(),
            None
        );
        let result = server_process
            .keep_alive(dir().as_ref(), log())
            .await
            .unwrap();
        assert_eq!(result, Some(ServerStartResult::Started));
        assert_eq!(shared.start_count.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn keep_alive_counts_again_after_a_healthy_check() {
        let (host, shared) = scripted_host(&[false, true, false]);
        let mut server_process = create(host);
        assert_eq!(
            server_process
                .keep_alive(dir().as_ref(), log())
                .await
                .unwrap(),
            None
        );
        assert_eq!(
            server_process
                .keep_alive(dir().as_ref(), log())
                .await
                .unwrap(),
            None
        );
        assert_eq!(
            server_process
                .keep_alive(dir().as_ref(), log())
                .await
                .unwrap(),
            None
        );
        assert_eq!(shared.start_count.load(Ordering::SeqCst), 0);
    }
}
