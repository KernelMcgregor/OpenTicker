//! The menu-bar (macOS) / system-tray (Windows) icon and its menu (docs/spec.md, "How it runs").

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_window_state::AppHandleExt;

use crate::window::snap::{self, Preset};
use crate::{SETTINGS_WINDOW, TICKER_WINDOW};

/// Event sent to the ticker window when Pause is toggled; the payload is `true` while paused.
/// The ticker listens for it in `src/ticker/main.ts`; keep the two names in step.
pub const PAUSED_EVENT: &str = "ticker:paused";

/// What a tray menu item does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayAction {
    ToggleTicker,
    TogglePause,
    Snap(Preset),
    OpenSettings,
    Quit,
}

impl TrayAction {
    /// Every action, in menu order.
    pub const ALL: [TrayAction; 10] = [
        TrayAction::ToggleTicker,
        TrayAction::TogglePause,
        TrayAction::Snap(Preset::Top),
        TrayAction::Snap(Preset::Bottom),
        TrayAction::Snap(Preset::Left),
        TrayAction::Snap(Preset::Right),
        TrayAction::Snap(Preset::Square),
        TrayAction::Snap(Preset::FullScreen),
        TrayAction::OpenSettings,
        TrayAction::Quit,
    ];

    /// The menu item id for this action.
    pub fn id(self) -> &'static str {
        match self {
            TrayAction::ToggleTicker => "toggle-ticker",
            TrayAction::TogglePause => "toggle-pause",
            TrayAction::Snap(Preset::Top) => "snap:top",
            TrayAction::Snap(Preset::Bottom) => "snap:bottom",
            TrayAction::Snap(Preset::Left) => "snap:left",
            TrayAction::Snap(Preset::Right) => "snap:right",
            TrayAction::Snap(Preset::Square) => "snap:square",
            TrayAction::Snap(Preset::FullScreen) => "snap:full-screen",
            TrayAction::OpenSettings => "open-settings",
            TrayAction::Quit => "quit",
        }
    }

    /// The action for a menu item id, or `None` for ids this menu doesn't own.
    pub fn from_id(id: &str) -> Option<TrayAction> {
        TrayAction::ALL.into_iter().find(|action| action.id() == id)
    }
}

/// Builds the tray icon and its menu: Show / Hide ticker, Pause, Snap to ▸, Settings…, Quit.
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let toggle = MenuItem::with_id(
        app,
        TrayAction::ToggleTicker.id(),
        "Show / Hide ticker",
        true,
        None::<&str>,
    )?;
    let pause = CheckMenuItem::with_id(
        app,
        TrayAction::TogglePause.id(),
        "Pause",
        true,
        false,
        None::<&str>,
    )?;
    let snap_item = |preset: Preset, label: &str| {
        MenuItem::with_id(
            app,
            TrayAction::Snap(preset).id(),
            label,
            true,
            None::<&str>,
        )
    };
    let snap_menu = Submenu::with_items(
        app,
        "Snap to",
        true,
        &[
            &snap_item(Preset::Top, "Top edge")?,
            &snap_item(Preset::Bottom, "Bottom edge")?,
            &snap_item(Preset::Left, "Left edge")?,
            &snap_item(Preset::Right, "Right edge")?,
            &snap_item(Preset::Square, "Centered square")?,
            &snap_item(Preset::FullScreen, "Full screen")?,
        ],
    )?;
    let settings = MenuItem::with_id(
        app,
        TrayAction::OpenSettings.id(),
        "Settings…",
        true,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(
        app,
        TrayAction::Quit.id(),
        "Quit Open Ticker",
        true,
        None::<&str>,
    )?;
    let menu = Menu::with_items(
        app,
        &[
            &toggle,
            &pause,
            &snap_menu,
            &PredefinedMenuItem::separator(app)?,
            &settings,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;

    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Open Ticker")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(move |app, event| {
            if let Some(action) = TrayAction::from_id(event.id.as_ref()) {
                run(app, action, &pause);
            }
        });
    // Placeholder until the menu-bar template icon exists (#89).
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn run<R: Runtime>(app: &AppHandle<R>, action: TrayAction, pause: &CheckMenuItem<R>) {
    let result = match action {
        TrayAction::ToggleTicker => toggle_ticker(app),
        TrayAction::TogglePause => pause
            .is_checked()
            .and_then(|paused| app.emit_to(TICKER_WINDOW, PAUSED_EVENT, paused)),
        TrayAction::Snap(preset) => match app.get_webview_window(TICKER_WINDOW) {
            Some(ticker) => snap::apply(&ticker, preset).map(|()| {
                // Save right away, so a crash or a forced quit still keeps the new placement.
                if let Err(err) = app.save_window_state(crate::persisted_window_state()) {
                    eprintln!("saving window state failed: {err}");
                }
            }),
            None => Ok(()),
        },
        TrayAction::OpenSettings => open_settings(app),
        TrayAction::Quit => {
            app.exit(0);
            Ok(())
        }
    };
    if let Err(err) = result {
        eprintln!("tray action {action:?} failed: {err}");
    }
}

fn toggle_ticker<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let Some(ticker) = app.get_webview_window(TICKER_WINDOW) else {
        eprintln!("no {TICKER_WINDOW} window to show or hide");
        return Ok(());
    };
    if ticker.is_visible()? {
        ticker.hide()
    } else {
        ticker.show()
    }
}

fn open_settings<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let Some(settings) = app.get_webview_window(SETTINGS_WINDOW) else {
        eprintln!("no {SETTINGS_WINDOW} window to open");
        return Ok(());
    };
    settings.show()?;
    settings.unminimize()?;
    settings.set_focus()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_action_round_trips_through_its_menu_id() {
        for action in TrayAction::ALL {
            assert_eq!(TrayAction::from_id(action.id()), Some(action));
        }
    }

    #[test]
    fn menu_ids_are_unique() {
        let mut ids: Vec<_> = TrayAction::ALL.iter().map(|a| a.id()).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), TrayAction::ALL.len());
    }

    #[test]
    fn unknown_ids_are_ignored() {
        assert_eq!(TrayAction::from_id(""), None);
        assert_eq!(TrayAction::from_id("profile:work"), None);
    }
}
