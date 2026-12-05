# 20. Four looks; games are framed matchups; the board never runs out into black

Date: 2026-12-05

## Status
Accepted (refines ADR 0017 and ADR 0019)

## Context
Two problems showed up in the mockup. Games laid out side by side (logo, score, logo, score, next game's logo…) didn't read as pairs: you couldn't tell which teams were playing each other. And a scroll that runs until the last card leaves the screen ends on a black or nearly black board. Real tickers avoid both: sportsbook boards and out-of-town scoreboards stack the two teams of a game, ESPN's BottomLine flips full pages, and financial tickers loop without gaps.

## Decision
- **Matchups:** both teams of a game always sit inside one frame, away above home, with the status beside both. In one-line form, `logo 27 - 24 logo` inside a frame. Never logo, score, logo, score in a row without a frame.
- **Four looks** of the same channels: Cards (reference bars), Broadcast flips (ESPN BottomLine), Two-band tape (CNBC / Times Square), Sportsbook board (Vegas odds board, 64 rows). Details in `docs/design.md` (Looks).
- **No black bar:** scrolls stop with their end at the right edge and hold; pages space cards evenly; the tape loops seamlessly; channel changes overlap.
- Defaults: Cards for strips, Sportsbook board for square and full-screen windows; the user can lock any look.

## Consequences
- The layout engine (Phase 7) gains a look parameter and a page packer next to the scroll tape.
- Game cards are built as matchups in Phase 5; the side-by-side game card in the first mockup is retired.
- The 64-row board needs logos at 11×11 and the sportsbook columns; spreads and win % are shown per team.
