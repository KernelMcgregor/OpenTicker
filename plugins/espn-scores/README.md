# plugins/espn-scores

Module: scores, lines (default). Built in: Phase 6.

**Source:** ESPN site API: `site.api.espn.com/apis/site/v2/sports/{sport}/{league}/scoreboard` (`?dates=yyyymmdd` for one day). Undocumented and unsupported, so `src/espn.ts` only builds URLs and returns raw JSON (one function per endpoint), and every field is read in `src/normalize.ts`, which turns anything missing or odd into a dropped field or a skipped game, never a throw. Free, no key.

**Config:** `leagues: [{ sport, id }]`, with `sport` one of football, basketball, hockey, baseball, soccer and `id` ESPN's league id (`nfl`, `college-football`, `nba`, `mens-college-basketball`, `nhl`, `mlb`, `usa.1`, `eng.1`…; at most 10, so a refresh fits the core's 30 s fetch timeout at 1 request a second). Default: NFL, NCAAF, NBA, NCAAB, NHL, MLB. `myTeams` (optional): followed teams' abbreviations as ESPN writes them, any case, at most 50. A bare entry (`"mia"`) is matched in every league (the Dolphins, Heat, Marlins and Miami (FL) at once); one scoped to a league id from `leagues` (`"nfl:mia"`) only in that league (#265). The days shown (`window`) are #264.

**Channels:** one per league (ADR 0032): `plugin.json` labels each league's `group` (NFL red, NCAAF / `CFB` yellow, NBA orange, NCAAB / `CBB` blue, NHL silver, MLB, MLS, EPL, WNBA, NCAAW), and the items come league by league in config order. In each league (`src/order.ts`): games with a followed team first, then live games, then the rest by start time, ESPN's order breaking ties; a postponed game is never live. A league with no games sends no items, so its channel is skipped.

**Produces:** one `game` item per event, id `espn:{league}:{eventId}`, `group` and `league` the board's label (`NCAAB`, not ESPN's `NCAAM`), `url` the event's page on `www.espn.com`.

- Teams: abbreviation, short name, score (none before the game), logo, `color` and `alternateColor` as `#rrggbb`, overall record, poll rank (1–25; ESPN's 99 is unranked).
- State `pre` / `in` / `post`; start time as ISO 8601; `overtime` when `status.period` passed regulation (4 quarters, 2 halves in NCAAB, 3 periods, 9 innings, 2 halves); `finalNote` from a final's `Final/SO`, `Final/10` (`status.type.shortDetail`, up to 4 letters or digits).
- Live, by sport, in `live()` (from `status` and `competitions[0].situation`):
  - Football, basketball, hockey: period and clock (`Q3 4:12`, `H2`, `P1`, `OT`, `END Q1`, `HALF`).
  - Football also: `detail` the down and distance (`2nd & 10`), `subDetail` the ball's spot (`at DET 48`), `possession` (the side whose team id is `situation.possession`) and `redZone`. A timeout sends `down: -1` and no text, so only the ball and the red zone stay; at halftime the situation is dropped.
  - Baseball: `period` the inning and half from `Top 5th`, `Bot 10th`, `Mid 6th`, `End 6th` (`TOP 5`); while a half is played, `detail` the count (`2-1 count`), `outs` and `bases`, with no `subDetail` (the card draws the outs as lights). Between halves the count and outs are left out (they're the last batter's). No live MLB board is recorded yet, so the tests edit a real final into an inning in progress.
  - Soccer: `clock` the minute (`66'`), `HALF` at halftime.
  - The scoreboard has no basketball bonus or hockey power play, so neither is filled; those, football timeouts and soccer red cards are #259.
- `line`: ESPN's one book, with the spread as `<favorite> -x` (`DEN -16.5`), or `EVEN` for a pick'em, from `pointSpread`, the total and the book's name. ESPN's `details` text is not used: for hockey and soccer it's the moneyline. Bet links are never read (ADR 0007).
- Postponed, canceled, suspended, forfeited and abandoned games keep ESPN's state and get a `statusLabel` (`PPD`, `CANC`, `SUSP`, `FFT`, `ABD`), with no scores, period, clock, overtime or final note (ADR 0030).
- `broadcast`: one TV network from `competitions[0].broadcasts[].names`, a national one first, the first name of at most 12 characters (a longer one is skipped, not cut).

**Refresh:** adaptive (`docs/data-sources.md`, Refresh policy), decided in `src/refresh.ts` from the games just read and returned as `nextRefreshMs`: **15 s** while any game is live, from 10 min before a start, and through a start delayed by up to an hour; **2 min** if a game still to start (`pre`) starts today (the system's local day), and **30 min** otherwise, including a day whose games are all final (ADR 0034), either one cut short to end when the next game's 10-minute window opens. While a league is failing the wait is 2 min at most, since it may have live games of its own. Every game on a configured league's board counts, followed team or not (ADR 0032): they're all on screen; a game with a `statusLabel` counts for nothing (ADR 0030). The morning fetch of yesterday's finals is #248. The core never goes under `minRefreshMs` (10 s), scales the wait by the refresh speed setting, backs off on 429 / 5xx, and keeps ESPN to 1 request a second (one scoreboard request per league, so up to 10 s a refresh). One league failing (a 5xx, a bad body) is skipped with a warning, since that can be one endpoint; a 429 on any league, or every league failing, fails the refresh, so the core backs off and keeps the last games.

**Hosts:** `site.api.espn.com` (scores) and `a.espncdn.com` (team logos, fetched by the core).

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, pass on a sportsbook link, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/espn-scores/`.
