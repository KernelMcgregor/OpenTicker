pub mod cache;
pub mod config;
pub mod events;
pub mod fixtures;
pub mod hotkey;
pub mod logos;
pub mod model;
pub mod net;
pub mod plugins;
pub mod runtime;
pub mod scheduler;
pub mod secrets;
pub mod tray;
pub mod window;

/// Label of the ticker window, as declared in `tauri.conf.json`.
pub const TICKER_WINDOW: &str = "ticker";
/// Label of the settings window, as declared in `tauri.conf.json`.
pub const SETTINGS_WINDOW: &str = "settings";

/// Windows whose placement survives a restart. Only where and how big, never whether shown, so a
/// ticker hidden at quit still opens visible.
pub const PLACED_WINDOWS: [&str; 2] = [TICKER_WINDOW, SETTINGS_WINDOW];

/// Name of the launch-at-login entry (the LaunchAgent label on macOS, the Run value on Windows).
/// Dev builds get their own, so turning it on from `pnpm tauri dev` never replaces an installed
/// app's entry. Don't change these after release: old entries would be left behind.
pub const LOGIN_ITEM: &str = if cfg!(debug_assertions) {
    "dev.openticker.desktop.dev"
} else {
    "dev.openticker.desktop"
};

/// If launch at login is on, writes the entry again so it points at this copy of the app, in case
/// the app was moved or renamed since it was turned on.
fn refresh_login_item<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    use tauri_plugin_autostart::ManagerExt;
    let autolaunch = app.autolaunch();
    if autolaunch.is_enabled().unwrap_or(false)
        && let Err(err) = autolaunch.enable()
    {
        eprintln!("refreshing the launch-at-login entry failed: {err}");
    }
}

/// Whether the ticker is paused from the tray. The tray's checkmark sets it; the ticker page reads
/// it on load (`ticker_paused`), so a reload doesn't lose it.
#[derive(Default)]
pub(crate) struct PauseState(std::sync::atomic::AtomicBool);

impl PauseState {
    pub(crate) fn set(&self, paused: bool) {
        self.0.store(paused, std::sync::atomic::Ordering::Relaxed);
    }

    pub(crate) fn get(&self) -> bool {
        self.0.load(std::sync::atomic::Ordering::Relaxed)
    }
}

/// The tray's pause state, for the ticker page when it loads.
#[tauri::command]
fn ticker_paused(state: tauri::State<'_, PauseState>) -> bool {
    state.get()
}

/// The event that carries a source's items to the ticker (`scheduler::Update`, `ItemsUpdate` in
/// TS). Keep in step with `ITEMS_EVENT` in src/ticker/main.ts.
pub const ITEMS_EVENT: &str = "items:updated";

/// The event that carries a game's `score_changed` or `game_final` to the ticker
/// (`events::GameEvent`), right after the `items:updated` it came from (ADR 0031). Nothing
/// listens yet: the interruption queue (#62) will, with a `GAME_EVENT` in src/ticker/main.ts kept
/// in step with this one.
pub const GAME_EVENT: &str = "game:event";

/// The event that carries the `display` section of config.json to the ticker. Keep in step with
/// `DISPLAY_EVENT` in src/ticker/main.ts.
pub const DISPLAY_EVENT: &str = "config:display";

/// The event that carries the channels to play, in order (`model::channel::Channel`): sent when
/// modules are turned on or off or reordered. Keep in step with `CHANNELS_EVENT` in
/// src/ticker/main.ts.
pub const CHANNELS_EVENT: &str = "config:channels";

/// The channels `config` plays: its enabled modules, in order, labeled by the built-in plugins.
fn channels_of(config: &model::config::Config) -> Vec<model::channel::Channel> {
    let plugins = plugins::built_in();
    model::channel::channels(config, plugins.iter().map(|p| p.as_ref()))
}

/// The channels to play, for a ticker page that just loaded.
#[tauri::command]
fn channels(core: tauri::State<'_, runtime::CoreState>) -> Vec<model::channel::Channel> {
    channels_of(&core.config())
}

/// The current `display` settings, for a ticker page that just loaded.
#[tauri::command]
fn display_config(core: tauri::State<'_, runtime::CoreState>) -> model::config::DisplayConfig {
    core.config().display
}

/// The latest items of every source, for a ticker page that just loaded.
#[tauri::command]
fn items_snapshot(board: tauri::State<'_, runtime::Board>) -> Vec<scheduler::Update> {
    board.snapshot()
}

