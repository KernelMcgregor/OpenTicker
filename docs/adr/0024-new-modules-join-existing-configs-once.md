# 24. New built-in modules join an existing config.json once

Date: 2026-12-06

## Status
Accepted (adds to ADR 0015; the owner chose option (b) in #195)

## Context
A missing `config.json` is written with every built-in module on (ADR 0015). But the app also writes the file itself (window toggles, presets), so almost every install has one, and a module the file doesn't list never runs. When the headlines plugin shipped, every install from before it would have kept showing clocks only; sports, stocks and crypto would have hit the same wall. Adding every missing built-in on each load would bring back a module the user deleted.

## Decision
- `config.json` gains `offeredModules`: the built-in modules the app has already added to it.
- At startup, each built-in module not in `offeredModules` is added to `modules` (on, with its `configSchema` default) unless it's already there, and recorded in `offeredModules`; the file is saved through the same path as other app changes (never over an invalid file).
- A module the user deletes afterwards stays deleted. To turn one off and keep its settings, set `"enabled": false`.
- A new default file lists every built-in module as offered.

## Consequences
- Updates show new modules without editing the file.
- A file without `offeredModules` (every file written before this) gets each missing built-in once, then the list. A module someone deleted before this version comes back once, for the same reason.
- Offering runs at startup only. If `config.json` is invalid then, it's skipped; after the fix, new modules appear at the next launch.
- Removing `offeredModules` by hand re-offers the missing modules, which is a way to get defaults back.
