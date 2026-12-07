// Card layout (docs/design.md, Cards and News pages): one layout function per item kind, never per
// source (ADR 0004). Each returns a card's width and a way to draw it, so a channel can measure a
// row of cards before drawing any. Cards draw on whole LEDs with the type ladder and palette; the
// positions are the mockup's (`clockCard()`, `newsPage()`, `matchup()`, `inlineGame()`,
// `stockCard()`, `compact()` and `inlineItem()` in board-mockup.html).
import type { Framebuffer, Rgb } from "../led/framebuffer";
import { drawImage, type LedImage } from "../led/image";
import { CATEGORY_COLORS, COLORS, parseHex } from "../led/palette";
import { drawBadge, drawTile, type PlaceholderFonts } from "../led/placeholder";
import { ARROWS, BASES, drawSprite, type Sprite, sprite } from "../led/sprites";
import { drawText, measureText } from "../led/text";
import {
  drawPrice,
  drawType,
  measurePrice,
  measureType,
  type Type,
  type TypeLadder,
} from "../led/type";
import type { HeadlineCategory, Team, TickerItem } from "../types";

/** The boards cards are laid out for: the standard board and the compact one-line board. */
export type CardRows = 16 | 32;

/** What every layout function gets besides its item. */
export interface CardContext {
  readonly rows: CardRows;
  readonly ladder: TypeLadder;
  /** The time clocks show. */
  readonly now: Date;
  /** LEDs available: page cards (headlines) fill it; the others ignore it. */
  readonly width: number;
  /** Where logos come from (the ticker's `LogoStore`); without it, cards draw placeholders. */
  readonly logo?: LogoLookup | undefined;
  /** The zone start times are shown in (an IANA name); the system's when not given. */
  readonly timeZone?: string | undefined;
}

/**
 * The logo at `url`, from an item of `source`'s, as LED art at most `size` LEDs square, or null
 * while it isn't ready (or never will be): the card draws its placeholder then. `outline` is the
 * team's alternate color, for logos that need one.
 */
export type LogoLookup = (
  source: string,
  url: string,
  size: number,
  outline?: Rgb,
) => LedImage | null;

/** A laid-out card. */
export interface Card {
  /** Width in LEDs, padding included; the gap between cards is the caller's. */
  readonly width: number;
  /** Draws the card with its left edge at `x` and its top at `y` (0 by default). */
  draw(fb: Framebuffer, x: number, y?: number): void;
  /**
   * Set on page cards (headlines): the seconds the page is held. A channel of pages plays them one
   * at a time instead of scrolling (docs/design.md, News pages).
   */
  readonly hold?: number;
  /**
   * LEDs that pulse, from the card's corner: the live dot (docs/design.md, Color meaning). `draw`
   * paints them at full brightness; the view on screen pulses them without drawing the card again.
   */
  readonly pulses?: readonly Pulse[];
  /**
   * Values that flash when they change (a quote's price; docs/design.md, Color meaning): where
   * each sits and what it shows. The view on screen compares `value` with the card it replaces and
   * flashes the box of each one that changed, without laying the card out again.
   */
  readonly flashes?: readonly Flash[];
}

/** A rectangle of LEDs on a card. */
export interface Pulse {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A value on a card that flashes when it changes: its box, and the text drawn there. */
export interface Flash extends Pulse {
  readonly value: string;
}

type Kind = TickerItem["kind"];
type ItemOf<K extends Kind> = Extract<TickerItem, { kind: K }>;

/** Lays out one kind of item as a card. */
export type CardLayout<K extends Kind> = (item: ItemOf<K>, ctx: CardContext) => Card;

const { text: WHITE, muted: DIM } = COLORS;
const BLACK: Rgb = [0, 0, 0];

/** Source text is untrusted: every string is capped before it is measured (CLAUDE.md). */
const cap = (text: string, max: number) => [...text].slice(0, max).join("");

/** The longest city name, source tag (the headlines plugin's own cap), age and headline drawn. */
const MAX_LABEL = 16;
const MAX_TAG = 10;
const MAX_AGE = 4;
const MAX_HEADLINE = 160;

/** A card's padding left and right (docs/design.md, Cards). */
const PAD = 1;
/** LEDs after each part of a one-line card on the 16-row board (`inlineItem()` in the mockup). */
const INLINE_GAP = 3;

// ---------- clock ----------

/** Formatters by `tz|hour12|seconds`, built once: clocks repaint every minute or second. */
const MAX_FORMATTERS = 64;
const formatters = new Map<
  string,
  { time: Intl.DateTimeFormat; day: Intl.DateTimeFormat } | null
>();

/** `tz` undefined is the system's zone. */
function formattersFor(tz: string | undefined, hour12: boolean, seconds: boolean) {
  const key = `${tz ?? ""}|${hour12}|${seconds}`;
  let found = formatters.get(key);
  if (found === undefined) {
    try {
      found = {
        time: new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          hour: hour12 ? "numeric" : "2-digit",
          minute: "2-digit",
          ...(seconds && { second: "2-digit" }),
          hourCycle: hour12 ? "h12" : "h23",
        }),
        day: new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }),
      };
    } catch {
      found = null; // an unknown time zone from source data
    }
    // Keys come from item data: never let them grow without bound.
    if (formatters.size >= MAX_FORMATTERS) formatters.clear();
    formatters.set(key, found);
  }
  return found;
}

/**
 * A clock's time and day the way the board sets them: `8:04P` (or `20:04`) and `SUN`. An unknown
 * time zone gives dashes and no day.
 */
export function clockFace(
  item: Pick<ItemOf<"clock">, "tz" | "hour12" | "seconds">,
  now: Date,
): { time: string; day: string } {
  const seconds = item.seconds === true;
  return face(formattersFor(item.tz, item.hour12, seconds), seconds, now);
}

