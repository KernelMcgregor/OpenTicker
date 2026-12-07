// Game items built by hand for the matchup card's tests, playground and goldens (#45): the
// mockup's sample slates (`SLATES` and the `team(...)` colors in docs/design-refs/board-mockup.html),
// as `game` items. No ESPN data: the card draws only what the item model carries.
import type { Team, TickerItem } from "../types";

export type GameItem = Extract<TickerItem, { kind: "game" }>;

/** The zone the mockup's start times are in: 4:25P on Sunday is 21:25Z. */
export const SAMPLE_TIME_ZONE = "America/New_York";

const team = (
  abbreviation: string,
  name: string,
  color: string,
  alternateColor: string,
  more: Partial<Team> = {},
): Team => ({ id: abbreviation.toLowerCase(), abbreviation, name, color, alternateColor, ...more });

const KC = team("KC", "Chiefs", "#E31837", "#FFB81C", { record: "9-3" });
const BUF = team("BUF", "Bills", "#00338D", "#C60C30", { record: "10-2" });
const NYK = team("NYK", "Knicks", "#F58426", "#006BB6", { record: "14-8" });
const MIA = team("MIA", "Heat", "#98002E", "#F9A01B", { record: "12-10" });
const NYR = team("NYR", "Rangers", "#0038A8", "#CE1126", { record: "15-9-2" });
const BOS = team("BOS", "Bruins", "#FFB81C", "#000000", { record: "14-10-3" });
const UGA = team("UGA", "Georgia", "#BA0C2F", "#000000", { record: "11-0", rank: 3 });
const FLA = team("FLA", "Florida", "#0021A5", "#FA4616", { record: "5-6" });
const LAD = team("LAD", "Dodgers", "#005A9C", "#EF3E42", { record: "93-69" });
const SF = team("SF", "Giants", "#FD5A1E", "#27251F", { record: "81-81" });
const BAL = team("BAL", "Orioles", "#DF4601", "#000000", { record: "75-87" });
const NYY = team("NYY", "Yankees", "#003087", "#E4002C", { record: "94-68" });
const MIA_NFL = team("MIA", "Dolphins", "#008E97", "#FC4C02", { record: "7-5" });
const DAL = team("DAL", "Cowboys", "#003594", "#869397", { record: "6-6" });
const NYG = team("NYG", "Giants", "#0B2265", "#A71930", { record: "3-9" });
const PHI = team("PHI", "Eagles", "#004C54", "#A5ACAF", { record: "9-3" });

const game = (
  id: string,
  league: string,
  away: Team,
  home: Team,
  more: Partial<GameItem>,
): GameItem => ({
  id: `sample:${league}:${id}`,
  source: "sample",
  updatedAt: 0,
  kind: "game",
  league,
  state: "pre",
  away,
  home,
  startTime: "2026-12-06T21:25:00Z",
  ...more,
});

const score = (t: Team, n: number): Team => ({ ...t, score: n });

/** KC at BUF before kickoff: the line, the total and win chances (`matchup-pre-game.png`). */
export const NFL_PRE = game("kc-buf", "nfl", KC, BUF, {
  broadcast: "CBS",
  line: { spread: "BUF -2.5", total: 48.5, provider: "ESPN BET" },
  winProb: { away: 0.43, home: 0.57, source: "kalshi" },
});

/** The same game in the third quarter, BUF with the ball (`matchup-live-football.png`). */
export const NFL_LIVE = game("kc-buf", "nfl", score(KC, 17), score(BUF, 20), {
  state: "in",
  period: "Q3",
  clock: "4:12",
  detail: "2nd & 5",
  subDetail: "at KC 34",
  possession: "home",
});

/** The same drive in the red zone (#258): the down and distance and the yard line in red. */
export const NFL_RED_ZONE = game("kc-buf", "nfl", score(KC, 17), score(BUF, 20), {
  state: "in",
  period: "Q3",
  clock: "4:12",
  detail: "2nd & 5",
  subDetail: "at KC 14",
  possession: "home",
  redZone: true,
});

/** The same game over, KC winning in overtime (`matchup-final.png`). */
export const NFL_FINAL = game("kc-buf", "nfl", score(KC, 27), score(BUF, 24), {
  state: "post",
  overtime: true,
});

