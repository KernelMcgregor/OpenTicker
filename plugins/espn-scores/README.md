# plugins/espn-scores

Module: scores, lines. Built in: Phase 5.

**Source:** ESPN site API: `site.api.espn.com/apis/site/v2/sports/{sport}/{league}/scoreboard` (`?dates=YYYYMMDD` for past days). Undocumented: keep all parsing in `normalize.ts`.

**Produces:** Game items with state (pre / in / post), clock, period, `situation` (down, distance, possession, red zone), baseball count and bases, and the `odds` field as the sportsbook line. Refresh 10–15 s with a live game, 2 min on game days, 30 min otherwise; at most 1 request a second to ESPN.

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/espn-scores/`.
