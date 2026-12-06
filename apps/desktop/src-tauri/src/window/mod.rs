//! The ticker window: placement across restarts and snap presets (tauri-window skill).

pub mod placement;
pub mod snap;

use tauri::{AppHandle, Manager, Runtime};

use crate::TICKER_WINDOW;
use crate::config::ConfigStore;
use crate::model::config;

/// Applies config.json's `window.preset` to the ticker: snaps it, or leaves it where it is for
/// `custom`. A preset wins over the restored geometry.
pub fn apply_preset<R: Runtime>(app: &AppHandle<R>, preset: config::Preset) {
    let (Some(snap), Some(ticker)) = (
        snap::Preset::from_config(preset),
        app.get_webview_window(TICKER_WINDOW),
    ) else {
        return;
    };
    if let Err(err) = snap::apply(&ticker, snap) {
        eprintln!("applying window.preset failed: {err}");
    }
}

/// The ticker settled after moving or resizing. If it's no longer where its preset puts it, the
/// user dragged it: the preset becomes `custom` (spec 1.2.2). A snap's own moves still match, so
/// they never count.
pub fn note_moved<R: Runtime>(app: &AppHandle<R>) {
    let Some(store) = app.try_state::<std::sync::Arc<ConfigStore>>() else {
        return;
    };
    let preset = store.current().window.preset;
    let Some(snap) = snap::Preset::from_config(preset) else {
        return; // Already custom.
    };
    let Some(ticker) = app.get_webview_window(TICKER_WINDOW) else {
        return;
    };
    let at = match snap::is_at(&ticker, snap) {
        Ok(at) => at,
        Err(err) => {
            eprintln!("checking the ticker's preset failed: {err}");
            return;
        }
    };
    let settled = preset_after_settle(preset, at);
    if settled != preset {
        store.update(|c| c.window.preset = settled);
    }
}

/// The ticker settled after a move or resize: if it's `custom`, trims it to whole LEDs at its
/// current pitch (spec 1.1.3), keeping its top-left corner. While a drag is still going the
/// renderer shows only whole LEDs instead; presets fill their work area and aren't trimmed.
pub fn snap_to_leds<R: Runtime>(app: &AppHandle<R>) {
    let Some(store) = app.try_state::<std::sync::Arc<ConfigStore>>() else {
        return;
    };
    let current = store.current();
    if current.window.preset != config::Preset::Custom {
        return;
    }
    let Some(ticker) = app.get_webview_window(TICKER_WINDOW) else {
        return;
    };
    if let Err(err) = trim_to_leds(&ticker, current.display.led_rows) {
        eprintln!("snapping the ticker to whole LEDs failed: {err}");
    }
}

fn trim_to_leds<R: Runtime>(ticker: &tauri::WebviewWindow<R>, rows: u32) -> tauri::Result<()> {
    let size = ticker.inner_size()?;
    let scale = ticker.scale_factor()?;
    let min = |pt: f64| (pt * scale).ceil() as u32;
    let (width, height) = snap::whole_leds(
        size.width,
        size.height,
        rows,
        min(snap::MIN_WIDTH),
        min(snap::MIN_HEIGHT),
    );
    if (width, height) == (size.width, size.height) {
        return Ok(());
    }
    // Through `placement`, in desktop units: it puts the top-left corner back, which a plain
    // resize on macOS would move (it keeps the bottom-left).
    let per_unit = if placement::IN_POINTS { scale } else { 1.0 };
    let p = placement::read(ticker)?;
    placement::write(
        ticker,
        placement::Placement {
            width: f64::from(width) / per_unit,
            height: f64::from(height) / per_unit,
            ..p
        },
    )
}

/// The preset once the ticker has settled: unchanged while it's still where the preset puts it
/// (or the preset is already `custom`), `custom` once it isn't. A monitor or DPI change can also
/// move it off; that should re-snap instead (#170).
pub fn preset_after_settle(preset: config::Preset, at_preset: bool) -> config::Preset {
    if at_preset {
        preset
    } else {
        config::Preset::Custom
    }
}

/// The preset in `config.json` at `path`, read before the ticker is first shown so it never
/// appears somewhere else and jumps. The defaults' if the file is missing or invalid, as the
/// core will then run with the defaults too.
pub fn preset_on_disk(path: &std::path::Path) -> config::Preset {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|json| config::Config::parse(&json).ok())
        .map(|c| c.window.preset)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_drag_off_the_preset_records_custom() {
        assert_eq!(
            preset_after_settle(config::Preset::Top, true),
            config::Preset::Top
        );
        assert_eq!(
            preset_after_settle(config::Preset::Top, false),
            config::Preset::Custom
        );
        assert_eq!(
            preset_after_settle(config::Preset::Custom, false),
            config::Preset::Custom
        );
    }

    #[test]
    fn the_preset_on_disk_falls_back_to_the_default() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        assert_eq!(preset_on_disk(&path), config::Preset::Top, "missing");
        std::fs::write(&path, r#"{ "window": { "preset": "bottom" } }"#).unwrap();
        assert_eq!(preset_on_disk(&path), config::Preset::Bottom);
        std::fs::write(&path, r#"{ "window": { "preset": "middle" } }"#).unwrap();
        assert_eq!(preset_on_disk(&path), config::Preset::Top, "invalid");
    }
}
