//! The global hotkey that shows or hides the ticker from any app (docs/spec.md, section 8.2).

use tauri::{AppHandle, Runtime};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

/// Shows or hides the ticker: ⌘⌥⇧T on macOS, Ctrl+Alt+Shift+T elsewhere. Chosen to avoid common
/// shortcuts (⌘⇧T reopens a browser tab, ⌘⌥T is Finder's toolbar, Ctrl+Alt+T opens a terminal on
/// Ubuntu). Making it configurable needs config and settings (#113).
pub const TOGGLE_TICKER: &str = "CommandOrControl+Alt+Shift+T";

/// Registers the hotkey. If another app already owns it, the ticker still works from the tray, so
/// a failure is logged rather than stopping the app.
pub fn register<R: Runtime>(app: &AppHandle<R>) {
    let result = app
        .global_shortcut()
        .on_shortcut(TOGGLE_TICKER, |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed
                && let Err(err) = crate::tray::toggle_ticker(app)
            {
                eprintln!("hotkey toggle failed: {err}");
            }
        });
    if let Err(err) = result {
        eprintln!("couldn't register the {TOGGLE_TICKER} hotkey: {err}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_plugin_global_shortcut::Shortcut;

    #[test]
    fn the_default_hotkey_parses() {
        assert!(TOGGLE_TICKER.parse::<Shortcut>().is_ok());
    }
}