function face(
  f: ReturnType<typeof formattersFor>,
  seconds: boolean,
  now: Date,
): { time: string; day: string } {
  if (!f) return { time: seconds ? "--:--:--" : "--:--", day: "" };
  // From parts, not the formatted string: newer ICU puts a narrow no-break space before PM.
  let time = "";
  for (const part of f.time.formatToParts(now)) {
    if (part.type === "dayPeriod") time += part.value.startsWith("A") ? "A" : "P";
    else if (part.type !== "literal") time += part.value;
    else if (part.value === ":") time += ":";
  }
  return { time, day: f.day.format(now).toUpperCase() };
}

/**
 * World clock. 32 rows: city in Body muted (row 1), time in Big (row 10), day in Small muted
 * (row 26). 16 rows: city in Body muted, then the time in Title, on one line.
 */
export const clockCard: CardLayout<"clock"> = (item, { rows, ladder, now }) => {
  const label = cap(item.label, MAX_LABEL).toUpperCase();
  const { time, day } = clockFace(item, now);
  if (rows === 16) {
    const at = PAD + measureType(label, ladder.body) + INLINE_GAP;
    return {
      width: at + measureType(time, ladder.title) + INLINE_GAP + PAD,
      draw(fb, x, y = 0) {
        drawType(fb, x + PAD, y + 4, label, ladder.body, DIM);
        drawType(fb, x + at, y + 3, time, ladder.title, WHITE);
      },
    };
  }
  const width =
    Math.max(
      measureType(label, ladder.body),
      measureType(time, ladder.big),
      measureType(day, ladder.small),
    ) +
    2 * PAD;
  return {
    width,
    draw(fb, x, y = 0) {
      drawType(fb, x + PAD, y + 1, label, ladder.body, DIM);
      drawType(fb, x + PAD, y + 10, time, ladder.big, WHITE);
      drawType(fb, x + PAD, y + 26, day, ladder.small, DIM);
    },
  };
};

// ---------- headline ----------

/** What a news page shows, whatever the item: #197 adds `breaking` to the item model. */
export interface NewsPage {
  /** The source tag, e.g. `AP`. */
  readonly tag: string;
  /** The category's name in Small, e.g. `WORLD`; empty for none. */
  readonly category: string;
  /** The tag block and category color. */
  readonly color: Rgb;
  readonly age: string;
  readonly title: string;
}

/** Zero-width spaces and joiners, word joiner, BOM: feed text carries them; they'd draw as boxes. */
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF]/g;

/** The page for a headline: TOP stories and unknown or missing categories use the orange tag. */
export function newsPage(item: ItemOf<"headline">): NewsPage {
  const category: HeadlineCategory | undefined = item.category;
  const known = category && category !== "unknown" && category !== "top" ? category : undefined;
  return {
    tag: cap(item.feed, MAX_TAG).toUpperCase(),
    category: category === "top" ? "TOP" : (known?.toUpperCase() ?? ""),
    color: known ? CATEGORY_COLORS[known] : COLORS.sourceTag,
    age: cap(item.age ?? "", MAX_AGE).toUpperCase(),
    title: cap(item.title.replace(INVISIBLE, ""), MAX_HEADLINE).toUpperCase(),
  };
}

/** How a headline is set: a rung of the ladder, its lines and each line's top row. */
export interface HeadlineFit {
  readonly type: Type;
  readonly lines: readonly string[];
  readonly ys: readonly number[];
}

/**
 * A rung of the headline ladder: a type and where its lines go, as each line's top row, for one
 * line, two lines and so on. A headline that needs fewer lines than the last layout uses the
 * first layout with room for them.
 */
type Rung = readonly [type: Type, layouts: readonly (readonly number[])[]];

/**
 * The rungs a headline tries, largest first (docs/design.md, News pages): the bold rungs (#205),
 * then the thin ones as a last resort. Lines are placed so their capitals sit centred on the board.
 */
function rungs(rows: CardRows, ladder: TypeLadder): readonly Rung[] {
  return rows === 32
    ? [
        [ladder.headlineXl, [[6]]],
        [ladder.headlineL, [[9], [1, 16]]],
        [ladder.headlineM, [[9], [3, 16]]],
        [ladder.title, [[12], [7, 17], [1, 11, 21]]],
        [ladder.body, [[2, 12, 22]]],
        [ladder.small, [[1, 9, 17, 25]]],
      ]
    : [
        [ladder.headlineL, [[1]]],
        [ladder.headlineM, [[2]]],
        [ladder.body, [[0, 8]]],
        [ladder.small, [[1, 9]]],
      ];
}

/** Whether `type`'s font has its own glyph, not the fallback, for every letter of `text`. */
function covers(text: string, type: Type): boolean {
  for (const char of text) {
    if (!type.font.glyphs.has(char.codePointAt(0) ?? 0)) return false;
  }
  return true;
}

/** `text` wrapped at spaces into at most `n` lines of at most `max` LEDs, or null. */
function wrap(text: string, type: Type, max: number, n: number): string[] | null {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (measureType(next, type) <= max) line = next;
    else {
      if (line) lines.push(line);
      line = word;
      if (lines.length >= n) return null;
    }
  }
  if (line) lines.push(line);
  return lines.length <= n && lines.every((l) => measureType(l, type) <= max) ? lines : null;
}

/** The longest start of `word` that fits `max` LEDs; empty when not even a letter does. */
function fitChars(word: string, type: Type, max: number): string {
  const chars = [...word];
  let end = chars.length;
  while (end > 0 && measureType(chars.slice(0, end).join(""), type) > max) end--;
  return chars.slice(0, end).join("");
}

/**
 * The smallest rung's `n` lines, words wider than the page broken, the last ending in `...` if
 * anything was left out: a last resort.
 */
