// The headlines plugin: RSS and Atom feeds, parsed by the core (ctx.http.getFeed, ADR 0022), mixed
// round-robin and deduped into headline items. Hosts and refresh intervals are in plugin.json.
import { defineSource, HttpError } from "@openticker/plugin-sdk";
import {
  CATEGORIES,
  type Category,
  type FeedConfig,
  type FeedResult,
  normalize,
} from "./normalize";

export interface HeadlinesConfig {
  readonly feeds: readonly FeedConfig[];
  /** Stories older than this many hours are dropped; 12 by default. */
  readonly maxAgeHours?: number;
  /** The most headlines shown; 40 by default. */
  readonly maxItems?: number;
}

/** The longest source tag shown. */
export const MAX_TAG = 10;
/** The most feeds read per refresh (the core allows 32 requests per fetch). */
export const MAX_FEEDS = 20;

const HOUR = 3_600_000;

/** The usable feeds in `config`: a tag, an http(s) URL, and a known category or none. */
function feedsOf(config: HeadlinesConfig | null | undefined): FeedConfig[] {
  const feeds = Array.isArray(config?.feeds) ? config.feeds : [];
  return feeds
    .flatMap((feed): FeedConfig[] => {
      if (typeof feed?.url !== "string" || !/^https?:\/\//i.test(feed.url)) return [];
      const tag = Array.from(
        String(feed.tag ?? "")
          .trim()
          .toUpperCase(),
      )
        .slice(0, MAX_TAG)
        .join("");
      if (!tag) return [];
      const category = CATEGORIES.includes(feed.category as Category) ? feed.category : undefined;
      return [{ tag, url: feed.url, ...(category && { category }) }];
    })
    .slice(0, MAX_FEEDS);
}

const numberIn = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;

export default defineSource<HeadlinesConfig>({
  id: "rss-headlines",
  async fetch(ctx, config) {
    const feeds = feedsOf(config);
    if (feeds.length === 0) return { items: [] };
    const settled = await Promise.allSettled(feeds.map((feed) => ctx.http.getFeed(feed.url)));
    const results: FeedResult[] = settled.map((outcome, i) => {
      const feed = feeds[i] as FeedConfig;
      if (outcome.status === "fulfilled") return { feed, parsed: outcome.value };
      const reason = outcome.reason;
      ctx.log.warn(`${feed.tag}: ${reason instanceof HttpError ? reason.kind : "failed"}`);
      return { feed, parsed: null };
    });
    // Every feed failed: fail the refresh, so the core backs off and keeps the last items.
    if (results.every((r) => r.parsed === null)) {
      const first = settled.find((s) => s.status === "rejected");
      throw first?.reason ?? new HttpError("network", "no feed could be read");
    }
    return {
      items: normalize(results, {
        now: ctx.now(),
        maxAgeMs: numberIn(config?.maxAgeHours, 1, 168, 12) * HOUR,
        maxItems: Math.round(numberIn(config?.maxItems, 1, 200, 40)),
      }),
    };
  },
});
