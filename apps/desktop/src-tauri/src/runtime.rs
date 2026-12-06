//! Wires the data core into the app (ADR 0005, ADR 0014): the cache, the shared HTTP client, the
//! plugin bridge, the scheduler and the logo store. Built-in plugins start once both the core is
//! built and the ticker page's plugin host says it's ready, whichever comes last, so no fetch is
//! sent before anything listens.

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex};

use crate::cache::{Cache, now_ms};
use crate::events::{EventSink, GameEvents};
use crate::logos::{self, Logos};
use crate::model::config::{Config, RefreshSpeed};
use crate::model::manifest::PluginManifest;
use crate::net::HttpClient;
use crate::plugins::{self, Bridge, Dispatch, WorkerSource};
use crate::scheduler::{Scheduler, Sink, Update};

/// The latest update per source, so a ticker page that (re)loads gets everything at once
/// (`items_snapshot`) instead of waiting for each source's next refresh.
#[derive(Default)]
pub struct Board(Mutex<BoardInner>);

#[derive(Default)]
struct BoardInner {
    latest: BTreeMap<String, Update>,
    next_seq: u64,
}

impl Board {
    fn inner(&self) -> std::sync::MutexGuard<'_, BoardInner> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Stamps `update` with the next sequence number, keeps it as its source's latest, and returns
    /// it for sending. Arrival order decides what's newest, never the wall clock (#164): cached
    /// items republished after a source comes back on replace the empty update that cleared it.
    pub fn record(&self, mut update: Update) -> Update {
        let mut inner = self.inner();
        inner.next_seq += 1;
        update.seq = inner.next_seq;
        inner.latest.insert(update.source.clone(), update.clone());
        update
    }

    /// The latest update of every source.
    pub fn snapshot(&self) -> Vec<Update> {
        self.inner().latest.values().cloned().collect()
    }

    /// The link of `source`'s item `id` that's on the board now, if it has an http(s) one. Clicks
    /// name an item, never a URL, so the page can only open links that a source gave (#39).
    pub fn link(&self, source: &str, id: &str) -> Option<String> {
        self.inner()
            .latest
            .get(source)?
            .items
            .iter()
            .find(|item| item.id == id)
            .and_then(|item| item.url.clone())
            .filter(|url| crate::plugins::validate::is_http_url(url))
    }

    /// Whether `url` is the logo of one of `source`'s items on the board now. The ticker asks for
    /// logos by URL, so the core fetches only the ones a source gave (like [`link`](Self::link)).
    pub fn has_logo(&self, source: &str, url: &str) -> bool {
        self.inner()
            .latest
            .get(source)
            .is_some_and(|update| logos::urls(&update.items).any(|u| u == url))
    }
}

/// How much slower everything refreshes while the ticker is hidden (refresh rule 4).
pub const HIDDEN_SLOWDOWN: f64 = 4.0;

/// The scheduler's pace: the refresh speed setting, and four times slower while the ticker is
/// hidden (docs/data-sources.md, rule 4; locked screen and low power: #175).
pub fn pace(speed: RefreshSpeed, hidden: bool) -> f64 {
    speed.factor() * if hidden { HIDDEN_SLOWDOWN } else { 1.0 }
}

/// What a running source was started with; a change restarts it.
#[derive(Debug, Clone, PartialEq)]
struct Running {
    config: serde_json::Value,
    provider: Option<String>,
}

/// The running data core.
pub struct Core {
    bridge: Arc<Bridge>,
    scheduler: Scheduler,
    sink: Sink,
    cache: Arc<Cache>,
    plugins: Arc<[Arc<PluginManifest>]>,
    logos: Arc<Logos>,
    /// What each running source was started with.
    running: Mutex<HashMap<String, Running>>,
    /// What each source was last started with, kept while it's off: its cached items belong to
    /// these settings.
    last_started: Mutex<HashMap<String, Running>>,
}