function ellipsize(text: string, type: Type, max: number, n: number): string[] {
  const lines: string[] = [];
  let line = "";
  let rest = text.split(/\s+/).filter(Boolean);
  while (rest.length > 0 && lines.length < n) {
    const word = rest[0] as string;
    const next = line ? `${line} ${word}` : word;
    if (measureType(next, type) <= max) {
      line = next;
      rest = rest.slice(1);
    } else if (line) {
      lines.push(line);
      line = "";
    } else {
      // One word wider than the page: break it.
      const head = fitChars(word, type, max);
      if (!head) return []; // a page too narrow for a single letter
      lines.push(head);
      rest = [word.slice(head.length), ...rest.slice(1)];
    }
  }
  const cut = rest.length > 0 || (line !== "" && lines.length >= n);
  if (line && lines.length < n) lines.push(line);
  if (!cut) return lines;
  const last = lines.length - 1;
  let tail = lines[last] ?? "";
  while (tail && measureType(`${tail}...`, type) > max) {
    const words = tail.split(" ");
    tail = words.length > 1 ? words.slice(0, -1).join(" ") : [...tail].slice(0, -1).join("");
  }
  if (measureType(`${tail}...`, type) > max) return lines.slice(0, last);
  lines[Math.max(last, 0)] = `${tail}...`;
  return lines;
}

/**
 * The largest type in which the whole headline fits `max` LEDs (docs/design.md, News pages): on 32
 * rows 1 line of 10x20, else up to 2 of 9x15B, 2 of 7x13B, 3 of Title; on 16 rows 1 of 9x15B or
 * 7x13B. Then the thin rungs; still too long, the smallest with `...` at the end. A rung whose
 * font lacks a letter of the headline is skipped; when no rung that fits has every letter, the
 * largest that fits is used.
 */
export function fitHeadline(
  title: string,
  max: number,
  rows: CardRows,
  ladder: TypeLadder,
): HeadlineFit {
  const tries = rungs(rows, ladder);
  for (const complete of [true, false]) {
    for (const [type, layouts] of tries) {
      if (complete && !covers(title, type)) continue;
      const lines = wrap(title, type, max, Math.max(...layouts.map((ys) => ys.length)));
      const ys = lines && layouts.find((ys) => ys.length >= lines.length);
      if (lines && ys) return { type, lines, ys };
    }
  }
  const [type, [ys = []]] = tries[tries.length - 1] as Rung;
  return { type, lines: ellipsize(title, type, max, ys.length), ys };
}

/** Seconds a news page is held: 5, plus 1 per whole 40 characters (docs/design.md, News pages). */
export const PAGE_HOLD_S = 5;
/** Characters that add a second to a page's hold. */
export const PAGE_HOLD_CHARS = 40;
/** The longest a page is held. */
export const PAGE_HOLD_MAX_S = 9;

/** How long a page showing `title` is held: 5 s plus 1 s per 40 characters, at most 9 s. */
export function pageHold(title: string): number {
  const chars = [...title].length;
  return Math.min(PAGE_HOLD_MAX_S, PAGE_HOLD_S + Math.floor(chars / PAGE_HOLD_CHARS));
}

/** Width of a news page's left block: the tag block, at least as wide as the category. */
export function newsBlock(page: NewsPage, ladder: TypeLadder): number {
  return Math.max(
    measureText(page.tag, ladder.body.font, { bold: true }) + 4,
    measureType(page.category, ladder.small) + 1,
    20,
  );
}

/**
 * A news page `width` LEDs wide: the tag block in the category color with the tag in black (bold
 * Body on 32 rows, Small on 16), the category and age in Small under it, then the headline in the
 * largest type that fits. The fit is worked out here, once; drawing only paints.
 */
export function newsPageCard(
  page: NewsPage,
  width: number,
  rows: CardRows,
  ladder: TypeLadder,
): Card {
  const bold = { bold: true } as const;
  const tagFont = ladder.body.font;
  const tagWidth =
    rows === 32 ? measureText(page.tag, tagFont, bold) : measureType(page.tag, ladder.small);
  const block = newsBlock(page, ladder);
  const tagX = Math.round((block - tagWidth) / 2);
  const hx = block + 5;
  const max = width - hx - 1;
  const fit = max > 0 ? fitHeadline(page.title, max, rows, ladder) : undefined;
  return {
    width,
    hold: pageHold(page.title),
    draw(fb, x, y = 0) {
      if (rows === 32) {
        fb.fillRect(x, y + 2, block, 11, page.color);
        drawText(fb, x + tagX, y + 4, page.tag, tagFont, BLACK, bold);
        drawType(fb, x, y + 17, page.category, ladder.small, page.color);
        drawType(fb, x, y + 25, page.age, ladder.small, DIM);
      } else {
        fb.fillRect(x, y + 1, block, 9, page.color);
        drawType(fb, x + tagX, y + 3, page.tag, ladder.small, BLACK);
        drawType(fb, x, y + 11, page.age, ladder.small, DIM);
      }
      fit?.lines.forEach((line, i) => {
        drawType(fb, x + hx, y + (fit.ys[i] ?? 0), line, fit.type, WHITE);
      });
    },
  };
}

/** A headline is a page: it fills the width it's given (docs/design.md, News pages). */
export const headlineCard: CardLayout<"headline"> = (item, { rows, ladder, width }) =>
  newsPageCard(newsPage(item), width, rows, ladder);

// ---------- game ----------

type Game = ItemOf<"game">;
type Side = "away" | "home";

const { secondary: YELLOW, price: CYAN, down: RED } = COLORS;
/** The matchup frame (docs/design.md, Game). */
const FRAME: Rgb = [0x2c, 0x2c, 0x36];
/** A team's logo box, on both boards. */
const LOGO = 14;
/** The football after the score of the team with the ball (the mockup's `BALL`, in orange). */
const BALL = sprite([".##.", "####", ".##."]);
const BALL_COLOR = COLORS.sourceTag;
/** The small white arrow after a winner's final score. */
const WINNER = sprite(["#..", "##.", "###", "##.", "#.."]);

