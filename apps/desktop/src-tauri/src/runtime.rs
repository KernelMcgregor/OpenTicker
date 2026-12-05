//! Wires the data core into the app (ADR 0005, ADR 0014): the cache, the shared HTTP client, the
//! plugin bridge and the scheduler. Built-in plugins start once both the core is built and the
//! ticker page's plugin host says it's ready, whichever comes last, so no fetch is sent before
//! anything listens.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use crate::cache::Cache;
use crate::model::manifest::PluginManifest;
use crate::net::HttpClient;
use crate::plugins::{self, Bridge, Dispatch, WorkerSource};
use crate::scheduler::{Scheduler, Sink, Update};

/// The latest update per source, so a ticker page that (re)loads gets everything at once
/// (`items_snapshot`) instead of waiting for each source's next refresh.
#[derive(Default)]
pub struct Board(Mutex<BTreeMap<String, Update>>);

impl Board {
    fn latest(&self) -> std::sync::MutexGuard<'_, BTreeMap<String, Update>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Keeps `update` as its source's latest, unless one fetched later is already there.
    pub fn record(&self, update: &Update) {
        let mut latest = self.latest();
        if latest
            .get(&update.source)
            .is_none_or(|old| old.fetched_at <= update.fetched_at)
        {
            latest.insert(update.source.clone(), update.clone());
        }
    }

    /// The latest update of every source.
    pub fn snapshot(&self) -> Vec<Update> {
        self.latest().values().cloned().collect()
    }
}

/// The running data core.
pub struct Core {
    bridge: Arc<Bridge>,
    scheduler: Scheduler,
    plugins: Vec<Arc<PluginManifest>>,
}

impl Core {
    pub fn new(cache: Arc<Cache>, http: Arc<HttpClient>, dispatch: Dispatch, sink: Sink) -> Self {
        Core {
            bridge: Bridge::new(http, dispatch),
            scheduler: Scheduler::new(cache, sink),
            plugins: plugins::built_in(),
        }
    }

    pub fn bridge(&self) -> &Arc<Bridge> {
        &self.bridge
    }

    /// Starts (or restarts, after a page reload) every built-in plugin. Each still waits out its
    /// minimum interval since its last refresh. Must be called within the tokio runtime.
    fn start_plugins(&self) {
        for plugin in &self.plugins {
            self.scheduler.start(Arc::new(WorkerSource::new(
                Arc::clone(plugin),
                default_config(plugin),
                Arc::clone(&self.bridge),
            )));
        }
    }
}

/// A plugin's config until `config.json` exists (#32): its config schema's `default`, so the core
/// stays source-agnostic.
pub fn default_config(plugin: &PluginManifest) -> serde_json::Value {
    plugin
        .config_schema
        .as_ref()
        .and_then(|schema| schema.get("default"))
        .cloned()
        .unwrap_or_else(|| serde_json::json!({}))
}

/// The core, once built, and whether the plugin host is ready. Managed from startup.
#[derive(Default)]
pub struct CoreState(Mutex<Inner>);

#[derive(Default)]
struct Inner {
    core: Option<Arc<Core>>,
    host_ready: bool,
}

impl CoreState {
    fn inner(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The bridge, once the core is built.
    pub fn bridge(&self) -> Option<Arc<Bridge>> {
        self.inner()
            .core
            .as_ref()
            .map(|core| Arc::clone(core.bridge()))
    }

    /// The core is built; starts the plugins if the host is already waiting.
    pub fn set_core(&self, core: Arc<Core>) {
        let mut inner = self.inner();
        if inner.host_ready {
            core.start_plugins();
        }
        inner.core = Some(core);
    }

    /// The plugin host is listening; starts the plugins if the core is built.
    pub fn host_ready(&self) {
        let mut inner = self.inner();
        inner.host_ready = true;
        if let Some(core) = &inner.core {
            core.start_plugins();
        }
    }
}

#[cfg(test)]
mod board_tests {
    use super::*;

    fn update(source: &str, fetched_at: i64) -> Update {
        Update {
            source: source.into(),
            items: Vec::new(),
            fetched_at,
            stale_after: fetched_at + 1,
            cached: false,
        }
    }

    #[test]
    fn keeps_the_latest_update_per_source() {
        let board = Board::default();
        board.record(&update("weather", 5));
        board.record(&update("clocks", 10));
        board.record(&update("clocks", 20));
        // An older one (a cached update arriving late) never replaces a newer one.
        board.record(&update("clocks", 15));
        let snapshot = board.snapshot();
        let seen: Vec<(&str, i64)> = snapshot
            .iter()
            .map(|u| (u.source.as_str(), u.fetched_at))
            .collect();
        assert_eq!(seen, [("clocks", 20), ("weather", 5)]);
    }

    #[test]
    fn serializes_as_the_generated_ts_type() {
        let json = serde_json::to_value(update("clocks", 7)).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "source": "clocks", "items": [], "fetchedAt": 7, "staleAfter": 8, "cached": false
            })
        );
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use tokio::sync::mpsc;

    use super::*;
    use crate::plugins::contract::FetchRequest;

    fn core() -> (Arc<Core>, mpsc::UnboundedReceiver<FetchRequest>) {
        let (tx, rx) = mpsc::unbounded_channel();
        let tx = Mutex::new(tx);
        let dispatch: Dispatch = Arc::new(move |request| {
            let _ = tx.lock().unwrap().send(request);
        });
        let http = Arc::new(HttpClient::with_timeout(Duration::from_secs(1)).unwrap());
        let core = Core::new(
            Arc::new(Cache::in_memory()),
            http,
            dispatch,
            Arc::new(|_| {}),
        );
        (Arc::new(core), rx)
    }

    #[test]
    fn default_config_comes_from_the_config_schema() {
        let clocks = plugins::built_in()
            .into_iter()
            .find(|p| p.id == "clocks")
            .unwrap();
        assert_eq!(default_config(&clocks)["zones"][1]["label"], "ROME");
        let mut bare = (*clocks).clone();
        bare.config_schema = None;
        assert_eq!(default_config(&bare), serde_json::json!({}));
    }

    #[tokio::test]
    async fn plugins_start_when_the_host_is_ready_after_the_core() {
        let state = CoreState::default();
        let (core, mut requests) = core();
        state.set_core(core);
        assert!(
            requests.try_recv().is_err(),
            "nothing is sent before the host listens"
        );
        state.host_ready();
        let request = requests.recv().await.unwrap();
        assert_eq!(request.plugin, "clocks");
        assert_eq!(request.config["zones"][0]["tz"], "America/New_York");
    }

    #[tokio::test]
    async fn plugins_start_when_the_core_is_built_after_the_host_is_ready() {
        let state = CoreState::default();
        assert!(state.bridge().is_none());
        state.host_ready();
        let (core, mut requests) = core();
        state.set_core(core);
        assert!(state.bridge().is_some());
        assert_eq!(requests.recv().await.unwrap().plugin, "clocks");
    }
}
