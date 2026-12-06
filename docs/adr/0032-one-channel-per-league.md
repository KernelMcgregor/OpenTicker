# 32. One channel per league: a plugin labels its groups

Date: 2026-12-06

## Status
Accepted (#236; extends ADR 0029, which left "one channel per league" as a later change to `channel`)

## Context
ADR 0019 makes each league its own channel (NFL, NCAAF, NBA…), but ADR 0029 made one plugin one channel, and every league comes from one plugin (`espn-scores`). The renderer must never know a source (ADR 0004), so the split can't be a table of leagues in the ticker. Game items already carry their league as `group`.

## Decision
- **`plugin.json`'s `channel` gets an optional `groups` list:** `[{ "group": "NCAAF", "label": "NCAAF", "short": "CFB", "color": "#FFD600" }]`, at most 32, each group once, its label checked like the channel's own. A plugin with `groups` (even an empty list) plays **one channel per distinct item `group`**: a group it doesn't list shows its own name, cut to fit, in the channel's color, and items without a group play under the channel's own label. The field is optional and breaks nothing, so the plugin API version stays at 1 (ADR 0010).
- **The core passes the groups on** in each `config:channels` channel; the ticker splits the source's items by `group`. The order is the order the plugin returns its items in, so a plugin sends each group's items together, in the order the user chose: ESPN reads its leagues in `config.json` order.
- **A group with no items has no channel**, so a league with no games is skipped without a rule of its own.
- **The order inside a channel is the plugin's.** ESPN puts games with a followed team (`myTeams` in its config, team abbreviations) first, then live games, then the rest by start time.
- Each group's items stay the same array until the source's next update, so its layout is reused like any channel's.

## Consequences
- A third-party plugin can split its own items into channels the same way (an `odds` plugin by league, a `stocks` plugin into STOCKS and CRYPTO) with no renderer change.
- Leagues play in config order inside the scores module's place in the module order; they can't be interleaved with other modules' channels (NFL, then STOCKS, then NBA). Nobody has asked for that; it would need the channel order to name groups.
- A followed game counts the same as any other for the refresh pace: every game on a configured league's board is on screen, so all of them refresh at the live pace while any is live.