impl Core {
    /// Builds the core. Its logo worker waits for [`start_logos`](Self::start_logos). Game events
    /// found in an update go to `events` right after the update goes to `sink`.
    pub fn new(
        cache: Arc<Cache>,
        http: Arc<HttpClient>,
        dispatch: Dispatch,
        sink: Sink,
        events: EventSink,
    ) -> Self {
        let plugins: Arc<[Arc<PluginManifest>]> = plugins::built_in().into();
        let logos = Logos::new(Arc::clone(&http), Arc::clone(&cache));
        // New items queue their logos for prefetching, on their source's declared hosts, and are
        // compared with their previous versions for game events (#47).
        let sink: Sink = {
            let (plugins, logos) = (Arc::clone(&plugins), Arc::clone(&logos));
            let games = Mutex::new(GameEvents::default());
            Arc::new(move |update: Update| {
                if let Some(plugin) = plugins.iter().find(|p| p.id == update.source) {
                    logos.prefetch(&update.items, &hosts(plugin));
                }
                let found = games
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .observe(&update);
                sink(update);
                found.into_iter().for_each(|event| events(event));
            })
        };
        Core {
            bridge: Bridge::new(http, dispatch),
            scheduler: Scheduler::new(Arc::clone(&cache), Arc::clone(&sink)),
            sink,
            cache,
            plugins,
            logos,
            running: Mutex::default(),
            last_started: Mutex::default(),
        }
    }

    pub fn bridge(&self) -> &Arc<Bridge> {
        &self.bridge
    }

    /// Starts fetching logos. Must be called within the tokio runtime.
    pub fn start_logos(&self) {
        self.logos.start();
    }

    /// The logo at `url` for a card of `source`'s, fetched only from the hosts its `plugin.json`
    /// declares (#212). `None` for an unknown source or a logo that can't be had.
    pub async fn logo(&self, source: &str, url: &str) -> Option<logos::Logo> {
        let plugin = self.plugins.iter().find(|p| p.id == source)?;
        self.logos.get(url, &hosts(plugin)).await
    }

    /// Runs the modules `config` turns on and stops the rest. A module whose settings or provider
    /// changed restarts; `restart_all` restarts every one (a reloaded page). Each still waits out
    /// its minimum interval since its last refresh. Must be called within the tokio runtime.
    fn apply(&self, config: &Config, restart_all: bool) {
        let mut running = self.running.lock().unwrap_or_else(|e| e.into_inner());
        for plugin in self.plugins.iter() {
            let wanted = config
                .module(&plugin.id)
                .filter(|m| m.enabled)
                .map(|m| Running {
                    // A module listed without settings gets the plugin's defaults.
                    config: if m.config.is_null() {
                        default_config(plugin)
                    } else {
                        m.config.clone()
                    },
                    provider: m.provider.clone(),
                });
            match wanted {
                Some(wanted) => {
                    if restart_all || running.get(&plugin.id) != Some(&wanted) {
                        // New settings: items cached under the old ones would show wrong data
                        // until the first refresh, so they go.
                        let mut last = self.last_started.lock().unwrap_or_else(|e| e.into_inner());
                        if last.get(&plugin.id).is_some_and(|old| *old != wanted) {
                            self.cache.forget_items(&plugin.id);
                        }
                        last.insert(plugin.id.clone(), wanted.clone());
                        self.scheduler.start(Arc::new(WorkerSource::new(
                            Arc::clone(plugin),
                            wanted.config.clone(),
                            Arc::clone(&self.bridge),
                        )));
                        running.insert(plugin.id.clone(), wanted);
                    }
                }
                None => {
                    if running.remove(&plugin.id).is_some() {
                        self.scheduler.stop(&plugin.id);
                        // Its items leave the strip and the snapshot.
                        let now = now_ms();
                        (self.sink)(Update {
                            source: plugin.id.clone(),
                            items: Vec::new(),
                            fetched_at: now,
                            stale_after: now,
                            cached: false,
                            seq: 0,
                        });
                    }
                }
            }
        }
        for module in &config.modules {
            if !self.plugins.iter().any(|p| p.id == module.plugin) {
                eprintln!("config.json: no plugin {:?}; skipping it", module.plugin);
            }
        }
    }
}

