import { HttpError } from "@openticker/plugin-sdk";
import { MIN_GAP_MS, PASS_MS, type StocksConfig } from "@openticker/plugin-sdk/stocks";
import { fakeContext } from "@openticker/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import aapl from "../../../fixtures/yahoo-stocks/aapl-closed-2026-12-06.json" with { type: "json" };
import btc from "../../../fixtures/yahoo-stocks/btc-usd-2026-12-06.json" with { type: "json" };
import nvda from "../../../fixtures/yahoo-stocks/nvda-closed-2026-12-06.json" with { type: "json" };
import spy from "../../../fixtures/yahoo-stocks/spy-closed-2026-12-06.json" with { type: "json" };
import manifest from "../plugin.json" with { type: "json" };
import stocks from "./index";
import { chartUrl } from "./yahoo";

const NOW = Date.UTC(2026, 11, 6, 23, 26);
const DEFAULT = manifest.configSchema.default as StocksConfig;
const host = (url: string) => /^https:\/\/([^/?#]+)\//.exec(url)?.[1];

describe("yahoo-stocks plugin", () => {
  it("matches its plugin.json: Yahoo's chart host and the logo CDN, never faster than 15 s", () => {
    expect(stocks.id).toBe(manifest.id);
    // jsDelivr only for logos, which the core fetches (#212); the plugin itself asks only Yahoo.
    expect(manifest.hosts).toEqual(["query1.finance.yahoo.com", "cdn.jsdelivr.net"]);
    expect(manifest.needsKey).toBe(false);
    expect(manifest.minRefreshMs).toBe(MIN_GAP_MS);
    expect(manifest.refreshMs).toBeGreaterThanOrEqual(manifest.minRefreshMs);
  });

  it("asks the v8 chart endpoint once per symbol, never the v7 quote endpoint", () => {
    expect(chartUrl("AAPL")).toBe(
      "https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=1d&interval=1d",
    );
    expect(chartUrl("^GSPC")).toBe(
      "https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?range=1d&interval=1d",
    );
    expect(() => chartUrl("../v7/finance/quote")).toThrow();
  });

  it("reads the spec's default watchlist, one chart each, and returns it in order", async () => {
    expect(DEFAULT.symbols).toEqual(["SPY", "AAPL", "NVDA", "BTC-USD"]);
    const responses = {
      [chartUrl("SPY")]: spy,
      [chartUrl("AAPL")]: aapl,
      [chartUrl("NVDA")]: nvda,
      [chartUrl("BTC-USD")]: btc,
    };
    const ctx = fakeContext({ responses, now: NOW });
    const { items, nextRefreshMs } = await stocks.fetch(ctx, DEFAULT);
    expect(ctx.requests.map((r) => r.url)).toEqual(DEFAULT.symbols.map(chartUrl));
    for (const request of ctx.requests) {
      expect(request.as).toBe("json");
      expect(host(request.url)).toBe("query1.finance.yahoo.com");
      expect(request.url).not.toContain("/v7/");
    }
    expect(items).toEqual([
      expect.objectContaining({ symbol: "SPY", rank: 1, price: 728.08, change: -11.1 }),
      expect.objectContaining({
        id: "quote:AAPL",
        source: "yahoo-stocks",
        updatedAt: NOW,
        url: "https://finance.yahoo.com/quote/AAPL",
        kind: "quote",
        symbol: "AAPL",
        price: 345.87,
        change: -0.98,
        changePct: -0.28,
        marketState: "closed",
        name: "Apple Inc.",
        rank: 2,
      }),
      expect.objectContaining({ symbol: "NVDA", rank: 3, changePct: -7.81 }),
      expect.objectContaining({ symbol: "BTC-USD", name: "Bitcoin", marketState: "open" }),
    ]);
    expect(items[3]).toMatchObject({ change: 3261.02, changePct: 7.58 });
    // Every logo is an https URL on a host plugin.json declares, so the core will fetch it.
    const logos = items.map((item) => (item.kind === "quote" ? item.logo : undefined));
    expect(logos).toEqual([
      "https://cdn.jsdelivr.net/npm/us-stock-logos/dist/png/SPY.png",
      "https://cdn.jsdelivr.net/npm/us-stock-logos/dist/png/AAPL.png",
      "https://cdn.jsdelivr.net/npm/us-stock-logos/dist/png/NVDA.png",
      "https://cdn.jsdelivr.net/gh/nvstly/icons/crypto_icons/BTC.png",
    ]);
    for (const url of logos) expect(manifest.hosts).toContain(host(url ?? ""));
    // Sunday evening in New York: the stocks are closed, but Bitcoin is read at the open pace.
    expect(nextRefreshMs).toBe(PASS_MS.open);
  });

  it("drops a symbol Yahoo doesn't know (its 404), with a warning", async () => {
    const ctx = fakeContext({
      responses: {
        [chartUrl("AAPL")]: aapl,
        [chartUrl("ZZZZZQX")]: new HttpError("status", "HTTP 404", 404),
      },
      now: NOW,
    });
    const { items } = await stocks.fetch(ctx, { symbols: ["ZZZZZQX", "AAPL"] });
    expect(items.map((i) => (i.kind === "quote" ? i.symbol : ""))).toEqual(["AAPL"]);
    expect(ctx.warnings).toEqual(["ZZZZZQX: no quote"]);
  });

  it("fails a refresh whose only symbol sent a body that isn't a chart, so it's tried again", async () => {
    const ctx = fakeContext({ responses: { [chartUrl("AAPL")]: { chart: {} } }, now: NOW });
    await expect(stocks.fetch(ctx, { symbols: ["AAPL"] })).rejects.toMatchObject({
      kind: "invalid-response",
    });
  });

  it("fails the refresh on a 429 or a 5xx from Yahoo, so the core backs off", async () => {
    for (const error of [
      new HttpError("rate-limited", "slow down", 429),
      new HttpError("status", "HTTP 503", 503),
    ]) {
      const ctx = fakeContext({ responses: { [chartUrl("MSFT")]: error }, now: NOW });
      await expect(stocks.fetch(ctx, { symbols: ["MSFT"] })).rejects.toBe(error);
    }
  });
});
