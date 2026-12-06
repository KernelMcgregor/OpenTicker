// Pure: one ESPN scoreboard in, game items out. ESPN's API is undocumented, so every field it sends
// is read here and nowhere else (README.md), and anything missing or odd drops that field, or that
// game, rather than throwing.
import type { TickerItem } from "@openticker/plugin-sdk";
import type { League, Sport } from "./espn";

type Game = Extract<TickerItem, { kind: "game" }>;
type Team = Game["home"];
type Line = NonNullable<Game["line"]>;

export interface Options {
  readonly league: League;
  readonly now: number;
}

/** The longest team name and abbreviation kept: the cards draw far less. */
export const MAX_NAME = 40;
export const MAX_ABBREVIATION = 8;
/** The longest situation line kept (`2nd & 10`, `at DET 48`): what the card draws. */
export const MAX_DETAIL = 24;
const MAX_RECORD = 12;
const MAX_LEAGUE = 12;
const MAX_PROVIDER = 24;
const MAX_ID = 32;

/** The board's label for each league we know; ESPN calls NCAAB `NCAAM` and the EPL `Premier League`. */
const LABELS: Readonly<Record<string, string>> = {
  nfl: "NFL",
  "college-football": "NCAAF",
  nba: "NBA",
  wnba: "WNBA",
  "mens-college-basketball": "NCAAB",
  "womens-college-basketball": "NCAAW",
  nhl: "NHL",
  mlb: "MLB",
  "usa.1": "MLS",
  "eng.1": "EPL",
};

/** How a sport counts its periods: how many make regulation, and how a live one is labeled. */
interface Periods {
  readonly regulation: number;
  /** `Q3`, `H2`, `P1`; none where the live period is the inning or the minute. */
  readonly prefix?: string;
}

const PERIODS: Readonly<Record<Sport, Periods>> = {
  football: { regulation: 4, prefix: "Q" },
  basketball: { regulation: 4, prefix: "Q" },
  hockey: { regulation: 3, prefix: "P" },
  baseball: { regulation: 9 },
  soccer: { regulation: 2 },
};

/** Leagues that play a different number of periods from the rest of their sport. */
const LEAGUE_PERIODS: Readonly<Record<string, Periods>> = {
  "mens-college-basketball": { regulation: 2, prefix: "H" },
};

/**
 * Games ESPN lists that weren't, or won't be, played as scheduled, and the label the card shows in
 * place of the time or score (ADR 0030). ESPN's own state stays; the scores are left out.
 */
const LABELS_NOT_PLAYED: Readonly<Record<string, string>> = {
  STATUS_POSTPONED: "PPD",
  STATUS_CANCELED: "CANC",
  STATUS_SUSPENDED: "SUSP",
  STATUS_FORFEIT: "FFT",
  STATUS_ABANDONED: "ABD",
};

/** The longest network name kept; a longer one is skipped, not cut (`Arizona's Family 3TV`). */
export const MAX_BROADCAST = 12;

// ---------- reading untrusted JSON ----------

type Json = Readonly<Record<string, unknown>>;

const obj = (value: unknown): Json =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const str = (value: unknown): string | undefined =>
  typeof value === "string" ? value.trim() || undefined : undefined;
const capped = (value: unknown, max: number): string | undefined => {
  const s = str(value);
  return s === undefined ? undefined : Array.from(s).slice(0, max).join("");
};
/** A finite number, or a numeric string like `"+3.5"` or `"14"`. */
const num = (value: unknown): number | undefined => {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^[-+]?\d+(\.\d+)?$/.test(value.trim())
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(n) ? n : undefined;
};

/** `T` with each field that may be undefined made optional instead. */
type Defined<T> = { [K in keyof T as undefined extends T[K] ? never : K]: T[K] } & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined>;
};

/** `{ ...fields }` without the undefined ones, so items match exactly what's known. */
function defined<T extends object>(fields: T): Defined<T> {
  return Object.fromEntries(
    Object.entries(fields).filter(([, v]) => v !== undefined),
  ) as Defined<T>;
}

