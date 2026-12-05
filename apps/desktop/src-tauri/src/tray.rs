//! The menu-bar (macOS) / system-tray (Windows) icon and its menu (docs/spec.md, "How it runs").

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, Runtime};

use tauri_plugin_autostart::ManagerExt;

use crate::hotkey;
use crate::model::config::WindowConfig;
use crate::window::placement::Store;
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
    ToggleOnTop,
    ToggleAllSpaces,
    ToggleClickThrough,
    ToggleLaunchAtLogin,
    OpenSettings,
    Quit,
}

impl TrayAction {
    /// Every action, in menu order.
    pub const ALL: [TrayAction; 14] = [
        TrayAction::ToggleTicker,
        TrayAction::TogglePause,
        TrayAction::Snap(Preset::Top),
        TrayAction::Snap(Preset::Bottom),
        TrayAction::Snap(Preset::Left),
        TrayAction::Snap(Preset::Right),
        TrayAction::Snap(Preset::Square),
        TrayAction::Snap(Preset::FullScreen),
        TrayAction::ToggleOnTop,
        TrayAction::ToggleAllSpaces,
        TrayAction::ToggleClickThrough,
        TrayAction::ToggleLaunchAtLogin,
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
            TrayAction::ToggleOnTop => "toggle-on-top",
            TrayAction::ToggleAllSpaces => "toggle-all-spaces",
            TrayAction::ToggleClickThrough => "toggle-click-through",
            TrayAction::ToggleLaunchAtLogin => "toggle-launch-at-login",
            TrayAction::OpenSettings => "open-settings",
            TrayAction::Quit => "quit",
        }
    }

    /// The action for a menu item id, or `None` for ids this menu doesn't own.
    pub fn from_id(id: &str) -> Option<TrayAction> {
        TrayAction::ALL.into_iter().find(|action| action.id() == id)
    }
}

/// The menu's check items. Each checkmark shows its setting; the window toggles are saved in
/// config.json and follow it (`sync_window`).
pub(crate) struct Checks<R: Runtime> {
    pause: CheckMenuItem<R>,
    on_top: CheckMenuItem<R>,
    /// `None` on Windows, where tao can't put a window on every virtual desktop.
    all_spaces: Option<CheckMenuItem<R>>,
    click_through: CheckMenuItem<R>,
    launch_at_login: CheckMenuItem<R>,
}