/** The longest record, spread, period, clock and situation drawn (source text, capped). */
const MAX_RECORD = 8;
const MAX_SPREAD = 12;
const MAX_STATUS = 10;
const MAX_DETAIL = 24;
/** The longest final note (`SO`, `2OT`, `10`), status label (`CANC`) and network drawn. */
const MAX_NOTE = 4;
const MAX_STATUS_LABEL = 5;
const MAX_BROADCAST = 12;
/** Scores past this many digits are cut: no real score has them. */
const MAX_SCORE_DIGITS = 4;

/** Away on top, home below: the order the board lists a game's teams in. */
const SIDES = ["away", "home"] as const satisfies readonly Side[];

/** The fonts a team's placeholder disc uses, from the ladder. */
const placeholderFonts = (ladder: TypeLadder): PlaceholderFonts => ({
  "4x6": ladder.small.font,
  "5x7": ladder.body.font,
  "6x10": ladder.title.font,
  "9x15": ladder.headline.font,
});

/** A team's score as drawn, or empty when the item has none. */
function scoreText(team: Team): string {
  const { score } = team;
  if (score === undefined || !Number.isFinite(score)) return "";
  return cap(String(Math.max(0, Math.trunc(score))), MAX_SCORE_DIGITS);
}

/** A team's rank and record (`#3 11-0`, `9-3`), and whether it has a rank (drawn yellow). */
function rankRecord(team: Team): { text: string; ranked: boolean } {
  const rank =
    team.rank !== undefined && Number.isInteger(team.rank) && team.rank > 0 && team.rank < 1000
      ? `#${team.rank}`
      : "";
  const record = cap(team.record ?? "", MAX_RECORD).toUpperCase();
  return { text: [rank, record].filter(Boolean).join(" "), ranked: rank !== "" };
}

/**
 * The line as each team sees it, like two rows of a betting board: `line.spread` names the
 * favorite (`BUF -2.5`), so the favorite gets `-2.5` and the other team `+2.5`. Empty for both
 * when the spread doesn't name either team or isn't a number (`EVEN`, a missing line).
 */
export function teamSpreads(game: Pick<Game, "home" | "away" | "line">): Record<Side, string> {
  const none = { away: "", home: "" };
  const match = /^(\S+)\s+([-+]?\d+(?:\.\d+)?)$/.exec(cap(game.line?.spread ?? "", 16).trim());
  if (!match) return none;
  const [, who = "", n = ""] = match;
  const favorite = SIDES.find(
    (side) => game[side].abbreviation.toUpperCase() === who.toUpperCase(),
  );
  const points = Number(n);
  if (!favorite || !Number.isFinite(points)) return none;
  const show = (v: number) => (v > 0 ? `+${v}` : String(v === 0 ? 0 : v));
  const other: Side = favorite === "away" ? "home" : "away";
  return { [favorite]: show(points), [other]: show(-points) } as Record<Side, string>;
}

/** Each team's win chance as `57%`, from `winProb`; empty when there's none. */
export function teamWinChances(game: Pick<Game, "winProb">): Record<Side, string> {
  const p = game.winProb;
  const pct = (v: number | undefined) =>
    v !== undefined && Number.isFinite(v) && v >= 0 && v <= 1 ? `${Math.round(v * 100)}%` : "";
  return { away: pct(p?.away), home: pct(p?.home) };
}

/** Period and clock as one status, e.g. `Q3 4:12`. */
function statusText(game: Game): string {
  return [game.period, game.clock]
    .map((s) =>
      cap(s ?? "", MAX_STATUS)
        .trim()
        .toUpperCase(),
    )
    .filter(Boolean)
    .join(" ");
}

/** `FINAL`; `F/SO` or `F/10` from the final's note; else `F/OT` when it went past regulation. */
function finalText(game: Game): string {
  const note = cap(game.finalNote ?? "", MAX_NOTE)
    .trim()
    .toUpperCase();
  return note ? `F/${note}` : game.overtime === true ? "F/OT" : "FINAL";
}

/** `PPD`, `CANC`: a game not played as scheduled (ADR 0030), or empty. */
const labelText = (game: Game) =>
  cap(game.statusLabel ?? "", MAX_STATUS_LABEL)
    .trim()
    .toUpperCase();

/**
 * The colors of a live game's situation lines: the down and distance (`2ND & 5`) yellow and the
 * yard line (`AT KC 34`) muted, both red in the red zone (#258).
 */
export function situationColors(game: Pick<Game, "redZone">): { detail: Rgb; subDetail: Rgb } {
  return game.redZone === true
    ? { detail: RED, subDetail: RED }
    : { detail: YELLOW, subDetail: DIM };
}

/** How a game's bases and out lights are drawn on each board (#240). */
const DIAMOND = {
  32: {
    bases: BASES.large,
    at: [
      [8, 3],
      [4, 0],
      [0, 3],
    ],
    width: 13,
    out: 3,
    gap: 3,
    outY: 2,
  },
  // The same 5x5 bases on the one-line card (#256): the 3x3 ones' empty rings didn't read.
  16: {
    bases: BASES.large,
    at: [
      [8, 3],
      [4, 0],
      [0, 3],
    ],
    width: 13,
    out: 2,
    gap: 3,
    outY: 3,
  },
} as const;
/** Out lights: three, so the third out between half-innings shows too. */
const OUTS = 3;

/**
 * A live game's bases (a diamond: first on the right, second on top, third on the left; a taken
 * base filled yellow, an empty one outlined muted) and its out lights (white per out, the frame
 * color unlit), from `bases` and `outs` only: any sport that sets them gets them. The paint, with
 * its top-left at (`dx`, `dy`), and its width; none when the item has neither.
 */