/** MIA at DAL late in the second quarter, MIA with the ball (`board-cards-32-nfl.png`). */
export const NFL_LIVE_MIA_DAL = game("mia-dal", "nfl", score(MIA_NFL, 14), score(DAL, 3), {
  state: "in",
  period: "Q2",
  clock: "0:41",
  detail: "3rd & 8",
  subDetail: "at DAL 22",
  possession: "away",
});

/** NYG at PHI, over: the rest of an NFL channel after the live games. */
export const NFL_FINAL_NYG_PHI = game("nyg-phi", "nfl", score(NYG, 13), score(PHI, 30), {
  state: "post",
});

/** NYK at MIA in the fourth (`matchup-live-basketball.png`). */
export const NBA_LIVE = game("nyk-mia", "nba", score(NYK, 88), score(MIA, 81), {
  state: "in",
  period: "Q4",
  clock: "5:47",
  detail: "NYK 10-2 run",
  subDetail: "MIA bonus",
});

/** NYR at BOS in the second (`matchup-live-hockey.png`). */
export const NHL_LIVE = game("nyr-bos", "nhl", score(NYR, 2), score(BOS, 1), {
  state: "in",
  period: "P2",
  clock: "8:41",
  detail: "Power play",
  subDetail: "NYR 5-on-4",
});

/** #3 UGA at FLA, over (`matchup-college-final.png`). */
export const NCAAF_FINAL = game("uga-fla", "ncaaf", score(UGA, 31), score(FLA, 7), {
  state: "post",
});

/**
 * NYY at LAD, top of the seventh: runners on first and third, one out (#240). Built by hand: there
 * is no live baseball fixture until spring.
 */
export const MLB_LIVE = game("nyy-lad", "mlb", score(NYY, 3), score(LAD, 4), {
  state: "in",
  period: "Top 7",
  detail: "2-1 count",
  bases: [true, false, true],
  outs: 1,
});

/** Edge case: the bases loaded, two out, and no situation line. */
export const MLB_LOADED = game("nyy-lad", "mlb", score(NYY, 5), score(LAD, 4), {
  state: "in",
  period: "Bot 8",
  bases: [true, true, true],
  outs: 2,
});

/** Edge case: three-digit scores, the home team winning. */
export const NBA_FINAL = game("nyk-mia", "nba", score(NYK, 104), score(MIA, 112), {
  state: "post",
});

/**
 * Edge case: a game with none of the optional fields (no records, line, win chances, logos or
 * colors) and a start time that isn't a date: the card closes up and shows only what it has.
 */
export const BARE_PRE = game("bare", "nfl", team("AAA", "A", "", ""), team("BBB", "B", "", ""), {
  startTime: "soon",
});

/** NYR at BOS, BOS winning a shootout (`Final/SO` on ESPN). */
export const NHL_SHOOTOUT = game("nyr-bos", "nhl", score(NYR, 2), score(BOS, 3), {
  state: "post",
  overtime: true,
  finalNote: "SO",
});

/** LAD at SF, LAD winning in the tenth (`Final/10`). */
export const MLB_EXTRAS = game("lad-sf", "mlb", score(LAD, 5), score(SF, 4), {
  state: "post",
  overtime: true,
  finalNote: "10",
});

/** BAL at NYY, canceled: ESPN calls it final with 0-0, the card must not (ADR 0030). */
export const MLB_CANCELED = game("bal-nyy", "mlb", score(BAL, 0), score(NYY, 0), {
  state: "post",
  statusLabel: "CANC",
  broadcast: "MLB.TV",
});

/** KC at BUF, postponed before kickoff: the label stands where the start time goes. */
export const NFL_POSTPONED = game("kc-buf", "nfl", KC, BUF, {
  statusLabel: "PPD",
  broadcast: "CBS",
  line: { spread: "BUF -2.5", total: 48.5 },
});

/** The finals' notes and the games not played as scheduled, for their goldens. */
export const NOTE_GAMES: readonly GameItem[] = [
  NHL_SHOOTOUT,
  MLB_EXTRAS,
  MLB_CANCELED,
  NFL_POSTPONED,
];

/** Every state, in the order the goldens show them. */
export const SAMPLE_GAMES: readonly GameItem[] = [
  NFL_PRE,
  NFL_LIVE,
  NBA_LIVE,
  NHL_LIVE,
  NFL_FINAL,
  NCAAF_FINAL,
];
