# 34. Scores slow to 30 min once every game today is final

Date: 2026-12-07

## Status
Accepted (#249; owner decision 2026-12-06). Changes the scores rows of the refresh policy in `docs/data-sources.md`.

## Context
The refresh policy polled scoreboards every 2 min on a "game day, nothing live", and #46 counted any game starting today, finals included. So a day whose games were all final kept polling every 2 min until local midnight: after an MLB day slate ends at 5 pm, about 7 hours × 30 requests for each league, for finals that rarely change. "Respect every source" (CLAUDE.md) asks for no more requests than the data needs.

## Decision
- A day counts as a game day only while a game today is still **to start** (`pre`). A live game (`in`) keeps the 15 s pace as before.
- Once every game today is final (none `pre` or `in`), the scores pace is the no-games pace: **30 min**, still cut short to wake 10 min before the next game's start.
- Late corrections to a final are left to #248's one fetch of yesterday's finals each morning.
- Decided in `plugins/espn-scores/src/refresh.ts` (`nextRefreshMs`); games not played as scheduled still count for nothing (ADR 0030).

## Consequences
- About 15× fewer scoreboard requests per league on the evening after a day slate.
- A stat correction or a changed final on the same evening shows up to 30 min late (or the next morning, with #248). Live and upcoming games are unaffected.
