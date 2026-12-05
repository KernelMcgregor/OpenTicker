# 16. The board plays channels, with a vertical side label

Date: 2026-12-05

## Status
Accepted

## Context
A single tape mixing every module (a score, then a headline, then a stock) is hard to follow: you can't tell what you're looking at until you read it. The owner wants the board organized by category, with the category always visible, and wants news readable rather than scrolled past.

## Decision
- The board plays **channels** in a user-chosen order: one module or league each (NEWS, NFL, NCAAF, NBA, NCAAB, NHL, MLB, STOCKS, CRYPTO, WEATHER, TIMES, OVERHEAD, MY BETS).
- A **side label** in the channel's color, with its name set vertically, sits at the left edge the whole time the channel plays.
- Score, market and similar channels **scroll their cards once**; then the whole board **slides up** to the next channel.
- **News plays as pages:** one story at a time, the whole headline at once in the largest type that fits, held, then faded (or dissolved, or wiped) to the next.
- Details in `docs/design.md` (Channels, News pages); reference in `docs/design-refs/board-mockup.html`.

## Consequences
- The layout engine and the playlist (Phase 7) work in channels, not one mixed tape. The spec's "mixed playlist" becomes the channel order.
- Each module declares its channel name, short name and color.
- Interruptions (a score change, a final) still take over the board for a few seconds, from any channel.
