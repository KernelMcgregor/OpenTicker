# 26. The default strip is 96 pt, for the 32-row board

Date: 2026-12-06

## Status
Accepted (the owner decided in #210)

## Context
The default board became 32 LED rows (ADR 0017), but the top / bottom strip preset was still 48 pt: 3 pt per LED for 16 rows. A fresh install starts as a top strip, so its 32 rows drew at 1.5 pt per LED, with whole LEDs but tiny dots.

A preset other than `custom` re-snaps the ticker at every launch (ADR 0012), and `config.json` stores no window size. Keeping existing top / bottom windows at 48 pt while new installs get 96 pt would have needed a new config field. The owner chose the simpler option.

## Decision
- Top and bottom strips are 96 pt high: 32 rows at 3 pt per LED. Still capped by the work area and the 3:1 strip shape.
- A fresh install's default window is that top strip. The ticker window's initial size in `tauri.conf.json` is 96 pt high too.
- Switching to the 16-row compact board when a window is dragged thin is not part of this. It belongs to phase 8's layout-by-shape step.

## Consequences
- Existing installs on the `top` or `bottom` preset grow from 48 pt to 96 pt at their next launch. `custom` windows keep their saved size.
- A top strip now covers 96 pt of the screen. Anyone who wants it thinner can drag it, and it becomes `custom`.
