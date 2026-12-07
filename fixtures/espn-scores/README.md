# fixtures/espn-scores

Saved real responses for `plugins/espn-scores`, one file per case, named `<case>-<yyyy-mm-dd>.<ext>`. Record with `pnpm fixtures:record espn-scores`; never edit a response by hand except to remove personal data. Keep old shapes when a source changes (`fix-source-adapter` skill).

Every file is one ESPN scoreboard (`site.api.espn.com/apis/site/v2/sports/{sport}/{league}/scoreboard`). A `-scoreboard` case is the default (today's) board; a `-yyyymmdd` case is one day (`?dates=yyyymmdd`).

A `-scoreboard` case holds whatever is on when it's run. Re-running `cases.json` on another day records different games under the same names.

A `-scoreboard-live` case is the same board, recorded while a game is in progress. Only record it then, from a temporary `cases.json` holding just that case, so the day's other files aren't overwritten.

**States** counts each file's events by `status.type.state` (`pre`, `in`, `post`). Ranked means a `curatedRank` of 25 or better.

| File | League | States | Worth testing | Status | Recorded |
| --- | --- | --- | --- | --- | --- |
| `nfl-scoreboard-2026-12-06.json` | NFL | in 7, pre 6, post 1 | Week 13, early games live: a `situation` (down, distance, possession) on all 7, one in a timeout with `down: -1` and no down-distance text; odds on the pre games | 200 | 2026-12-06 |
| `nfl-20261129-2026-12-06.json` | NFL | post 10 | One `Final/OT` | 200 | 2026-12-06 |
| `ncaaf-scoreboard-2026-12-06.json` | NCAAF | post 4 | Conference championships, all with ranked teams | 200 | 2026-12-06 |
| `ncaaf-20261128-2026-12-06.json` | NCAAF | post 53 | Rivalry week: two `Final/2OT`, 18 ranked teams; the largest file (about 880 kB) | 200 | 2026-12-06 |
| `ncaaf-20261212-2026-12-06.json` | NCAAF | pre 1 | Army–Navy, with odds | 200 | 2026-12-06 |
| `nba-scoreboard-2026-12-06.json` | NBA | pre 7 | Odds on all 7 | 200 | 2026-12-06 |
| `nba-20261123-2026-12-06.json` | NBA | post 10 | One `Final/OT` | 200 | 2026-12-06 |
| `nba-scoreboard-live-2026-12-06.json` | NBA | in 1, pre 6 | A live game (PHX @ HOU, 2nd quarter, 3:13 left) with a `situation`; odds on all 6 pre games | 200 | 2026-12-06 |
| `ncaab-scoreboard-2026-12-06.json` | NCAAB | in 1, pre 3 | A ranked team live (#3 Florida); two neutral-site games | 200 | 2026-12-06 |
| `ncaab-20261205-2026-12-06.json` | NCAAB | post 11 | One `Final/OT`, 12 ranked teams | 200 | 2026-12-06 |
| `nhl-scoreboard-2026-12-06.json` | NHL | pre 6 | Odds on all 6 | 200 | 2026-12-06 |
| `nhl-20261201-2026-12-06.json` | NHL | post 9 | One `Final/OT`, two `Final/SO` (shootout) | 200 | 2026-12-06 |
| `nhl-20261205-2026-12-07.json` | NHL | post 12 | The day before the Dec 6 boards: last night's finals (#248), a past day in the window (#264) | 200 | 2026-12-07 |
| `nhl-20261207-2026-12-07.json` | NHL | post 1, pre 3 | The day after the Dec 6 boards, recorded that afternoon: a future day in the window (#264) | 200 | 2026-12-07 |
| `nhl-20261208-2026-12-07.json` | NHL | pre 10 | Two days after the Dec 6 boards | 200 | 2026-12-07 |
| `nhl-scoreboard-live-2026-12-06.json` | NHL | in 1, pre 5 | A live game (SJ @ PIT, 2nd period, 3:22 left) with a `situation`; odds on all 5 pre games | 200 | 2026-12-06 |
| `mlb-scoreboard-2026-12-06.json` | MLB | pre 16 | Off-season: the board jumps to the first spring-training day (2027-02-19, season type 1) | 200 | 2026-12-06 |
| `mlb-20261028-2026-12-06.json` | MLB | post 1 | The last World Series game | 200 | 2026-12-06 |
| `mlb-20260927-2026-12-06.json` | MLB | post 15 | Last regular-season day, with one `STATUS_CANCELED` game (never played) | 200 | 2026-12-06 |
| `mls-scoreboard-2026-12-06.json` | MLS | in 1, pre 2 | A live game in `STATUS_SECOND_HALF` | 200 | 2026-12-06 |
| `mls-20261205-2026-12-06.json` | MLS | post 1 | | 200 | 2026-12-06 |
| `epl-scoreboard-2026-12-06.json` | Premier League | post 3 | `STATUS_FULL_TIME` finals | 200 | 2026-12-06 |
| `epl-20261212-2026-12-06.json` | Premier League | pre 4 | The next matchday, with odds | 200 | 2026-12-06 |

Not recorded yet: #237 lists them (NCAAF, Premier League and MLB in progress; MLB regular-season pre; a postponed game) and when each can be recorded.