// ---------- teams ----------

const isHttp = (url: string | undefined): url is string =>
  url !== undefined && /^https?:\/\/[^/?#\s]+/i.test(url);

/** ESPN's `0a2343` as `#0a2343`; anything else is dropped. */
const color = (value: unknown): string | undefined => {
  const s = str(value);
  return s !== undefined && /^[0-9a-f]{6}$/i.test(s) ? `#${s.toLowerCase()}` : undefined;
};

/** An AP / coaches' poll rank; ESPN sends 99 for an unranked team. */
const rank = (value: unknown): number | undefined => {
  const n = num(obj(value).current);
  return n !== undefined && Number.isInteger(n) && n >= 1 && n <= 25 ? n : undefined;
};

/** The overall record (`8-3`, `10-3-2`), not the home or road one. */
const record = (records: unknown): string | undefined => {
  const total =
    list(records)
      .map(obj)
      .find((r) => r.type === "total") ?? obj(list(records)[0]);
  return capped(total.summary, MAX_RECORD);
};

/** A score as drawn: a whole number from ESPN's string; none before the game or for one not played. */
const score = (value: unknown, state: Game["state"] | "unplayed"): number | undefined => {
  if (state === "pre" || state === "unplayed") return undefined;
  const n = num(value);
  return n !== undefined && Number.isInteger(n) && n >= 0 ? n : undefined;
};

function team(competitor: Json, state: Game["state"] | "unplayed"): Team | undefined {
  const t = obj(competitor.team);
  const id = capped(t.id ?? competitor.id, MAX_ID);
  const name = capped(t.shortDisplayName ?? t.name ?? t.displayName, MAX_NAME);
  const abbreviation =
    capped(t.abbreviation, MAX_ABBREVIATION)?.toUpperCase() ??
    (name && Array.from(name.toUpperCase()).slice(0, 3).join(""));
  if (!id || !abbreviation) return undefined;
  const logo = capped(t.logo, 2048);
  return defined({
    id,
    abbreviation,
    name: name ?? abbreviation,
    score: score(competitor.score, state),
    color: color(t.color),
    alternateColor: color(t.alternateColor),
    logo: isHttp(logo) ? logo : undefined,
    record: record(competitor.records),
    rank: rank(competitor.curatedRank),
  });
}

// ---------- the line ----------

/**
 * ESPN's one book: the spread as the card reads it (`DEN -16.5`, the favorite named), the total
 * and the book's name. The spread comes from `pointSpread`, home's line (`spread` when that's
 * missing), never from `details`, which for hockey and soccer is the moneyline (`EDM -218`).
 * Its bet links are never read (ADR 0007).
 */
function line(odds: unknown, home: Team, away: Team): Line | undefined {
  const book = obj(list(odds)[0]);
  const homeLine = num(obj(obj(obj(book.pointSpread).home).close).line) ?? num(book.spread);
  const spread =
    homeLine === undefined
      ? undefined
      : homeLine === 0
        ? "EVEN"
        : `${homeLine < 0 ? home.abbreviation : away.abbreviation} -${Math.abs(homeLine)}`;
  const total = num(book.overUnder);
  const found = defined({ spread, total: total !== undefined && total > 0 ? total : undefined });
  if (Object.keys(found).length === 0) return undefined;
  const provider = obj(book.provider);
  return defined({
    ...found,
    provider: capped(provider.name ?? provider.displayName, MAX_PROVIDER),
  });
}

// ---------- status ----------

const periodsOf = (league: League): Periods => LEAGUE_PERIODS[league.id] ?? PERIODS[league.sport];

/** Extra periods as a label: `OT`, `2OT`; an NHL regular-season shootout is `SO`. */
function extraPeriod(league: League, extra: number, seasonType: unknown): string {
  if (league.id === "nhl" && extra === 2 && num(seasonType) === 2) return "SO";
  return extra === 1 ? "OT" : `${extra}OT`;
}

/**
 * Down and distance (`2nd & 10`), the ball's spot (`at DET 48`), who has the ball and the red
 * zone. A timeout sends `down: -1` and no text, so only the ball and the red zone stay.
 */
function footballSituation(situation: Json, competitors: readonly Json[]): Partial<Game> {
  const down = num(situation.down);
  const hasDown = down !== undefined && Number.isInteger(down) && down >= 1 && down <= 4;
  const spot = hasDown ? capped(situation.possessionText, MAX_DETAIL - 3) : undefined;
  const ball = str(situation.possession);
  const holder =
    ball === undefined
      ? undefined
      : competitors.find((c) => str(c.id ?? obj(c.team).id) === ball)?.homeAway;
  const side: Game["possession"] = holder === "home" || holder === "away" ? holder : undefined;
  return defined({
    detail: hasDown ? capped(situation.shortDownDistanceText, MAX_DETAIL) : undefined,
    subDetail: spot && `at ${spot}`,
    possession: side,
    redZone: situation.isRedZone === true || undefined,
  });
}

/** A whole number from `min` to `max`, else undefined. */
const whole = (value: unknown, min: number, max: number): number | undefined => {
  const n = num(value);
  return n !== undefined && Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};

/**
 * The inning and half from ESPN's `Top 5th`, `Bot 10th`, `Mid 6th`, `End 6th` (`TOP 5`), and,
 * while a half is being played, the count (`2-1`), outs and runners. Between halves ESPN's
 * count and outs are the last batter's, so they're left out.
 */
function baseball(status: Json, situation: Json): Partial<Game> {
  const match = /^(top|bot|bottom|mid|middle|end) (\d{1,2})(?:st|nd|rd|th)$/i.exec(
    str(obj(status.type).shortDetail) ?? "",
  );
  if (!match) return {};
  const half = (match[1] ?? "").slice(0, 3).toUpperCase();
  const period = `${half} ${Number(match[2])}`;
  if (half === "MID" || half === "END") return { period };
  const balls = whole(situation.balls, 0, 3);
  const strikes = whole(situation.strikes, 0, 2);
  const outs = whole(situation.outs, 0, 2);
  const runners = [situation.onFirst, situation.onSecond, situation.onThird];
  return defined({
    period,
    detail: balls !== undefined && strikes !== undefined ? `${balls}-${strikes}` : undefined,
    subDetail: outs === undefined ? undefined : `${outs} ${outs === 1 ? "out" : "outs"}`,
    outs,
    bases: runners.every((r) => typeof r === "boolean")
      ? (runners as [boolean, boolean, boolean])
      : undefined,
  });
}

/**
 * A live game's period, clock and situation, by sport: the quarter or period and clock, with
 * football's down and distance; the inning, count and runners; the soccer minute.
 */
function live(
  league: League,
  status: Json,
  situation: Json,
  competitors: readonly Json[],
  seasonType: unknown,
): Partial<Game> {
  const name = obj(status.type).name;
  if (name === "STATUS_HALFTIME") return { period: "HALF" };
  if (league.sport === "baseball") return baseball(status, situation);
  if (league.sport === "soccer") return defined({ clock: capped(status.displayClock, 8) });
  const periods = periodsOf(league);
  const period = num(status.period);
  if (!periods.prefix || period === undefined || period < 1) return {};
  const label =
    period > periods.regulation
      ? extraPeriod(league, period - periods.regulation, seasonType)
      : `${periods.prefix}${period}`;
  const more = league.sport === "football" ? footballSituation(situation, competitors) : {};
  if (name === "STATUS_END_PERIOD") return { period: `END ${label}`, ...more };
  return defined({ period: label, clock: capped(status.displayClock, 8), ...more });
}

/** How a final went past regulation, from ESPN's `Final/SO`, `Final/10`: the part after the slash. */
function finalNote(type: Json): string | undefined {
  const match = /^Final\/([A-Z0-9]{1,4})$/i.exec(str(type.shortDetail) ?? "");
  return match?.[1]?.toUpperCase();
}

/**
 * One network to show after the day: a national one first, then any other, the first name short
 * enough to draw whole.
 */
function broadcast(broadcasts: unknown): string | undefined {
  const markets = list(broadcasts).map(obj);
  const national = markets.filter((b) => b.market === "national");
  for (const b of [...national, ...markets.filter((b) => b.market !== "national")]) {
    for (const name of list(b.names)) {
      const s = str(name);
      if (s !== undefined && Array.from(s).length <= MAX_BROADCAST) return s;
    }
  }
  return undefined;
}

// ---------- events ----------

/** The event's ESPN page (Gamecast, box score): `www.espn.com` only, never a sportsbook. */
function gamecast(links: unknown): string | undefined {
  for (const link of list(links).map(obj)) {
    const rel = list(link.rel);
    const href = capped(link.href, 2048);
    if (
      rel.includes("desktop") &&
      rel.includes("event") &&
      href?.startsWith("https://www.espn.com/")
    )
      return href;
  }
  return undefined;
}

/** The league as the board labels it: ours if we know it, else ESPN's abbreviation. */
function leagueLabel(board: Json, league: League): string {
  const espn = obj(list(board.leagues)[0]);
  return (
    LABELS[league.id] ??
    capped(espn.abbreviation ?? espn.name, MAX_LEAGUE)?.toUpperCase() ??
    league.id.toUpperCase().slice(0, MAX_LEAGUE)
  );
}

const gameState = (value: unknown): Game["state"] | undefined =>
  value === "pre" || value === "in" || value === "post" ? value : undefined;

function game(event: Json, league: League, label: string, now: number): Game | undefined {
  const competition = obj(list(event.competitions)[0]);
  const status = obj(competition.status ?? event.status);
  const type = obj(status.type);
  const state = gameState(type.state);
  if (!state) return undefined;
  const statusLabel = Object.hasOwn(LABELS_NOT_PLAYED, String(type.name))
    ? LABELS_NOT_PLAYED[String(type.name)]
    : undefined;
  const played = statusLabel === undefined;

  const id = capped(event.id, MAX_ID);
  const start = new Date(str(event.date ?? competition.date) ?? Number.NaN);
  if (!id || Number.isNaN(start.getTime())) return undefined;

  const competitors = list(competition.competitors).map(obj);
  const side = (homeAway: string) => competitors.find((c) => c.homeAway === homeAway);
  const homeRaw = side("home");
  const awayRaw = side("away");
  const home = homeRaw && team(homeRaw, played ? state : "unplayed");
  const away = awayRaw && team(awayRaw, played ? state : "unplayed");
  if (!home || !away) return undefined;

  const seasonType = obj(event.season).type;
  const period = num(status.period);
  const overtime =
    played && state !== "pre" && period !== undefined && period > periodsOf(league).regulation;

  return defined({
    id: `espn:${league.id}:${id}`,
    source: "espn-scores",
    group: label,
    url: gamecast(event.links),
    updatedAt: now,
    kind: "game" as const,
    league: label,
    state,
    startTime: start.toISOString(),
    away,
    home,
    ...(played && state === "in"
      ? live(league, status, obj(competition.situation), competitors, seasonType)
      : {}),
    line: line(competition.odds, home, away),
    overtime: overtime || undefined,
    finalNote: played && state === "post" ? finalNote(type) : undefined,
    statusLabel,
    broadcast: broadcast(competition.broadcasts),
  });
}

/** Game items from one league's scoreboard; an event that can't be read is skipped. */
export function normalize(board: unknown, options: Options): TickerItem[] {
  const root = obj(board);
  const label = leagueLabel(root, options.league);
  return list(root.events).flatMap((event) => {
    const item = game(obj(event), options.league, label, options.now);
    return item ? [item] : [];
  });
}
