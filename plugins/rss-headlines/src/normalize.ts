// Pure: parsed feeds in, headline items out. The core has already turned each feed into plain-text
// entries with http(s) links (ADR 0022); this mixes, dedupes and ages them (docs/data-sources.md,
// "Mixing and dedupe").
import type { Feed, TickerItem } from "@openticker/plugin-sdk";

type Headline = Extract<TickerItem, { kind: "headline" }>;
export type Category = NonNullable<Headline["category"]>;

/** The categories a feed can set (`unknown` is only for reading newer items). */
export const CATEGORIES: readonly Category[] = [
  "top",
  "world",
  "us",
  "politics",
  "business",
  "tech",
  "sports",
];

export interface FeedConfig {
  /** The short source tag shown before each headline ("AP", "BBC"). */
  readonly tag: string;
  readonly url: string;
  readonly category?: Category;
}

/** One feed's outcome: its parsed entries, or `null` if it failed. */
export interface FeedResult {
  readonly feed: FeedConfig;
  readonly parsed: Feed | null;
}

export interface Options {
  readonly now: number;
  /** Stories older than this are dropped; undated ones are kept. */
  readonly maxAgeMs: number;
  readonly maxItems: number;
}

/** The longest headline kept; the board fits far less, and the core caps strings at 512. */
export const MAX_TITLE = 300;

/** Near-identical titles: more than 80% of the longer title's words are shared. */
const SAME_STORY = 0.8;

const words = (title: string): Set<string> =>
  new Set(
    title
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 0),
  );

/** Whether two titles are the same story told twice (data-sources.md: over 80% overlap). */
export function similar(a: string, b: string): boolean {
  return overlap(words(a), words(b)) > SAME_STORY;
}

function overlap(a: Set<string>, b: Set<string>): number {
  const size = Math.max(a.size, b.size);
  if (size === 0) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared / size;
}

/** A story's age as the board shows it: `12M`, `3H`, `2D`. */
export function ageText(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes}M`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours}H` : `${Math.floor(hours / 24)}D`;
}

/** Plugins get no `URL` (ES2022 only): the core has already checked each URL. */
const isGoogleNews = (url: string) => /^https:\/\/news\.google\.com(?:[/:?#]|$)/i.test(url);

const isHttp = (url: string | undefined): url is string =>
  url !== undefined && /^https?:\/\/[^/?#\s]/i.test(url);

/** Google News appends the outlet to every title ("… - AP News"); the source tag says it. */
const withoutPublisher = (title: string) => title.replace(/ - [^-]{1,60}$/u, "").trim() || title;

/**
 * Headline items from `results`: entries within the age limit, mixed round-robin in feed order,
 * each story once (the first feed carrying it wins), at most `maxItems`.
 */
export function normalize(results: readonly FeedResult[], options: Options): TickerItem[] {
  const queues = results.map(({ feed, parsed }) => {
    const google = isGoogleNews(feed.url);
    return (parsed?.entries ?? [])
      .filter((e) => e.published === undefined || options.now - e.published <= options.maxAgeMs)
      .map((entry): Headline => {
        const title = Array.from(google ? withoutPublisher(entry.title) : entry.title)
          .slice(0, MAX_TITLE)
          .join("");
        return {
          id: `rss-headlines:${feed.tag}:${entry.id}`,
          source: "rss-headlines",
          updatedAt: options.now,
          kind: "headline",
          feed: feed.tag,
          title,
          ...(entry.published !== undefined && { age: ageText(options.now - entry.published) }),
          ...(feed.category && { category: feed.category }),
          ...(isHttp(entry.link) && { url: entry.link }),
        };
      });
  });

  const items: Headline[] = [];
  const seen: Set<string>[] = [];
  for (let round = 0; items.length < options.maxItems; round++) {
    let any = false;
    for (const queue of queues) {
      const item = queue[round];
      if (!item) continue;
      any = true;
      const these = words(item.title);
      if (seen.some((other) => overlap(these, other) > SAME_STORY)) continue;
      seen.push(these);
      items.push(item);
      if (items.length === options.maxItems) break;
    }
    if (!any) break;
  }
  return items;
}