/// Opens the link of `source`'s item `id` in the default browser: clicking a headline (#39). The page
/// names an item, never a URL; the link comes from the board and must be http(s).
#[tauri::command]
fn open_item(
    app: tauri::AppHandle,
    board: tauri::State<'_, runtime::Board>,
    source: String,
    id: String,
) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let url = board.link(&source, &id).ok_or("no link for that item")?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|err| err.to_string())
}

/// The logo at `url` for a card of `source`'s (#188), framed as `logos::Logo::framed` describes.
/// Only a logo of an item on the board now, from the hosts the source declares (#212); an error
/// means the card keeps its placeholder.
#[tauri::command]
async fn logo(
    core: tauri::State<'_, runtime::CoreState>,
    board: tauri::State<'_, runtime::Board>,
    source: String,
    url: String,
) -> Result<tauri::ipc::Response, String> {
    if !board.has_logo(&source, &url) {
        return Err("no such logo on the board".into());
    }
    let core = core.core().ok_or("the core isn't ready")?;
    let logo = core.logo(&source, &url).await.ok_or("no logo")?;
    Ok(tauri::ipc::Response::new(logo.framed()))
}

/// `ctx.http` for the plugin worker (ADR 0014): the bridge checks the request id and the plugin's
/// hosts.
#[tauri::command]
async fn plugin_http(
    core: tauri::State<'_, runtime::CoreState>,
    request_id: String,
    url: String,
    read_as: plugins::contract::ReadAs,
    auth: Option<plugins::contract::HttpAuth>,
) -> Result<serde_json::Value, plugins::contract::HttpErrorData> {
    use plugins::contract::{HttpErrorData, HttpErrorKind};
    let bridge = core
        .bridge()
        .ok_or_else(|| HttpErrorData::new(HttpErrorKind::Network, "the core isn't ready"))?;
    bridge.http(&request_id, &url, read_as, auth).await
}

/// The plugin worker's result for a fetch.
#[tauri::command]
fn plugin_result(
    core: tauri::State<'_, runtime::CoreState>,
    request_id: String,
    result: plugins::contract::PluginResult,
) -> Result<(), String> {
    core.bridge()
        .ok_or("the core isn't ready")?
        .result(&request_id, result)
}

/// The ticker page's plugin host is listening for fetches. Async, so it runs in the tokio runtime
/// that the scheduler spawns its tasks on.
#[tauri::command]
async fn plugin_host_ready(core: tauri::State<'_, runtime::CoreState>) -> Result<(), String> {
    core.host_ready();
    Ok(())
}

/// The ticker was shown or hidden: sources refresh four times slower while it's hidden.
pub(crate) fn ticker_visibility_changed<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    hidden: bool,
) {
    use tauri::Manager;
    if let Some(core) = app.try_state::<runtime::CoreState>() {
        core.set_ticker_hidden(hidden);
    }
}

/// Keeps the config watcher alive for the app's lifetime (dropping it stops watching).
struct ConfigWatcher(
    #[expect(dead_code, reason = "held only to stay alive")] Option<notify::RecommendedWatcher>,
);

