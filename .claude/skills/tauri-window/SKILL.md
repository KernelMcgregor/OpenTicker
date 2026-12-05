---
name: tauri-window
description: Use for native window and app behaviour in apps/desktop/src-tauri: transparency, frameless, always-on-top, resize and snap presets, all Spaces, click-through, tray / menu-bar, global hotkey, launch at login, Dock icon.
---

# Change native window behaviour

Track the work on its GitHub issue with the `work-an-issue` skill.

1. Read the Tauri v2 docs for the exact API you'll use (window, tray, plugins); don't rely on Tauri v1 examples. Pin versions in `Cargo.toml` and `package.json`.
2. Plan both platforms: what happens on macOS (WKWebView, Spaces, menu bar, `macOSPrivateApi`) and on Windows (WebView2, taskbar, tray, virtual desktops). Put platform code behind `#[cfg(target_os = ...)]`.
3. Test a release build, not only `tauri dev`: `pnpm tauri build --bundles app` and run the `.app`. Transparency bugs have shown up only in bundled Mac builds.
4. Window geometry comes from the monitor's work area (not the full screen), and is saved by `src-tauri/src/window/placement.rs` in desktop units (points on macOS; ADR 0012). Check with two monitors if you can, and say if you couldn't.
5. Nothing native may block the UI thread for more than a frame; long work goes on a background task.
6. The app stays an accessory: no Dock icon, no app-switcher entry, quit only from the tray menu.

Checklist:
- [ ] Behaviour described for macOS and Windows in the PR; say which you tested by hand.
- [ ] Release build checked on Mac.
- [ ] Screenshots or a short screen recording attached.
