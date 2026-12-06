# 29. Channel labels come from plugin.json; channels play on the 16- and 32-row boards

Date: 2026-12-06

## Status
Accepted (implements ADR 0019's "each module declares its channel name, short name and color"; #63)

## Context
ADR 0019 says each module declares its channel's name, short name and color, and that the board plays the modules in a user-chosen order. The renderer must never know a source (ADR 0004), so the label can't be a table in the ticker keyed by plugin id. The ticker also didn't know the module order: it only received items, source by source, in the order they arrived.

The cards (#58) exist for the 32- and 16-row boards only. The 64-row board is the Sportsbook look, and the 8-row board has no cards; both come later (build plan, phase 8).

## Decision
- **`plugin.json` gets an optional `channel`:** `{ "label": "TIMES", "short": "TIME", "color": "#BE96FF" }`. The label is 1 to 8 capitals, digits or spaces (what fits down the 32-row board in 4×6), the short name 1 to 4 (for 16 rows), and the color is `#rrggbb`. A plugin without one shows its module's name in white. The field is optional and the change doesn't break anything, so the plugin API version stays at 1 (ADR 0010).
- **The core sends the channels** (`config:channels` event, `channels` command): the enabled modules in `config.json`'s order, each with its label. It sends them again when modules are turned on or off or reordered. The ticker pairs each channel with its source's items. The color is lifted to LED-safe on the way in.
- **The 16- and 32-row boards play channels; the 8- and 64-row boards keep the plain strip** until their looks are built.
- Items of a kind with no card yet (game, quote, weather, text) are left out of channels. A channel with nothing to draw is skipped.

## Consequences
- A third-party plugin labels its own channel, and the renderer still knows only labels, colors and items.
- The core labels the built-in plugins' channels; third-party plugins (phase 11) join the same list when they're loaded.
- A channel that's the only one with something to show slides up into itself, as the mockup does, so the board keeps its rhythm.
- One plugin is one channel. One channel per league (phase 6) will split a source's items by `group` and needs a label and color per group: a later change to this field.
- Until the game and quote cards land (#45, #52), those items show only on the 8- and 64-row strips.