function diamondAndOuts(item: Game, rows: CardRows, dx: number, dy: number) {
  const { bases, outs } = item;
  const n =
    outs !== undefined && Number.isFinite(outs)
      ? Math.min(OUTS, Math.max(0, Math.trunc(outs)))
      : undefined;
  if (!bases && n === undefined) return undefined;
  const d = DIAMOND[rows];
  const outsAt = bases ? d.width + d.gap : 0;
  const paint: Paint = (fb, x, y) => {
    if (bases)
      d.at.forEach(([bx, by], i) => {
        const taken = bases[i] === true;
        const base: Sprite = taken ? d.bases.taken : d.bases.empty;
        drawSprite(fb, x + dx + bx, y + dy + by, base, { boardColor: taken ? YELLOW : DIM });
      });
    if (n !== undefined)
      for (let i = 0; i < OUTS; i++)
        fb.fillRect(
          x + dx + outsAt + i * (d.out + 1),
          y + dy + d.outY,
          d.out,
          d.out,
          i < n ? WHITE : FRAME,
        );
  };
  return { paint, width: outsAt + (n === undefined ? 0 : OUTS * (d.out + 1) - 1) };
}

/** A game's start in the board's zone: time like a clock (`4:25P`) and day (`SUN`). */
function startFace(game: Game, timeZone: string | undefined): { time: string; day: string } {
  const start = new Date(game.startTime);
  if (Number.isNaN(start.getTime())) return { time: "", day: "" };
  const f = formattersFor(timeZone, true, false);
  return f ? face(f, false, start) : { time: "", day: "" };
}

/** A step of drawing, with the card's left edge and top passed in. */
type Paint = (fb: Framebuffer, x: number, y: number) => void;

/** A team's logo in its `LOGO`-square box: the real one, centered, else its placeholder disc. */
function teamLogo(item: Game, side: Side, ctx: CardContext, dx: number, dy: number): Paint {
  const team = item[side];
  const fonts = placeholderFonts(ctx.ladder);
  const outline = parseHex(team.alternateColor);
  return (fb, x, y) => {
    const image = team.logo ? ctx.logo?.(item.source, team.logo, LOGO, outline) : null;
    if (image) {
      const ox = Math.floor((LOGO - image.width) / 2);
      const oy = Math.floor((LOGO - image.height) / 2);
      drawImage(fb, x + dx + ox, y + dy + oy, image);
    } else {
      drawBadge(fb, x + dx, y + dy, LOGO, team, fonts);
    }
  };
}

/** A 1-LED rectangle in the frame color, the card's full width and `rows` tall. */
function frame(width: number, rows: number): Paint {
  return (fb, x, y) => {
    fb.fillRect(x, y, width, 1, FRAME);
    fb.fillRect(x, y + rows - 1, width, 1, FRAME);
    fb.fillRect(x, y, 1, rows, FRAME);
    fb.fillRect(x + width - 1, y, 1, rows, FRAME);
  };
}

/** Text in `type` at (`dx`, `dy`) from the card's corner. */
const text =
  (dx: number, dy: number, s: string, type: Type, color: Rgb): Paint =>
  (fb, x, y) => {
    drawType(fb, x + dx, y + dy, s, type, color);
  };

function card(width: number, paints: readonly Paint[], pulses: readonly Pulse[] = []): Card {
  return {
    width,
    draw(fb, x, y = 0) {
      for (const paint of paints) paint(fb, x, y);
    },
    ...(pulses.length > 0 && { pulses }),
  };
}

/**
 * The 32-row matchup (`matchup()` in the mockup): away logo at row 1 and home logo at row 17,
 * inside a frame, then by state:
 * - pre-game: each team's rank and record (Small), spread (Body yellow) and win chance (Body
 *   cyan); start time (Title, row 2), day and network (Small, row 14) and `O/U` total (Body,
 *   row 23);
 * - live: scores in Big, the ball after the team with possession; the red live dot (pulsing on
 *   screen) with period and clock (Body, row 1), then the bases and outs if the item has them, and
 *   the situation (Title yellow, row 11) and its second line (`AT KC 34`, Small muted, row 24),
 *   both red in the red zone (#258);
 * - final: the loser's score muted, an arrow after the winner's; `FINAL`, `F/OT` or the final's
 *   note, `F/SO` (Title);
 * - not played as scheduled, in any state: the label (`PPD`, Title muted, row 11) alone.
 * Columns with nothing to show close up; nothing the item lacks is made up.
 */
