# plugins/espn-scores

Module: scores, lines (default). Built in: Phase 6.

**Source:** ESPN site API: `site.api.espn.com/apis/site/v2/sports/{sport}/{league}/scoreboard` (`?dates=yyyymmdd` for one day). Undocumented and unsupported, so `src/espn.ts` only builds URLs and returns raw JSON (one function per endpoint), and every field is read in `src/normalize.ts`, which turns anything missing or odd into a dropped field or a skipped game, never a throw. Free, no key.

**Config:** `leagues: [{ sport, id }]`, with `sport` one of football, basketball, hockey, baseball, soccer and `id` ESPN's league id (`nfl`, `college-football`, `nba`, `mens-college-basketball`, `nhl`, `mlb`, `usa.1`, `eng.1`…; at most 10, so a refresh fits the core's 30 s fetch timeout at 1 request a second). Default: NFL, NCAAF, NBA, NCAAB, NHL, MLB. Followed teams and the days shown come with #236.

**Produces:** one `game` item per event, id `espn:{league}:{eventId}`, `group` and `league` the board's label (`NCAAB`, not ESPN's `NCAAM`), `url` the event's page on `www.espn.com`.

- Teams: abbreviation, short name, score (none before the game), logo, `color` and `alternateColor` as `#rrggbb`, overall record, poll rank (1–25; ESPN's 99 is unranked).
- State `pre` / `in` / `post`; start time as ISO 8601; `overtime` when `status.period` passed regulation (4 quarters, 2 halves in NCAAB, 3 periods, 9 innings, 2 halves); `finalNote` from a final's `Final/SO`, `Final/10` (`status.type.shortDetail`, up to 4 letters or digits).
- Live: period and clock for football, basketball and hockey (`Q3 4:12`, `H2`, `P1`, `OT`, `HALF`). Down and distance, baseball inning, count and runners, and the soccer minute are #43, in `live()`.
- `line`: ESPN's one book, with the spread as `<favorite> -x` (`DEN -16.5`), or `EVEN` for a pick'em, from `pointSpread`, the total and the book's name. ESPN's `details` text is not used: for hockey and soccer it's the moneyline. Bet links are never read (ADR 0007).
- Postponed, canceled, suspended, forfeited and abandoned games keep ESPN's state and get a `statusLabel` (`PPD`, `CANC`, `SUSP`, `FFT`, `ABD`), with no scores, period, clock, overtime or final note (ADR 0030).
- `broadcast`: one TV network from `competitions[0].broadcasts[].names`, a national one first, the first name of at most 12 characters (a longer one is skipped, not cut).

**Refresh:** every 2 min, never under 10 s (`docs/data-sources.md`); one scoreboard request per league, kept to 1 a second by the core. Faster while a followed game is live, slower with no games: #46. One league failing (a 5xx, a bad body) is skipped with a warning, since that can be one endpoint; a 429 on any league, or every league failing, fails the refresh, so the core backs off and keeps the last games.

**Hosts:** `site.api.espn.com` (scores) and `a.espncdn.com` (team logos, fetched by the core).

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, pass on a sportsbook link, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/espn-scores/`.
