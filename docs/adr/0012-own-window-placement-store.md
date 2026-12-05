# 12. Window placement is saved by our own store, in desktop units

Date: 2026-12-05

## Status
Accepted. Replaces the use of `tauri-plugin-window-state` named in the build plan (Phase 1.5).

## Context
Phase 1 persisted window placement with `tauri-plugin-window-state`. On a Mac with screens of different scales (a 2x display next to a 1x one, which is common) it restored the ticker off-screen (#105):

- The plugin saves each window's position and size in physical pixels without the scale they were measured at.
- On restore it calls `set_position(PhysicalPosition)`, which tao on macOS converts with the scale of the screen the window was created on. Physical (10720, 50) saved on a 2x screen, meaning (5360, 25) in points, came back as (10720, 50) points: past every screen.
- The hidden settings window drifted the same way on every restart: its saved x and size doubled each time.

macOS lays out windows in points across all screens, so physical pixels are the wrong unit to store there. A check after the plugin's restore can't reliably recover the intended placement.

## Decision
`apps/desktop/src-tauri/src/window/placement.rs` saves each window's placement itself:

- **Units:** desktop units. That's points on macOS, and physical pixels on Windows and Linux, whose desktop coordinates are physical.
- **What:** the outer position and the inner size, which is what `set_position` / `set_size` take back.
- **File:** `placement.json` in the app data folder, written atomically.
- **When it saves:** after a tray snap, 1 s after a window's last move or resize, and on exit.
- **Restore:** while the ticker is still hidden, each window is restored and then checked against the monitors' work areas.
  - A window that hangs off its monitor is clamped into the monitor it overlaps most.
  - A ticker that overlaps no monitor snaps to the top of the primary monitor. Other windows keep their defaults.
- **Snap presets** use the same desktop-unit writer.
- **Never saved:** visibility, maximized and fullscreen.

## Consequences
- Placement survives restarts on mixed-DPI setups and monitor changes, and survives a crash or forced quit (within 1 s of the last move).
- We own about 200 lines of tested code and drop one dependency.
- Per-profile placement (spec 1.2.5) builds on this store when profiles arrive (#69).