function matchupCard(item: Game, ctx: CardContext): Card {
  const { ladder } = ctx;
  const ys = { away: 1, home: 17 } as const;
  const paints: Paint[] = SIDES.map((side) => teamLogo(item, side, ctx, 3, ys[side]));
  const pulses: Pulse[] = [];
  let p = 3 + LOGO + 4;
  const label = labelText(item);
  if (label) {
    // Not played as scheduled: the label, muted, where the score goes; no score or time.
    paints.push(text(p, 11, label, ladder.title, DIM));
    p += measureType(label, ladder.title);
  } else if (item.state === "pre") {
    const records = { away: rankRecord(item.away), home: rankRecord(item.home) };
    const spreads = teamSpreads(item);
    const wins = teamWinChances(item);
    const columns: { width: number; paint: (at: number) => Paint[] }[] = [];
    const recordW = Math.max(...SIDES.map((s) => measureType(records[s].text, ladder.small)));
    if (recordW > 0)
      columns.push({
        width: recordW,
        paint: (at) =>
          SIDES.map((s) =>
            text(at, ys[s] + 4, records[s].text, ladder.small, records[s].ranked ? YELLOW : DIM),
          ),
      });
    const spreadW = Math.max(...SIDES.map((s) => measureType(spreads[s], ladder.body)));
    if (spreadW > 0)
      columns.push({
        // The mockup's minimum, so `+2.5` and `-14.5` line up across a channel.
        width: Math.max(spreadW, 20),
        paint: (at) => SIDES.map((s) => text(at, ys[s] + 3, spreads[s], ladder.body, YELLOW)),
      });
    const winW = Math.max(...SIDES.map((s) => measureType(wins[s], ladder.body)));
    if (winW > 0)
      columns.push({
        width: winW,
        paint: (at) => SIDES.map((s) => text(at, ys[s] + 3, wins[s], ladder.body, CYAN)),
      });
    columns.forEach((column, i) => {
      paints.push(...column.paint(p));
      p += column.width + (i === columns.length - 1 ? 7 : 5);
    });
    const start = startFace(item, ctx.timeZone);
    const { time } = start;
    const tv = cap(item.broadcast ?? "", MAX_BROADCAST)
      .trim()
      .toUpperCase();
    const day = [start.day, tv].filter(Boolean).join(" ");
    const total = item.line?.total;
    // One decimal, as books post them: a float from the source never widens the column.
    const ou =
      total !== undefined && Number.isFinite(total) && Math.abs(total) < 1000
        ? `O/U ${Math.round(total * 10) / 10}`
        : "";
    paints.push(
      text(p, 2, time, ladder.title, WHITE),
      text(p, 14, day, ladder.small, DIM),
      text(p, 23, ou, ladder.body, WHITE),
    );
    p += Math.max(
      measureType(time, ladder.title),
      measureType(day, ladder.small),
      measureType(ou, ladder.body),
    );
  } else {
    const done = item.state === "post";
    const scores = { away: scoreText(item.away), home: scoreText(item.home) };
    const sw = Math.max(...SIDES.map((s) => measureType(scores[s], ladder.big)));
    for (const side of SIDES) {
      const other: Side = side === "away" ? "home" : "away";
      const mine = item[side].score;
      const theirs = item[other].score;
      const decided = done && scores[side] !== "" && scores[other] !== "";
      const lost = decided && (mine ?? 0) < (theirs ?? 0);
      const won = decided && (mine ?? 0) > (theirs ?? 0);
      const s = scores[side];
      paints.push(
        text(p + sw - measureType(s, ladder.big), ys[side], s, ladder.big, lost ? DIM : WHITE),
      );
      const after = p + sw + 2;
      // The ball: only football sets possession so far.
      if (!done && item.possession === side)
        paints.push((fb, x, y) =>
          drawSprite(fb, x + after, y + ys[side] + 5, BALL, { boardColor: BALL_COLOR }),
        );
      if (won)
        paints.push((fb, x, y) =>
          drawSprite(fb, x + after, y + ys[side] + 4, WINNER, { boardColor: WHITE }),
        );
    }
    p += sw + 9;
    if (done) {
      const status = finalText(item);
      paints.push(text(p, 11, status, ladder.title, WHITE));
      p += measureType(status, ladder.title);
    } else {
      const status = statusText(item);
      const detail = cap(item.detail ?? "", MAX_DETAIL).toUpperCase();
      // The situation's second line: `AT KC 34`, `MIA BONUS`, `NYR 5-ON-4`.
      const subDetail = cap(item.subDetail ?? "", MAX_DETAIL).toUpperCase();
      const colors = situationColors(item);
      const at = p;
      paints.push(
        (fb, x, y) => fb.fillRect(x + at, y + 3, 3, 3, RED),
        text(p + 5, 1, status, ladder.body, WHITE),
        text(p, 11, detail, ladder.title, colors.detail),
        text(p, 24, subDetail, ladder.small, colors.subDetail),
      );
      let top = 5 + measureType(status, ladder.body);
      // Baseball: the bases and outs next to the inning.
      const bases = diamondAndOuts(item, 32, top + (status ? 4 : 0), 1);
      if (bases) {
        paints.push((fb, x, y) => bases.paint(fb, x + at, y));
        top += (status ? 4 : 0) + bases.width;
      }
      pulses.push({ x: at, y: 3, width: 3, height: 3 });
      p += Math.max(top, measureType(detail, ladder.title), measureType(subDetail, ladder.small));
    }
  }
  const width = p + 4;
  return card(width, [frame(width, 32), ...paints], pulses);
}

/**
 * The one-line matchup for the 16-row board (`inlineGame()` in the mockup), in a 16-row frame:
 * away logo, `27 - 24` in Title with a muted dash, home logo, then the status: the red live dot
 * with period and clock (Body yellow) and, for baseball, the 5x5 bases and out lights, or
 * `FINAL` / `F/OT` (Body muted). Before the game: away
 * logo, `@`, home logo, start time (Title) and the line (Body yellow); a game not played as
 * scheduled shows its label (Title muted) in place of the time and line.
 */
function inlineGameCard(item: Game, ctx: CardContext): Card {
  const { ladder } = ctx;
  const paints: Paint[] = [teamLogo(item, "away", ctx, 3, 1)];
  const pulses: Pulse[] = [];
  let p = 3 + LOGO + 3;
  const put = (s: string, type: Type, color: Rgb, dy: number, gap: number) => {
    paints.push(text(p, dy, s, type, color));
    p += measureType(s, type) + gap;
  };
  const home = () => {
    paints.push(teamLogo(item, "home", ctx, p, 1));
    p += LOGO + 3;
  };
  const label = labelText(item);
  if (label || item.state === "pre") {
    put("@", ladder.body, DIM, 4, 3);
    home();
    // Not played as scheduled (ADR 0030): the label, muted, in place of the start time and line.
    if (label) put(label, ladder.title, DIM, 3, 0);
    else {
      put(startFace(item, ctx.timeZone).time, ladder.title, WHITE, 3, 4);
      put(cap(item.line?.spread ?? "", MAX_SPREAD).toUpperCase(), ladder.body, YELLOW, 4, 0);
    }
  } else {
    const done = item.state === "post";
    const away = scoreText(item.away);
    const homeScore = scoreText(item.home);
    const decided = done && away !== "" && homeScore !== "";
    const a = item.away.score ?? 0;
    const h = item.home.score ?? 0;
    put(away, ladder.title, decided && a < h ? DIM : WHITE, 3, 2);
    put("-", ladder.body, DIM, 4, 2);
    put(homeScore, ladder.title, decided && h < a ? DIM : WHITE, 3, 3);
    home();
    if (done) put(finalText(item), ladder.body, DIM, 4, 0);
    else {
      const at = p;
      paints.push((fb, x, y) => fb.fillRect(x + at, y + 6, 3, 3, RED));
      pulses.push({ x: at, y: 6, width: 3, height: 3 });
      p += 5;
      const status = statusText(item);
      put(status, ladder.body, YELLOW, 4, 0);
      // The diamond's top with the status text's (row 4), as on the 32-row card.
      const bases = diamondAndOuts(item, 16, p + (status ? 4 : 0), 4);
      if (bases) {
        paints.push(bases.paint);
        p += (status ? 4 : 0) + bases.width;
      }
    }
  }
  const width = p + 4;
  return card(width, [frame(width, 16), ...paints], pulses);
}