/// The hosts `plugin` declares.
fn hosts(plugin: &PluginManifest) -> Vec<&str> {
    plugin.hosts.iter().map(String::as_str).collect()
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

/// The core, once built, the config to run it with, and whether the plugin host is ready.
/// Managed from startup.
#[derive(Default)]
pub struct CoreState(Mutex<Inner>);

#[derive(Default)]
struct Inner {
    core: Option<Arc<Core>>,
    config: Config,
    host_ready: bool,
    ticker_hidden: bool,
}

impl Inner {
    /// Sets the scheduler's pace from the config and the ticker's visibility.
    fn apply_pace(&self) {
        if let Some(core) = &self.core {
            core.scheduler
                .set_pace(pace(self.config.refresh_speed, self.ticker_hidden));
        }
    }
}

impl CoreState {
    fn inner(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The config the core runs with (the defaults until it's loaded).
    pub fn config(&self) -> Config {
        self.inner().config.clone()
    }

    /// The core, once built.
    pub fn core(&self) -> Option<Arc<Core>> {
        self.inner().core.clone()
    }

    /// The bridge, once the core is built.
    pub fn bridge(&self) -> Option<Arc<Bridge>> {
        self.inner()
            .core
            .as_ref()
            .map(|core| Arc::clone(core.bridge()))
    }

    /// The core is built, with `config`; starts its modules if the host is already waiting.
    pub fn set_core(&self, core: Arc<Core>, config: Config) {
        let mut inner = self.inner();
        if inner.host_ready {
            core.apply(&config, true);
        }
        inner.core = Some(core);
        inner.config = config;
        inner.apply_pace();
    }

    /// The ticker was shown or hidden: hidden, everything refreshes four times slower.
    pub fn set_ticker_hidden(&self, hidden: bool) {
        let mut inner = self.inner();
        inner.ticker_hidden = hidden;
        inner.apply_pace();
    }

    /// The plugin host is listening (again, after a reload); starts every module.
    pub fn host_ready(&self) {
        let mut inner = self.inner();
        inner.host_ready = true;
        if let Some(core) = &inner.core {
            core.apply(&inner.config, true);
        }
    }

    /// `config.json` changed: starts, stops and restarts modules to match. Must be called within
    /// the tokio runtime.
    pub fn set_config(&self, config: Config) {
        let mut inner = self.inner();
        if inner.host_ready
            && let Some(core) = &inner.core
        {
            core.apply(&config, false);
        }
        inner.config = config;
        inner.apply_pace();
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
            seq: 0,
        }
    }

    #[test]
    fn keeps_the_latest_update_per_source_in_arrival_order() {
        let board = Board::default();
        let first = board.record(update("weather", 5));
        board.record(update("clocks", 20));
        // Arrived later, so newer, even though fetched earlier (cached items after a re-enable,
        // or the clock set back).
        let last = board.record(update("clocks", 15));
        assert!(last.seq > first.seq);
        let snapshot = board.snapshot();
        let seen: Vec<(&str, i64)> = snapshot
            .iter()
            .map(|u| (u.source.as_str(), u.fetched_at))
            .collect();
        assert_eq!(seen, [("clocks", 15), ("weather", 5)]);
    }

    #[test]
    fn serializes_as_the_generated_ts_type() {
        let json = serde_json::to_value(update("clocks", 7)).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "source": "clocks", "items": [], "fetchedAt": 7, "staleAfter": 8, "cached": false,
                "seq": 0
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
        let (core, requests, _updates) = core_with_updates();
        (core, requests)
    }

    /// A core whose fetch requests and published updates go to channels.
    fn core_with_updates() -> (
        Arc<Core>,
        mpsc::UnboundedReceiver<FetchRequest>,
        mpsc::UnboundedReceiver<Update>,
    ) {
        let (tx, rx) = mpsc::unbounded_channel();
        let tx = Mutex::new(tx);
        let dispatch: Dispatch = Arc::new(move |request| {
            let _ = tx.lock().unwrap().send(request);
        });
        let (utx, urx) = mpsc::unbounded_channel();
        let sink: Sink = Arc::new(move |update| {
            let _ = utx.send(update);
        });
        let http = Arc::new(HttpClient::with_timeout(Duration::from_secs(1)).unwrap());
        let core = Core::new(
            Arc::new(Cache::in_memory()),
            http,
            dispatch,
            sink,
            Arc::new(|_| {}),
        );
        (Arc::new(core), rx, urx)
    }

    /// The default config with only the clocks module: these tests follow one module, and
    /// clocks needs no network.
    fn defaults() -> Config {
        let mut config = crate::config::defaults(&plugins::built_in());
        config.modules.retain(|m| m.plugin == "clocks");
        config
    }

    #[test]
    fn the_board_gives_links_only_for_items_it_holds_and_only_http() {
        use crate::model::item::{ItemContent, TextItem, TickerItem};
        let item = |id: &str, url: Option<&str>| TickerItem {
            id: id.into(),
            source: "news".into(),
            updated_at: 0,
            group: None,
            priority: None,
            url: url.map(str::to_owned),
            content: ItemContent::Text(TextItem {
                text: "t".into(),
                icon: None,
            }),
        };
        let board = Board::default();
        board.record(Update {
            source: "news".into(),
            items: vec![
                item("a", Some("https://example.com/a")),
                item("b", None),
                item("c", Some("javascript:alert(1)")),
            ],
            fetched_at: 0,
            stale_after: 0,
            cached: false,
            seq: 0,
        });
        assert_eq!(
            board.link("news", "a").as_deref(),
            Some("https://example.com/a")
        );
        assert_eq!(board.link("news", "b"), None);
        assert_eq!(board.link("news", "c"), None);
        assert_eq!(board.link("news", "https://example.com/a"), None);
        assert_eq!(board.link("news", "missing"), None);
        // Another source's item with the same id isn't this one.
        assert_eq!(board.link("other", "a"), None);
    }

    #[test]
    fn every_built_in_plugin_is_on_by_default() {
        let config = crate::config::defaults(&plugins::built_in());
        let on: Vec<&str> = config
            .modules
            .iter()
            .filter(|m| m.enabled)
            .map(|m| m.plugin.as_str())
            .collect();
        assert_eq!(
            on,
            ["clocks", "rss-headlines", "espn-scores", "yahoo-stocks"]
        );
    }

    #[test]
    fn default_config_comes_from_the_config_schema() {
        let clocks = plugins::built_in()
            .into_iter()
            .find(|p| p.id == "clocks")
            .unwrap();
        assert_eq!(default_config(&clocks)["zones"][1]["label"], "LONDON");
        let mut bare = (*clocks).clone();
        bare.config_schema = None;
        assert_eq!(default_config(&bare), serde_json::json!({}));
    }

    #[tokio::test]
    async fn plugins_start_when_the_host_is_ready_after_the_core() {
        let state = CoreState::default();
        let (core, mut requests) = core();
        state.set_core(core, defaults());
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
        state.set_core(core, defaults());
        assert!(state.bridge().is_some());
        assert_eq!(requests.recv().await.unwrap().plugin, "clocks");
    }

    #[tokio::test(start_paused = true)]
    async fn config_changes_start_stop_and_restart_modules() {
        let state = CoreState::default();
        let (core, mut requests, mut updates) = core_with_updates();
        let cache = Arc::clone(&core.cache);
        state.set_core(Arc::clone(&core), defaults());
        state.host_ready();
        let first = requests.recv().await.unwrap();
        assert_eq!(first.plugin, "clocks");
        cache.put_items("clocks", &[], 1);

        // The same config again: nothing restarts.
        state.set_config(defaults());
        tokio::task::yield_now().await;
        assert!(requests.try_recv().is_err());

        // Turned off: stopped, and its items cleared from the strip.
        let mut off = defaults();
        off.modules[0].enabled = false;
        state.set_config(off.clone());
        let cleared = updates.recv().await.unwrap();
        assert_eq!(
            (cleared.source.as_str(), cleared.items.len()),
            ("clocks", 0)
        );
        // Off stays off.
        state.set_config(off);
        tokio::time::sleep(Duration::from_secs(120)).await;
        assert!(requests.try_recv().is_err());
        assert!(updates.try_recv().is_err());

        // Back on with new settings: the old settings' cached items are dropped, and it runs with
        // the new ones.
        let mut changed = defaults();
        changed.modules[0].config =
            serde_json::json!({ "zones": [{ "label": "UTC", "tz": "UTC" }] });
        state.set_config(changed);
        assert!(
            cache.items("clocks").is_none(),
            "old settings' items forgotten"
        );
        let request = requests.recv().await.unwrap();
        assert_eq!(request.config["zones"][0]["label"], "UTC");
    }

    #[tokio::test]
    async fn re_enabling_with_the_same_settings_keeps_the_cache() {
        let state = CoreState::default();
        let (core, mut requests) = core();
        let cache = Arc::clone(&core.cache);
        state.set_core(Arc::clone(&core), defaults());
        state.host_ready();
        requests.recv().await.unwrap();
        cache.put_items("clocks", &[], 1);
        let mut off = defaults();
        off.modules[0].enabled = false;
        state.set_config(off);
        state.set_config(defaults());
        assert!(cache.items("clocks").is_some());
    }

    #[tokio::test]
    async fn a_module_without_settings_gets_the_plugin_defaults() {
        let state = CoreState::default();
        let (core, mut requests) = core();
        let mut config = defaults();
        config.modules[0].config = serde_json::Value::Null;
        config.modules.push(crate::model::config::ModuleConfig {
            plugin: "no-such-plugin".into(),
            enabled: true,
            provider: None,
            fallback: Vec::new(),
            config: serde_json::Value::Null,
        });
        state.set_core(core, config);
        state.host_ready();
        let request = requests.recv().await.unwrap();
        assert_eq!(request.config["zones"][0]["label"], "NYC");
    }

    #[tokio::test]
    async fn a_module_missing_from_the_config_never_runs() {
        let state = CoreState::default();
        let (core, mut requests) = core();
        state.set_core(core, Config::default());
        state.host_ready();
        tokio::task::yield_now().await;
        assert!(requests.try_recv().is_err());
    }

    #[test]
    fn pace_follows_the_speed_setting_and_slows_while_hidden() {
        assert_eq!(pace(RefreshSpeed::Normal, false), 1.0);
        assert_eq!(pace(RefreshSpeed::Live, false), 0.5);
        assert_eq!(pace(RefreshSpeed::Saver, false), 3.0);
        assert_eq!(pace(RefreshSpeed::Normal, true), 4.0);
        assert_eq!(pace(RefreshSpeed::Saver, true), 12.0);
    }

    #[tokio::test(start_paused = true)]
    async fn a_hidden_ticker_refreshes_four_times_slower() {
        let state = CoreState::default();
        let (core, mut requests) = core();
        state.set_core(core, defaults());
        state.host_ready();
        requests.recv().await.unwrap();
        state.set_ticker_hidden(true);
        // Clocks refresh hourly: hidden, the wait is 4 h ±10% jitter, so at least 3.6 h.
        tokio::time::sleep(Duration::from_secs(2 * 3600)).await;
        assert!(requests.try_recv().is_err());
        // Shown again: overdue, so at once.
        state.set_ticker_hidden(false);
        assert!(requests.recv().await.is_some());
    }

    #[tokio::test(start_paused = true)]
    async fn a_changed_refresh_speed_reaches_the_scheduler() {
        let state = CoreState::default();
        let (core, mut requests) = core();
        state.set_core(Arc::clone(&core), defaults());
        state.host_ready();
        // Answer the fetch, so the next wait is the plain interval, not a backoff.
        let first = requests.recv().await.unwrap();
        let answered = core.bridge().result(
            &first.request_id,
            crate::plugins::contract::PluginResult::Items(crate::plugins::contract::FetchedItems {
                items: Vec::new(),
                next_refresh_ms: None,
            }),
        );
        assert!(answered.is_ok());
        // Live: hourly clocks refresh within 33 minutes (30 min ±10%).
        let mut live = defaults();
        live.refresh_speed = RefreshSpeed::Live;
        state.set_config(live);
        tokio::time::sleep(Duration::from_secs(33 * 60)).await;
        assert!(requests.try_recv().is_ok());
    }

    #[tokio::test(start_paused = true)]
    async fn game_events_come_from_refreshes_right_after_their_items() {
        use crate::events::tests::game;
        use crate::model::item::GameState::{In, Post};
        use crate::plugins::contract::{FetchedItems, PluginResult};

        // Updates and events go to one log, in the order the core sends them.
        let log = Arc::new(Mutex::new(Vec::<String>::new()));
        let events: EventSink = {
            let log = Arc::clone(&log);
            Arc::new(move |event| {
                let kind = serde_json::to_value(event).unwrap()["kind"].clone();
                log.lock().unwrap().push(kind.as_str().unwrap().to_owned());
            })
        };
        let (utx, mut updates) = mpsc::unbounded_channel();
        let sink: Sink = {
            let log = Arc::clone(&log);
            Arc::new(move |update: Update| {
                let tag = if update.cached { "cached" } else { "items" };
                log.lock().unwrap().push(tag.to_owned());
                let _ = utx.send(update);
            })
        };
        let (tx, mut requests) = mpsc::unbounded_channel();
        let tx = Mutex::new(tx);
        let dispatch: Dispatch = Arc::new(move |request| {
            let _ = tx.lock().unwrap().send(request);
        });
        let http = Arc::new(HttpClient::with_timeout(Duration::from_secs(1)).unwrap());
        let core = Arc::new(Core::new(
            Arc::new(Cache::in_memory()),
            http,
            dispatch,
            sink,
            events,
        ));
        let mut config = crate::config::defaults(&plugins::built_in());
        config.modules.retain(|m| m.plugin == "espn-scores");
        // Cached items from the last run: shown first, but never compared with.
        core.cache.put_items(
            "espn-scores",
            &[game("espn:nfl:1", In, Some(0), Some(0))],
            now_ms(),
        );
        let state = CoreState::default();
        state.set_core(Arc::clone(&core), config);
        state.host_ready();
        assert!(updates.recv().await.unwrap().cached);

        // Live refreshes, 15 s apart: the restart's first sees 7–0, the next 7–3, then the final.
        let versions = [
            game("espn:nfl:1", In, Some(7), Some(0)),
            game("espn:nfl:1", In, Some(7), Some(3)),
            game("espn:nfl:1", Post, Some(7), Some(3)),
        ];
        for version in versions {
            let request = requests.recv().await.unwrap();
            assert_eq!(request.plugin, "espn-scores");
            let answered = core.bridge().result(
                &request.request_id,
                PluginResult::Items(FetchedItems {
                    items: vec![serde_json::to_value(version).unwrap()],
                    next_refresh_ms: Some(15_000.0),
                }),
            );
            assert!(answered.is_ok());
            assert_eq!(updates.recv().await.unwrap().items.len(), 1);
        }
        assert_eq!(
            *log.lock().unwrap(),
            [
                "cached",
                "items",
                "items",
                "score_changed",
                "items",
                "game_final"
            ]
        );
    }
}
