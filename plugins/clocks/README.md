# plugins/clocks

Module: clocks. Built in: Phase 4.

**Source:** Local time zones via `Intl.DateTimeFormat`. No network.

**Produces:** Each `{label, tz, hour12?}` zone becomes a `clock` item. Settings: `hour12` (24-hour by default; a zone can override it) and `seconds` (off by default). The renderer formats and ticks the time itself, every minute, or every second while a clock shows seconds; the plugin only re-emits the configured zones, hourly (`refreshMs`). Default zones: NYC, LONDON, TOKYO.

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/clocks/`.
