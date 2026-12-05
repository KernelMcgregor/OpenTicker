//! `config.json` on disk (ADR 0008): loaded at startup, written with defaults if missing, watched
//! for changes. A file that doesn't validate is reported and left alone: the app keeps running on
//! the last good config and never overwrites what the user wrote.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, mpsc};
use std::time::Duration;

use notify::{RecursiveMode, Watcher};

use crate::model::config::{Config, ModuleConfig};
use crate::model::manifest::PluginManifest;
use crate::runtime::default_config;

/// How long the file must be quiet before a change is applied (editors write in bursts).
pub const DEBOUNCE: Duration = Duration::from_millis(300);

/// The default config: every built-in plugin on, with its `configSchema` default.
pub fn defaults(plugins: &[Arc<PluginManifest>]) -> Config {
    Config {
        schema: None,
        modules: plugins
            .iter()
            .map(|plugin| ModuleConfig {
                plugin: plugin.id.clone(),
                enabled: true,
                provider: None,
                fallback: Vec::new(),
                config: default_config(plugin),
            })
            .collect(),
        ..Config::default()
    }
}

/// The config file and the last good config read from it.
pub struct ConfigStore {
    path: PathBuf,
    current: Mutex<Config>,
}

impl ConfigStore {
    /// Loads `path`. A missing file is written with `defaults`; an invalid one is reported and
    /// `defaults` used until it's fixed.
    pub fn load(path: PathBuf, defaults: Config) -> Self {
        let config = match std::fs::read_to_string(&path) {
            Ok(json) => Config::parse(&json).unwrap_or_else(|err| {
                eprintln!("{err}; using the defaults until it's fixed");
                defaults
            }),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                if let Err(err) = write_new(&path, &defaults) {
                    eprintln!("writing a default config.json failed: {err}");
                }
                defaults
            }
            Err(err) => {
                eprintln!("reading config.json failed ({err}); using the defaults");
                defaults
            }
        };
        ConfigStore {
            path,
            current: Mutex::new(config),
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// The last good config.
    pub fn current(&self) -> Config {
        self.current
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// Reads the file again. Returns the new config if it's valid and different; otherwise keeps
    /// the last good one (reporting why) and returns `None`.
    pub fn reload(&self) -> Option<Config> {
        let json = match std::fs::read_to_string(&self.path) {
            Ok(json) => json,
            Err(err) => {
                eprintln!("reading config.json failed ({err}); keeping the last good config");
                return None;
            }
        };
        let config = match Config::parse(&json) {
            Ok(config) => config,
            Err(err) => {
                eprintln!("{err}; keeping the last good config");
                return None;
            }
        };
        let mut current = self.current.lock().unwrap_or_else(|e| e.into_inner());
        if *current == config {
            return None;
        }
        *current = config.clone();
        Some(config)
    }
}

/// Writes `config` to a new file at `path`, creating its folder.
fn write_new(path: &Path, config: &Config) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let json = serde_json::to_string_pretty(config).map_err(std::io::Error::other)?;
    std::fs::write(path, json + "\n")
}

/// Calls `on_change` (on its own thread) once the file at `path` has changed and then been quiet
/// for [`DEBOUNCE`]. Watches the folder, since editors often replace the file instead of writing
/// to it. Keep the returned watcher alive for as long as changes should be seen.
pub fn watch(
    path: &Path,
    on_change: impl Fn() + Send + 'static,
) -> notify::Result<notify::RecommendedWatcher> {
    // Debounced on its own thread, which also makes changes apply one at a time, in order.
    let dir = path.parent().unwrap_or(Path::new(".")).to_path_buf();
    let name = path.file_name().map(|n| n.to_os_string());
    let (tx, rx) = mpsc::channel::<()>();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        let event = match event {
            Ok(event) => event,
            Err(err) => {
                eprintln!("watching config.json: {err}");
                return;
            }
        };
        if event.paths.iter().any(|p| p.file_name() == name.as_deref()) {
            let _ = tx.send(());
        }
    })?;
    std::fs::create_dir_all(&dir)?;
    watcher.watch(&dir, RecursiveMode::NonRecursive)?;
    std::thread::spawn(move || {
        // Each change waits for a quiet spell; the thread ends when the watcher is dropped.
        while rx.recv().is_ok() {
            while rx.recv_timeout(DEBOUNCE).is_ok() {}
            on_change();
        }
    });
    Ok(watcher)
}

#[cfg(test)]
mod tests;
