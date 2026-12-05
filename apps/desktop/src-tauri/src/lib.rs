pub mod tray;
pub mod window;

/// Label of the ticker window, as declared in `tauri.conf.json`.
pub const TICKER_WINDOW: &str = "ticker";
/// Label of the settings window, as declared in `tauri.conf.json`.
pub const SETTINGS_WINDOW: &str = "settings";

/// What survives a restart: where each window is and how big it is, never whether it's shown, so a
/// ticker hidden at quit still opens visible.
pub fn persisted_window_state() -> tauri_plugin_window_state::StateFlags {
    use tauri_plugin_window_state::StateFlags;
    StateFlags::SIZE | StateFlags::POSITION
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(persisted_window_state())
                .build(),
        )
        .setup(|app| {
            // Live in the menu bar only: no Dock icon, no app-switcher entry (spec, "How it runs").
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            tray::build(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing a window (Alt+F4, the red button) only hides it, so the tray can show it
            // again; quitting is in the tray.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && [TICKER_WINDOW, SETTINGS_WINDOW].contains(&window.label())
            {
                api.prevent_close();
                if let Err(err) = window.hide() {
                    eprintln!("hiding {} failed: {err}", window.label());
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Open Ticker");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restarts_keep_placement_but_not_visibility() {
        use tauri_plugin_window_state::StateFlags;
        let flags = persisted_window_state();
        assert!(flags.contains(StateFlags::SIZE | StateFlags::POSITION));
        assert!(!flags.contains(StateFlags::VISIBLE));
        assert!(!flags.contains(StateFlags::MAXIMIZED));
        assert!(!flags.contains(StateFlags::FULLSCREEN));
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
        ] {
            assert_eq!(ticker[key], want, "ticker window `{key}`");
        }
        // Smallest size the spec allows (docs/spec.md, section 1.1.1).
        assert_eq!(ticker["minWidth"], 120);
        assert_eq!(ticker["minHeight"], 24);
    }
}
