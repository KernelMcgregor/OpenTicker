// Card layout (docs/design.md, Cards and News pages): one layout function per item kind, never per
// source (ADR 0004). Each returns a card's width and a way to draw it, so a channel can measure a
// row of cards before drawing any. Cards draw on whole LEDs with the type ladder and palette; the
// positions are the mockup's (`clockCard()`, `newsPage()`, `inlineItem()` in board-mockup.html).
import type { Framebuffer, Rgb } from "../led/framebuffer";
import { CATEGORY_COLORS, COLORS } from "../led/palette";
import { drawText, measureText } from "../led/text";
import { drawType, measureType, type Type, type TypeLadder } from "../led/type";
import type { HeadlineCategory, TickerItem } from "../types";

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
}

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

function formattersFor(tz: string, hour12: boolean, seconds: boolean) {
  const key = `${tz}|${hour12}|${seconds}`;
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
  const f = formattersFor(item.tz, item.hour12, seconds);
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

/** The page for a headline: TOP stories and unknown or missing categories use the orange tag. */
export function newsPage(item: ItemOf<"headline">): NewsPage {
  const category: HeadlineCategory | undefined = item.category;
  const known = category && category !== "unknown" && category !== "top" ? category : undefined;
  return {
    tag: cap(item.feed, MAX_TAG).toUpperCase(),
    category: category === "top" ? "TOP" : (known?.toUpperCase() ?? ""),
    color: known ? CATEGORY_COLORS[known] : COLORS.sourceTag,
    age: cap(item.age ?? "", MAX_AGE).toUpperCase(),
    title: cap(item.title, MAX_HEADLINE).toUpperCase(),
  };
}

/** How a headline is set: a rung of the ladder, its lines and each line's top row. */
export interface HeadlineFit {
  readonly type: Type;
  readonly lines: readonly string[];
  readonly ys: readonly number[];
}

/** The rungs a headline tries, largest first, with each line's top row (docs/design.md). */
function rungs(rows: CardRows, ladder: TypeLadder): [Type, number[]][] {
  return rows === 32
    ? [
        [ladder.headline, [9]],
        [ladder.title, [4, 18]],
        [ladder.body, [2, 12, 22]],
        [ladder.small, [1, 9, 17, 25]],
      ]
    : [
        [ladder.title, [3]],
        [ladder.body, [0, 8]],
        [ladder.small, [1, 9]],
      ];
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
 * The largest type in which the whole headline fits `max` LEDs: on 32 rows 1 line of Headline,
 * else 2 of Title, 3 of Body, 4 of Small; on 16 rows 1 of Title, 2 of Body, 2 of Small. Still too
 * long, the smallest with `...` at the end.
 */
export function fitHeadline(
  title: string,
  max: number,
  rows: CardRows,
  ladder: TypeLadder,
): HeadlineFit {
  const tries = rungs(rows, ladder);
  for (const [type, ys] of tries) {
    const lines = wrap(title, type, max, ys.length);
    if (lines) return { type, lines, ys };
  }
  const [type, ys] = tries[tries.length - 1] as [Type, number[]];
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
  const block = Math.max(
    measureText(page.tag, tagFont, bold) + 4,
    measureType(page.category, ladder.small) + 1,
    20,
  );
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

// ---------- dispatch ----------

/** The layout for each kind that has a card so far; game (#45) and quote (#52) cards come next. */
const LAYOUTS: { readonly [K in Kind]?: CardLayout<K> } = {
  clock: clockCard,
  headline: headlineCard,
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