/**
 * A game: the two teams in one frame, away over home (docs/design.md, Game). Every sport draws the
 * same way; what differs is only what the item carries.
 */
export const gameCard: CardLayout<"game"> = (item, ctx) =>
  ctx.rows === 16 ? inlineGameCard(item, ctx) : matchupCard(item, ctx);

// ---------- quote ----------

type Quote = ItemOf<"quote">;

const { up: GREEN_UP } = COLORS;
/** A quote's logo box on the standard board (docs/design.md, Logos). */
const QUOTE_LOGO = 24;
/** The rank box: 12 x 15 for one digit, wider for two. */
const RANK_BOX = { width: 12, height: 15 } as const;
/** The longest symbol and coin name drawn (source text, capped). */
const MAX_SYMBOL = 8;
const MAX_NAME = 12;
/** The longest price, market cap and change drawn: no real quote needs more. A number longer
 * than this is left out (`$--` for a price), never cut: a cut number reads as a wrong one. */
const MAX_PRICE = 12;
const MAX_CAP = 7;
const MAX_CHANGE = 8;

/** Number formats by decimals, built once: prices are set on every update. */
const numberFormats = new Map<number, Intl.NumberFormat>();
function grouped(value: number, decimals: number): string {
  let f = numberFormats.get(decimals);
  if (!f) {
    f = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    numberFormats.set(decimals, f);
  }
  return f.format(value);
}

/**
 * A price as the board sets it: `$232.63`, `$3,618.20`; whole dollars from $10,000 (`$97,412`);
 * four places under $1 (`$0.4127`). `$--` for a price that isn't a number or is below zero.
 */
export function quotePrice(price: number): string {
  if (!Number.isFinite(price) || price < 0) return "$--";
  const decimals = price >= 10_000 ? 0 : price >= 1 ? 2 : 4;
  const text = `$${grouped(price, decimals)}`;
  return text.length <= MAX_PRICE ? text : "$--";
}

const CAP_UNITS = [
  [1e12, "T"],
  [1e9, "B"],
  [1e6, "M"],
  [1e3, "K"],
] as const;

/** A market cap in three figures, `$3.61T`, `$812B`, `$45.2B`; empty when there's none. */
export function marketCapText(marketCap: number | undefined): string {
  if (marketCap === undefined || !Number.isFinite(marketCap) || marketCap <= 0) return "";
  const three = (n: number) => n.toFixed(n >= 99.95 ? 0 : n >= 9.995 ? 1 : 2);
  // A cap that rounds up to the next unit takes it: `$1.00T`, never `$1000B`.
  const unit = CAP_UNITS.find(([size]) => marketCap >= size * 0.9995);
  if (!unit) return `$${Math.round(marketCap)}`;
  const text = `$${three(marketCap / unit[0])}${unit[1]}`;
  return text.length <= MAX_CAP ? text : "";
}

/**
 * The change in percent without its sign, `1.73%`, and which way it went. A move that rounds to
 * nothing is `flat`: no arrow. Empty for a change that isn't a number.
 */
export function changeText(changePct: number): { text: string; way: "up" | "down" | "flat" } {
  if (!Number.isFinite(changePct)) return { text: "", way: "flat" };
  const text = `${Math.abs(changePct).toFixed(2)}%`;
  if (text.length > MAX_CHANGE) return { text: "", way: "flat" };
  const way = text === "0.00%" ? "flat" : changePct > 0 ? "up" : "down";
  return { text, way };
}

/** The rank in the box: a watchlist position from 1 to 99, else none. */
function rankText(item: Quote): string {
  const { rank } = item;
  if (item.crypto === true || rank === undefined) return "";
  return Number.isInteger(rank) && rank > 0 && rank < 100 ? String(rank) : "";
}

/**
 * A quote's logo in its `size`-square box: a logo URL's art, centered, else the lettermark tile.
 * Only http(s) URLs are asked for; a logo key (`aapl`) gets the tile until keys map to URLs (#216).
 */
function quoteLogo(item: Quote, ctx: CardContext, size: number, dx: number, dy: number): Paint {
  const url = item.logo && /^https?:\/\//i.test(item.logo) ? item.logo : undefined;
  const fonts = placeholderFonts(ctx.ladder);
  const symbol = cap(item.symbol, MAX_SYMBOL);
  return (fb, x, y) => {
    const image = url ? ctx.logo?.(item.source, url, size) : null;
    if (image) {
      const ox = Math.floor((size - image.width) / 2);
      const oy = Math.floor((size - image.height) / 2);
      drawImage(fb, x + dx + ox, y + dy + oy, image);
    } else {
      drawTile(fb, x + dx, y + dy, size, { symbol }, fonts);
    }
  };
}

/** The change arrow at (`dx`, `dy`), in its sprite's green or red. */
const arrow =
  (way: "up" | "down", dx: number, dy: number): Paint =>
  (fb, x, y) =>
    drawSprite(fb, x + dx, y + dy, ARROWS[way]);

