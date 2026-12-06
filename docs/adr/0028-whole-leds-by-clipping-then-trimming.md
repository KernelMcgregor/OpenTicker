# 28. Whole LEDs while resizing: clip in the renderer, trim the window once it settles

Date: 2026-12-06

## Status
Accepted (refines ADR 0003's "window sizes snap to whole LEDs"; #98)

## Context
ADR 0003 says window sizes snap to whole LEDs. The pitch is the window's height divided by the board's rows (ADR 0017), so the size that counts as "whole" changes as the window changes. Two ways were open:
- snapping the native size on every resize step;
- letting the renderer centre the grid and leave a margin under one LED.

Tauri exposes no live resize increments. tao sets them on macOS only when the window is built, with a fixed step that can't follow a changing pitch. On Windows it would need a `WM_SIZING` hook. Setting the size on every step during a drag fights the OS's live resize.

## Decision
- **While resizing, the renderer shows only whole LEDs.** `tapeGeometry` counts only whole columns at a whole-pixel pitch, and `TapeView` clips the tape to them, centred on whole device pixels. What's left over is margin: under one LED across, under a pixel per row down.
- **Once a hand resize settles** (the same 1 s debounce that saves the placement), a `custom` ticker's window trims itself to whole LEDs at its pitch, keeping its top-left corner. It never trims below the window's minimum size; it grows to the next whole LED instead.
- **Snap presets are not trimmed.** They fill their work area (spec 1.2.2), and the renderer's margin centres the grid inside them.
- No native resize increments.

## Consequences
- No size shows a partial LED, at any resize speed, on both platforms, without platform hooks.
- A preset window can have a margin under one LED. A `custom` window has none once it settles.
- A pause of over a second mid-drag trims the window while the button is still held. The renderer already shows whole LEDs then, so it's cosmetic.
