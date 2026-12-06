//! `config.json` on disk (ADR 0008): loaded at startup, written with defaults if missing, watched
//! for changes. A file that doesn't validate is reported and left alone: the app keeps running on
//! the last good config and never overwrites what the user wrote.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::Duration;

use notify::{RecursiveMode, Watcher};

use crate::model::config::{Config, ConfigError, ModuleConfig};
use crate::model::manifest::PluginManifest;
use crate::runtime::default_config;

/// How long the file must be quiet before a change is applied (editors write in bursts).
pub const DEBOUNCE: Duration = Duration::from_millis(300);

/// The default config: every built-in plugin on, with its `configSchema` default.
pub fn defaults(plugins: &[Arc<PluginManifest>]) -> Config {
    let mut config = Config::default();
    offer(&mut config, plugins);
    config
}

/// Adds each built-in module `config` hasn't been offered yet, on and with its defaults, unless
/// it's already there, and records it as offered (ADR 0024). Returns whether anything changed.
pub fn offer(config: &mut Config, plugins: &[Arc<PluginManifest>]) -> bool {
    let mut changed = false;
    for plugin in plugins {
        if config.offered_modules.contains(&plugin.id) {
            continue;
        }
        if config.module(&plugin.id).is_none() {
            config.modules.push(module_for(plugin));
        }
        config.offered_modules.push(plugin.id.clone());
        changed = true;
    }
    changed
}

fn module_for(plugin: &PluginManifest) -> ModuleConfig {
    ModuleConfig {
        plugin: plugin.id.clone(),
        enabled: true,
        provider: None,
        fallback: Vec::new(),
        config: default_config(plugin),
    }
}

/// The config file and the last good config read from it.
pub struct ConfigStore {
    path: PathBuf,
    current: Mutex<Config>,
    /// Whether the file on disk last read as valid. The app only writes to a valid file: an
    /// invalid one is the user's to fix, never overwritten.
    valid_on_disk: AtomicBool,
}

impl ConfigStore {
    /// Loads `path`. A missing file is written with `defaults`; an invalid one is reported and
    /// `defaults` used until it's fixed.
    pub fn load(path: PathBuf, defaults: Config) -> Self {
        let (config, valid) = match std::fs::read_to_string(&path) {
            Ok(json) => match Config::parse(&json) {
                Ok(config) => (config, true),
                Err(err) => {
                    eprintln!("{err}; using the defaults until it's fixed");
                    (defaults, false)
                }
            },
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                let written = write_new(&path, &defaults)
                    .inspect_err(|err| eprintln!("writing a default config.json failed: {err}"))
                    .is_ok();
                (defaults, written)
            }
            Err(err) => {
                eprintln!("reading config.json failed ({err}); using the defaults");
                (defaults, false)
            }
        };
        ConfigStore {
            path,
            current: Mutex::new(config),
            valid_on_disk: AtomicBool::new(valid),
        }
    }

    /// Changes the config with `change` and saves it, for settings changed in the app (the tray
    /// today, the settings window later). Returns the new config, or `None` if nothing changed or
    /// it wasn't saved: the file is invalid (it stays the user's to fix), or the change is.
    pub fn update(&self, change: impl FnOnce(&mut Config)) -> Option<Config> {
        let mut current = self.current.lock().unwrap_or_else(|e| e.into_inner());
        // The file as it is now, not as last reloaded: the user may have just saved an edit (or
        // a mistake) the watcher hasn't picked up yet. Changes go on top of it, never over it.
        let on_disk = std::fs::read_to_string(&self.path)
            .map_err(|err| ConfigError(err.to_string()))
            .and_then(|json| Config::parse(&json));
        let mut config = match on_disk {
            Ok(config) => config,
            Err(err) => {
                self.valid_on_disk.store(false, Ordering::SeqCst);
                eprintln!("{err}; this change isn't saved until it's fixed");
                return None;
            }
        };
        self.valid_on_disk.store(true, Ordering::SeqCst);
        // If the file holds an edit the app hasn't applied yet, `current` stays behind it, so the
        // watcher's reload still sees (and applies) the whole change, this one included.
        let caught_up = config == *current;
        let unchanged = config.clone();
        change(&mut config);
        if config == unchanged {
            return None;
        }
        if let Err(err) = config.validate() {
            eprintln!("not saving an invalid change: {err}");
            return None;
        }
        if let Err(err) = write_atomic(&self.path, &config) {
            eprintln!("saving config.json failed: {err}");
            return None;
        }
        if caught_up {
            *current = config.clone();
        }
        Some(config)
    }

    /// Adds built-in modules this file hasn't been offered yet (`offer`) and saves it. Run once at
    /// startup. `None` if there was nothing new, or the file is invalid (left for the user).
    pub fn offer_new_modules(&self, plugins: &[Arc<PluginManifest>]) -> Option<Config> {
        self.update(|config| {
            offer(config, plugins);
        })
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
                self.valid_on_disk.store(false, Ordering::SeqCst);
                eprintln!("{err}; keeping the last good config");
                return None;
            }
        };
        self.valid_on_disk.store(true, Ordering::SeqCst);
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
    write_atomic(path, config)
}

/// Writes `config` next to `path` and renames it into place, so a reader (the watcher, an
/// editor) never sees half a file.
fn write_atomic(path: &Path, config: &Config) -> std::io::Result<()> {
    let json = serde_json::to_string_pretty(config).map_err(std::io::Error::other)?;
    let mut temp = path.as_os_str().to_owned();
    temp.push(".tmp");
    let written = std::fs::write(&temp, json + "\n").and_then(|()| std::fs::rename(&temp, path));
    if written.is_err() {
        // E.g. another program holds config.json open (Windows): leave nothing behind.
        let _ = std::fs::remove_file(&temp);
    }
    written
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