const wayColor = (way: "up" | "down" | "flat") =>
  way === "up" ? GREEN_UP : way === "down" ? RED : DIM;

/**
 * The 32-row stock card (`stockCard()` in the mockup): the rank box (rows 9 to 23) when the item
 * has a rank, the 24x24 logo (row 4), then `$SYMBOL` in Title white with the market cap in Body
 * yellow (row 1), the arrow and change in Body green / red (row 10), and the price at row 17 in Big
 * cyan with its small `$`. A coin (`crypto`) has no rank box, its name in Small muted after the
 * symbol, and `24H` after the change. Nothing the item lacks is made up: no cap leaves its space
 * empty; no move draws no arrow.
 */
function stockCard(item: Quote, ctx: CardContext): Card {
  const { ladder } = ctx;
  const paints: Paint[] = [];
  let p = PAD;
  const rank = rankText(item);
  if (rank) {
    const w = Math.max(RANK_BOX.width, measureType(rank, ladder.title) + 5);
    const at = p;
    paints.push(
      (fb, x, y) => {
        fb.fillRect(x + at, y + 9, w, 1, WHITE);
        fb.fillRect(x + at, y + 9 + RANK_BOX.height - 1, w, 1, WHITE);
        fb.fillRect(x + at, y + 9, 1, RANK_BOX.height, WHITE);
        fb.fillRect(x + at + w - 1, y + 9, 1, RANK_BOX.height, WHITE);
      },
      text(at + 3, 12, rank, ladder.title, WHITE),
    );
    p += w + 4;
  }
  paints.push(quoteLogo(item, ctx, QUOTE_LOGO, p, 4));
  p += QUOTE_LOGO + 4;

  const symbol = `$${cap(item.symbol, MAX_SYMBOL).toUpperCase()}`;
  paints.push(text(p, 1, symbol, ladder.title, WHITE));
  let top = measureType(symbol, ladder.title);
  const marketCap = marketCapText(item.marketCap);
  if (marketCap) {
    paints.push(text(p + top + 4, 3, marketCap, ladder.body, YELLOW));
    top += 4 + measureType(marketCap, ladder.body);
  }
  const crypto = item.crypto === true;
  const name = crypto ? cap(item.name ?? "", MAX_NAME).toUpperCase() : "";
  if (name) {
    paints.push(text(p + top + 4, 4, name, ladder.small, DIM));
    top += 4 + measureType(name, ladder.small);
  }

  const change = changeText(item.changePct);
  let middle = 0;
  if (change.way !== "flat") {
    paints.push(arrow(change.way, p, 12));
    middle = 7;
  }
  paints.push(text(p + middle, 10, change.text, ladder.body, wayColor(change.way)));
  middle += measureType(change.text, ladder.body);
  if (crypto && change.text) {
    paints.push(text(p + middle + 3, 11, "24H", ladder.small, DIM));
    middle += 3 + measureType("24H", ladder.small);
  }

  const price = quotePrice(item.price);
  const at = p;
  paints.push((fb, x, y) => {
    drawPrice(fb, x + at, y + 17, price, ladder, CYAN);
  });
  const priceW = measurePrice(price, ladder);
  const flash: Flash = { x: p, y: 17, width: priceW, height: ladder.big.rows, value: price };
  return {
    ...card(p + Math.max(top, middle, priceW) + PAD, paints),
    flashes: [flash],
  };
}

/**
 * The one-line quote for the 16-row board (`inlineItem()` in the mockup): the 14x14 logo, the
 * symbol in Title, the price in plain 6x10 cyan, then the arrow and the change in Body green / red.
 * Coins the same: there's no room for the name.
 */
function inlineQuoteCard(item: Quote, ctx: CardContext): Card {
  const { ladder } = ctx;
  // The mockup sets the price in 6x10 without the bold, so the symbol leads.
  const plain: Type = { ...ladder.title, style: {} };
  const paints: Paint[] = [quoteLogo(item, ctx, LOGO, PAD, 1)];
  let p = PAD + LOGO + 3;
  const put = (s: string, type: Type, color: Rgb, dy: number) => {
    paints.push(text(p, dy, s, type, color));
    const w = measureType(s, type);
    p += w + INLINE_GAP;
    return w;
  };
  put(cap(item.symbol, MAX_SYMBOL).toUpperCase(), ladder.title, WHITE, 3);
  const price = quotePrice(item.price);
  const at = p;
  const priceW = put(price, plain, CYAN, 3);
  const change = changeText(item.changePct);
  if (change.way !== "flat") {
    paints.push(arrow(change.way, p, 6));
    p += 7;
  }
  // No change to show: the card ends after the price.
  if (change.text) put(change.text, ladder.body, wayColor(change.way), 4);
  return {
    ...card(p + PAD, paints),
    flashes: [{ x: at, y: 3, width: priceW, height: plain.rows, value: price }],
  };
}

/** A stock, index or coin (docs/design.md, Stock and Crypto). */
export const quoteCard: CardLayout<"quote"> = (item, ctx) =>
  ctx.rows === 16 ? inlineQuoteCard(item, ctx) : stockCard(item, ctx);

// ---------- dispatch ----------

/** The layout for each kind that has a card so far. */
const LAYOUTS: { readonly [K in Kind]?: CardLayout<K> } = {
  clock: clockCard,
  headline: headlineCard,
  game: gameCard,
  quote: quoteCard,
};

/**
 * `item` laid out as a card, by its kind only (ADR 0004), or `undefined` for a kind with no card
 * yet or one this version doesn't know (spec: unknown kinds never crash).
 */
export function layoutCard(item: TickerItem, ctx: CardContext): Card | undefined {
  if (!Object.hasOwn(LAYOUTS, item.kind)) return undefined;
  const layout = LAYOUTS[item.kind] as CardLayout<Kind> | undefined;
  return layout?.(item as ItemOf<Kind>, ctx);
}
