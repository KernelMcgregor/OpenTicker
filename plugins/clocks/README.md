# plugins/clocks

Module: clocks. Built in: Phase 4.

**Source:** Local time zones via `Intl.DateTimeFormat`. No network.

**Produces:** Each `{label, tz}` entry becomes a `clock` item. The renderer ticks the time every second; the plugin only re-emits the configured zones, hourly (`refreshMs`).

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/clocks/`.