/// Builds the data core off the main thread (opening the cache can rename a bad file; loading the
/// config can write the default one) and hands it to `CoreState`, then watches `config.json`.
fn start_core(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    use tauri::{Emitter, Manager};
    let cache_path = app.path().app_data_dir()?.join("cache.sqlite");
    let config_path = app.path().app_config_dir()?.join("config.json");
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let store = match tokio::task::spawn_blocking(move || {
            let plugins = plugins::built_in();
            let store = config::ConfigStore::load(config_path, config::defaults(&plugins));
            // A module new in this version joins an existing config.json once (ADR 0024).
            store.offer_new_modules(&plugins);
            store
        })
        .await
        {
            Ok(store) => std::sync::Arc::new(store),
            Err(err) => {
                eprintln!("loading the config failed: {err}");
                return;
            }
        };
        let cache = match tokio::task::spawn_blocking(move || cache::Cache::open(&cache_path)).await
        {
            Ok(cache) => std::sync::Arc::new(cache),
            Err(err) => {
                eprintln!("opening the cache failed: {err}");
                return;
            }
        };
        let http = match net::HttpClient::new() {
            Ok(http) => std::sync::Arc::new(http.with_cache(std::sync::Arc::clone(&cache))),
            Err(err) => {
                eprintln!("the HTTP client didn't start: {err}");
                return;
            }
        };
        let dispatch: plugins::Dispatch = {
            let app = app.clone();
            std::sync::Arc::new(move |request| {
                if let Err(err) = app.emit_to(TICKER_WINDOW, "plugin:fetch", request) {
                    eprintln!("sending a plugin fetch failed: {err}");
                }
            })
        };
        // Runs under the scheduler's lock: record and emit, nothing else.
        let sink: scheduler::Sink = {
            let app = app.clone();
            std::sync::Arc::new(move |update| {
                let update = app.state::<runtime::Board>().record(update);
                if let Err(err) = app.emit_to(TICKER_WINDOW, ITEMS_EVENT, update) {
                    eprintln!("sending items to the ticker failed: {err}");
                }
            })
        };
        // Snapped before the store is managed, so a settling move can't be judged against the
        // restored placement first.
        window::apply_preset(&app, store.current().window.preset);
        app.manage(std::sync::Arc::clone(&store));
        let events: events::EventSink = {
            let app = app.clone();
            std::sync::Arc::new(move |event| {
                if let Err(err) = app.emit_to(TICKER_WINDOW, GAME_EVENT, event) {
                    eprintln!("sending a game event to the ticker failed: {err}");
                }
            })
        };
        let core = runtime::Core::new(cache, http, dispatch, sink, events);
        core.start_logos();
        let config = store.current();
        let display = config.display.clone();
        let channels = channels_of(&config);
        tray::sync_window(&app, &config.window);
        app.state::<runtime::CoreState>()
            .set_core(std::sync::Arc::new(core), config);
        // A page that asked before the config loaded got the defaults.
        if let Err(err) = app.emit_to(TICKER_WINDOW, DISPLAY_EVENT, display) {
            eprintln!("sending display settings failed: {err}");
        }
        if let Err(err) = app.emit_to(TICKER_WINDOW, CHANNELS_EVENT, channels) {
            eprintln!("sending channels failed: {err}");
        }

        // Re-applied live: each settled change that validates is applied; an invalid one is
        // reported and ignored. Reload and apply run together on the watcher's one thread, so
        // changes apply in the order they were made (inside the async runtime, which starting
        // sources needs).
        let apply_change = {
            let (app, store) = (app.clone(), std::sync::Arc::clone(&store));
            move || {
                // Compared with the store's last config, which also has changes saved from the
                // tray.
                let before = store.current();
                if let Some(config) = store.reload() {
                    let state = app.state::<runtime::CoreState>();
                    // Always, not only when the window section changed: a tray toggle that couldn't
                    // be saved (the file was invalid) left the window ahead of the config.
                    tray::sync_window(&app, &config.window);
                    // Always, like the toggles: re-snaps a window that drifted off its preset, and
                    // does nothing for `custom` or a window already in place.
                    window::apply_preset(&app, config.window.preset);
                    let display_changed = before.display != config.display;
                    let display = config.display.clone();
                    let channels = channels_of(&config);
                    let channels_changed = channels_of(&before) != channels;
                    tauri::async_runtime::block_on(async { state.set_config(config) });
                    if display_changed
                        && let Err(err) = app.emit_to(TICKER_WINDOW, DISPLAY_EVENT, display)
                    {
                        eprintln!("sending display settings failed: {err}");
                    }
                    if channels_changed
                        && let Err(err) = app.emit_to(TICKER_WINDOW, CHANNELS_EVENT, channels)
                    {
                        eprintln!("sending channels failed: {err}");
                    }
                }
            }
        };
        let watcher = config::watch(store.path(), apply_change.clone())
            .inspect_err(|err| eprintln!("watching config.json failed: {err}"))
            .ok();
        app.manage(ConfigWatcher(watcher));
        // An edit made between loading and watching isn't missed.
        tokio::task::spawn_blocking(apply_change);
    });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    use tauri::Manager;
    use window::placement::Store;

    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // Rust side only: no `opener:` permission is granted to any window (#39).
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name(LOGIN_ITEM)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            ticker_paused,
            items_snapshot,
            display_config,
            channels,
            plugin_http,
            plugin_result,
            plugin_host_ready,
            open_item,
            logo
        ])
        .setup(|app| {
            // Live in the menu bar only: no Dock icon, no app-switcher entry (spec, "How it runs").
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            // Managed before restoring, because restoring moves windows and their Moved events
            // save through it.
            app.manage(Store::new(app.handle())?);
            app.manage(PauseState::default());
            app.manage(runtime::CoreState::default());
            app.manage(runtime::Board::default());
            // Before the core, which applies config.json's window toggles to the tray's checkmarks.
            tray::build(app.handle())?;
            start_core(app.handle())?;
            let store = app.state::<Store>();
            // The ticker starts hidden (tauri.conf.json) so it never flashes in the wrong place.
            for label in PLACED_WINDOWS {
                if let Some(window) = app.get_webview_window(label)
                    && let Err(err) = store.restore(&window)
                {
                    eprintln!("restoring {label}'s placement failed: {err}");
                }
            }
            // A preset (not `custom`) wins over the restored placement: snapped before the ticker
            // first shows, so it never appears elsewhere and jumps.
            if let Ok(dir) = app.path().app_config_dir() {
                window::apply_preset(
                    app.handle(),
                    window::preset_on_disk(&dir.join("config.json")),
                );
            }
            if let Some(ticker) = app.get_webview_window(TICKER_WINDOW) {
                ticker.show()?;
            }
            refresh_login_item(app.handle());
            hotkey::register(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(
                event,
                tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_)
            ) && PLACED_WINDOWS.contains(&window.label())
            {
                let app = window.app_handle();
                app.state::<Store>().save_soon(app, window.label());
            }
            // Closing a window (Alt+F4, the red button) only hides it, so the tray can show it
            // again; quitting is in the tray.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && [TICKER_WINDOW, SETTINGS_WINDOW].contains(&window.label())
            {
                api.prevent_close();
                if let Err(err) = window.hide() {
                    eprintln!("hiding {} failed: {err}", window.label());
                } else if window.label() == TICKER_WINDOW {
                    ticker_visibility_changed(window.app_handle(), true);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Open Ticker")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<Store>().save(app, &PLACED_WINDOWS);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shipped_csp_is_strict() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let security = &conf["app"]["security"];
        let directive = |policy: &str, name: &str| {
            security[policy][name]
                .as_str()
                .unwrap_or_default()
                .to_owned()
        };
        const IPC: &str = "'self' ipc: http://ipc.localhost";
        // Only the core talks to the network (ADR 0005): the webviews reach nothing but IPC, and
        // images come from the page or the core as data, never straight from the web.
        assert_eq!(directive("csp", "connect-src"), IPC);
        assert_eq!(directive("csp", "script-src"), "'self'");
        assert_eq!(directive("csp", "img-src"), "'self' data:");
        assert_eq!(directive("csp", "object-src"), "'none'");
        assert_eq!(directive("csp", "default-src"), "'self'");
        // Dev only adds Vite's inline refresh script and its reload socket.
        assert_eq!(
            directive("devCsp", "connect-src"),
            format!("{IPC} ws://localhost:1420")
        );
        assert_eq!(directive("devCsp", "img-src"), "'self' data:");
        assert_eq!(directive("devCsp", "default-src"), "'self'");
        for policy in ["csp", "devCsp"] {
            let all = security[policy].to_string();
            assert!(!all.contains("unsafe-eval"), "{policy}: {all}");
            assert!(
                !all.contains("https:") && !all.contains('*'),
                "{policy}: {all}"
            );
        }
    }

    #[test]
    fn pause_state_round_trips() {
        let state = PauseState::default();
        assert!(!state.get());
        state.set(true);
        assert!(state.get());
        state.set(false);
        assert!(!state.get());
    }

    #[test]
    fn login_item_is_reverse_dns_and_separate_for_dev_builds() {
        assert!(LOGIN_ITEM.starts_with("dev.openticker.desktop"));
        assert!(!LOGIN_ITEM.contains(' '));
        assert_eq!(LOGIN_ITEM.ends_with(".dev"), cfg!(debug_assertions));
    }

    #[test]
    fn config_declares_ticker_and_settings_windows() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let labels: Vec<&str> = conf["app"]["windows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|w| w["label"].as_str().unwrap())
            .collect();
        assert_eq!(labels, [TICKER_WINDOW, SETTINGS_WINDOW]);
    }

    #[test]
    fn ticker_window_is_frameless_transparent_and_on_top() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        // Transparency on macOS needs the private API (no Mac App Store; ADR 0011).
        assert_eq!(conf["app"]["macOSPrivateApi"], true);
        let ticker = conf["app"]["windows"]
            .as_array()
            .unwrap()
            .iter()
            .find(|w| w["label"] == TICKER_WINDOW)
            .unwrap();
        for (key, want) in [
            ("decorations", false),
            ("transparent", true),
            ("alwaysOnTop", true),
            ("skipTaskbar", true),
            ("resizable", true),
            ("shadow", false),
            // The tray's "Show on all Spaces" starts checked to match.
            ("visibleOnAllWorkspaces", true),
            // Shown by setup once its saved placement is restored.
            ("visible", false),
        ] {
            assert_eq!(ticker[key], want, "ticker window `{key}`");
        }
        // Smallest size the spec allows (docs/spec.md, section 1.1.1).
        assert_eq!(ticker["minWidth"], 120);
        assert_eq!(ticker["minHeight"], 24);
    }
}
