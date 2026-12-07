import { HttpError } from "@openticker/plugin-sdk";
import { MIN_GAP_MS, PASS_MS, type StocksConfig, spread } from "@openticker/plugin-sdk/stocks";
import { fakeContext } from "@openticker/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import aapl from "../../../fixtures/yahoo-stocks/aapl-closed-2026-12-06.json" with { type: "json" };
import amzn from "../../../fixtures/yahoo-stocks/amzn-closed-2026-12-06.json" with { type: "json" };
import btc from "../../../fixtures/yahoo-stocks/btc-usd-2026-12-06.json" with { type: "json" };
import doge from "../../../fixtures/yahoo-stocks/doge-usd-2026-12-06.json" with { type: "json" };
import eth from "../../../fixtures/yahoo-stocks/eth-usd-2026-12-06.json" with { type: "json" };
import googl from "../../../fixtures/yahoo-stocks/googl-closed-2026-12-06.json" with {
  type: "json",
};
import msft from "../../../fixtures/yahoo-stocks/msft-closed-2026-12-06.json" with { type: "json" };
import nvda from "../../../fixtures/yahoo-stocks/nvda-closed-2026-12-06.json" with { type: "json" };
import sol from "../../../fixtures/yahoo-stocks/sol-usd-2026-12-06.json" with { type: "json" };
import spy from "../../../fixtures/yahoo-stocks/spy-closed-2026-12-06.json" with { type: "json" };
import tsla from "../../../fixtures/yahoo-stocks/tsla-closed-2026-12-06.json" with { type: "json" };
import xrp from "../../../fixtures/yahoo-stocks/xrp-usd-2026-12-06.json" with { type: "json" };
import manifest from "../plugin.json" with { type: "json" };
import stocks from "./index";
import { chartUrl } from "./yahoo";

const NOW = Date.UTC(2026, 11, 6, 23, 26);
const DEFAULT = manifest.configSchema.default as StocksConfig;
/** The recorded responses for the default watchlists, by the symbol asked for. */
const RECORDED: Record<string, unknown> = {
  SPY: spy,
  AAPL: aapl,
  NVDA: nvda,
  MSFT: msft,
  AMZN: amzn,
  GOOGL: googl,
  TSLA: tsla,
  "BTC-USD": btc,
  "ETH-USD": eth,
  "SOL-USD": sol,
  "XRP-USD": xrp,
  "DOGE-USD": doge,
};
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

  it("reads the default watchlists, one chart each, stocks then coins, as two channels", async () => {
    expect(DEFAULT).toEqual({
      symbols: ["SPY", "AAPL", "NVDA", "MSFT", "AMZN", "GOOGL", "TSLA"],
      coins: ["BTC-USD", "ETH-USD", "SOL-USD", "XRP-USD", "DOGE-USD"],
    });
    const all = [...DEFAULT.symbols, ...(DEFAULT.coins ?? [])];
    const ctx = fakeContext({
      responses: Object.fromEntries(all.map((symbol) => [chartUrl(symbol), RECORDED[symbol]])),
      now: NOW,
    });
    const { items, nextRefreshMs } = await stocks.fetch(ctx, DEFAULT);
    expect(ctx.requests.map((r) => r.url)).toEqual(all.map(chartUrl));
    for (const request of ctx.requests) {
      expect(request.as).toBe("json");
      expect(host(request.url)).toBe("query1.finance.yahoo.com");
      expect(request.url).not.toContain("/v7/");
    }
    const quotes = items.flatMap((item) => (item.kind === "quote" ? [item] : []));
    expect(quotes.map((q) => [q.group, q.symbol, q.rank])).toEqual([
      ["STOCKS", "SPY", 1],
      ["STOCKS", "AAPL", 2],
      ["STOCKS", "NVDA", 3],
      ["STOCKS", "MSFT", 4],
      ["STOCKS", "AMZN", 5],
      ["STOCKS", "GOOGL", 6],
      ["STOCKS", "TSLA", 7],
      ["CRYPTO", "BTC", 1],
      ["CRYPTO", "ETH", 2],
      ["CRYPTO", "SOL", 3],
      ["CRYPTO", "XRP", 4],
      ["CRYPTO", "DOGE", 5],
    ]);
    expect(quotes[1]).toEqual({
      id: "quote:AAPL",
      source: "yahoo-stocks",
      updatedAt: NOW,
      group: "STOCKS",
      url: "https://finance.yahoo.com/quote/AAPL",
      kind: "quote",
      symbol: "AAPL",
      price: 345.87,
      change: -0.98,
      changePct: -0.28,
      marketState: "closed",
      name: "Apple Inc.",
      logo: "https://cdn.jsdelivr.net/npm/us-stock-logos/dist/png/AAPL.png",
      rank: 2,
    });
    expect(quotes[0]).toMatchObject({ price: 728.08, change: -11.1 });
    expect(quotes[7]).toMatchObject({
      id: "quote:BTC-USD",
      url: "https://finance.yahoo.com/quote/BTC-USD",
      name: "Bitcoin",
      marketState: "open",
      crypto: true,
      change: 3261.02,
      changePct: 7.58,
      logo: "https://cdn.jsdelivr.net/gh/nvstly/icons/crypto_icons/BTC.png",
    });
    for (const q of quotes) expect(q.crypto === true, q.symbol).toBe(q.group === "CRYPTO");
    // Every logo is an https URL on a host plugin.json declares, so the core will fetch it.
    for (const q of quotes) expect(manifest.hosts).toContain(host(q.logo ?? ""));
    // Sunday evening in New York: the stocks are closed, but the coins are read at the open pace,
    // each every 30 s, a few a refresh.
    expect(nextRefreshMs).toBe(spread(DEFAULT.coins?.length ?? 0, PASS_MS.open).everyMs);
  });

  it("labels both groups in plugin.json, as docs/design.md colors them", () => {
    expect(manifest.channel.groups).toEqual([
      { group: "STOCKS", label: "STOCKS", short: "MKT", color: "#28E65A" },
      { group: "CRYPTO", label: "CRYPTO", short: "CRY", color: "#F7931A" },
    ]);
  });

  it("plays a coin listed with the stocks on CRYPTO, and skips a channel with no symbols", async () => {
    const ctx = fakeContext({
      responses: { [chartUrl("AAPL")]: aapl, [chartUrl("BTC-USD")]: btc },
      now: NOW,
    });
    const mixed = await stocks.fetch(ctx, { symbols: ["BTC-USD", "AAPL"] });
    expect(mixed.items.map((i) => [i.group, i.kind === "quote" ? i.symbol : ""])).toEqual([
      ["STOCKS", "AAPL"],
      ["CRYPTO", "BTC"],
    ]);
    const onlyStocks = await stocks.fetch(
      fakeContext({ responses: { [chartUrl("AAPL")]: aapl }, now: NOW }),
      {
        symbols: ["AAPL"],
        coins: [],
      },
    );
    expect(new Set(onlyStocks.items.map((i) => i.group))).toEqual(new Set(["STOCKS"]));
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