/// Builds the tray icon and its menu: Show / Hide ticker, Pause, Snap to ▸, the window toggles,
/// Settings…, Quit.
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let check = |action: TrayAction, label: &str, checked: bool| {
        CheckMenuItem::with_id(app, action.id(), label, true, checked, None::<&str>)
    };
    let toggle = MenuItem::with_id(
        app,
        TrayAction::ToggleTicker.id(),
        "Show / Hide ticker",
        true,
        Some(hotkey::TOGGLE_TICKER),
    )?;
    // Initial checkmarks match the ticker window in tauri.conf.json, until config.json loads.
    let checks = std::sync::Arc::new(Checks {
        pause: check(TrayAction::TogglePause, "Pause", false)?,
        on_top: check(TrayAction::ToggleOnTop, "Always on top", true)?,
        all_spaces: if cfg!(target_os = "windows") {
            None
        } else {
            Some(check(
                TrayAction::ToggleAllSpaces,
                "Show on all Spaces",
                true,
            )?)
        },
        click_through: check(TrayAction::ToggleClickThrough, "Click-through", false)?,
        // Seeded from the OS, which is where this setting really lives.
        launch_at_login: check(
            TrayAction::ToggleLaunchAtLogin,
            "Launch at login",
            app.autolaunch().is_enabled().unwrap_or(false),
        )?,
    });
    app.manage(std::sync::Arc::clone(&checks));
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
    let separator = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(
        app,
        &[
            &toggle,
            &checks.pause,
            &separator()?,
            &snap_menu,
            &checks.on_top,
        ],
    )?;
    if let Some(all_spaces) = &checks.all_spaces {
        menu.append(all_spaces)?;
    }
    menu.append_items(&[
        &checks.click_through,
        &separator()?,
        &checks.launch_at_login,
        &separator()?,
        &settings,
        &separator()?,
        &quit,
    ])?;

    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Open Ticker")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(move |app, event| {
            if let Some(action) = TrayAction::from_id(event.id.as_ref()) {
                run(app, action, &checks);
            }
        });
    // Placeholder until the menu-bar template icon exists (#89).
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn run<R: Runtime>(app: &AppHandle<R>, action: TrayAction, checks: &Checks<R>) {
    let ticker = || app.get_webview_window(TICKER_WINDOW);
    let result = match action {
        TrayAction::ToggleTicker => toggle_ticker(app),
        TrayAction::TogglePause => checks.pause.is_checked().and_then(|paused| {
            // Kept in Rust too, so a reloaded ticker page asks and matches the checkmark.
            app.state::<crate::PauseState>().set(paused);
            app.emit_to(TICKER_WINDOW, PAUSED_EVENT, paused)
        }),
        TrayAction::ToggleOnTop => match ticker() {
            Some(t) => apply_check(&checks.on_top, |on| {
                t.set_always_on_top(on)?;
                save_window(app, |w| w.always_on_top = on);
                Ok(())
            }),
            None => Ok(()),
        },
        TrayAction::ToggleAllSpaces => match (ticker(), &checks.all_spaces) {
            (Some(t), Some(item)) => apply_check(item, |on| {
                t.set_visible_on_all_workspaces(on)?;
                save_window(app, |w| w.all_spaces = on);
                Ok(())
            }),
            _ => Ok(()),
        },
        TrayAction::ToggleLaunchAtLogin => apply_check(&checks.launch_at_login, |on| {
            let autolaunch = app.autolaunch();
            let result = if on {
                autolaunch.enable()
            } else {
                autolaunch.disable()
            };
            result.map_err(|err| tauri::Error::Anyhow(err.into()))
        }),
        // A click-through ticker can't be clicked, so this menu item is the way back.
        TrayAction::ToggleClickThrough => match ticker() {
            Some(t) => apply_check(&checks.click_through, |on| {
                t.set_ignore_cursor_events(on)?;
                save_window(app, |w| w.click_through = on);
                Ok(())
            }),
            None => Ok(()),
        },
        TrayAction::Snap(preset) => match ticker() {
            Some(ticker) => snap::apply(&ticker, preset).and_then(|()| {
                // Save right away, so a crash or a forced quit still keeps the new placement.
                app.state::<Store>().save(app, &[TICKER_WINDOW]);
                save_window(app, |w| w.preset = preset.to_config());
                // Snapping from the tray shows a hidden ticker.
                ticker.show()?;
                crate::ticker_visibility_changed(app, false);
                Ok(())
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

/// Saves a window setting changed from the tray in config.json, if it has loaded.
fn save_window<R: Runtime>(app: &AppHandle<R>, change: impl FnOnce(&mut WindowConfig)) {
    if let Some(store) = app.try_state::<std::sync::Arc<crate::config::ConfigStore>>() {
        store.update(|config| change(&mut config.window));
    }
}

/// Applies config.json's window toggles to the ticker and the tray's checkmarks: at startup and
/// whenever the file changes.
pub(crate) fn sync_window<R: Runtime>(app: &AppHandle<R>, window: &WindowConfig) {
    let Some(ticker) = app.get_webview_window(TICKER_WINDOW) else {
        return;
    };
    let mut results = vec![
        ticker.set_always_on_top(window.always_on_top),
        ticker.set_ignore_cursor_events(window.click_through),
    ];
    if !cfg!(target_os = "windows") {
        results.push(ticker.set_visible_on_all_workspaces(window.all_spaces));
    }
    // The window gets its settings even if the tray isn't there; the checkmarks follow it.
    if let Some(checks) = app.try_state::<std::sync::Arc<Checks<R>>>() {
        results.push(checks.on_top.set_checked(window.always_on_top));
        results.push(checks.click_through.set_checked(window.click_through));
        if let Some(all_spaces) = &checks.all_spaces {
            results.push(all_spaces.set_checked(window.all_spaces));
        }
    }
    for err in results.into_iter().filter_map(Result::err) {
        eprintln!("applying window settings failed: {err}");
    }
}

/// Applies a check item's new state with `set`; if that fails, puts the checkmark back so the
/// menu never shows a setting the window doesn't have.
fn apply_check<R: Runtime>(
    item: &CheckMenuItem<R>,
    set: impl FnOnce(bool) -> tauri::Result<()>,
) -> tauri::Result<()> {
    let on = item.is_checked()?;
    set(on).inspect_err(|_| {
        if let Err(err) = item.set_checked(!on) {
            eprintln!("restoring checkmark failed: {err}");
        }
    })
}

pub(crate) fn toggle_ticker<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let Some(ticker) = app.get_webview_window(TICKER_WINDOW) else {
        eprintln!("no {TICKER_WINDOW} window to show or hide");
        return Ok(());
    };
    let hidden = ticker.is_visible()?;
    if hidden {
        ticker.hide()?;
    } else {
        ticker.show()?;
    }
    crate::ticker_visibility_changed(app, hidden);
    Ok(())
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
