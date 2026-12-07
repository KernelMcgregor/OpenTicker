import { describe, expect, it } from "vitest";
import aapl from "../../../fixtures/yahoo-stocks/aapl-closed-2026-12-06.json" with { type: "json" };
import aaplOpen from "../../../fixtures/yahoo-stocks/aapl-open-2026-12-07.json" with {
  type: "json",
};
import amzn from "../../../fixtures/yahoo-stocks/amzn-closed-2026-12-06.json" with { type: "json" };
import amznOpen from "../../../fixtures/yahoo-stocks/amzn-open-2026-12-07.json" with {
  type: "json",
};
import btc from "../../../fixtures/yahoo-stocks/btc-usd-2026-12-06.json" with { type: "json" };
import dia from "../../../fixtures/yahoo-stocks/dia-closed-2026-12-06.json" with { type: "json" };
import diaOpen from "../../../fixtures/yahoo-stocks/dia-open-2026-12-07.json" with { type: "json" };
import dji from "../../../fixtures/yahoo-stocks/dji-index-closed-2026-12-06.json" with {
  type: "json",
};
import djiOpen from "../../../fixtures/yahoo-stocks/dji-index-open-2026-12-07.json" with {
  type: "json",
};
import doge from "../../../fixtures/yahoo-stocks/doge-usd-2026-12-06.json" with { type: "json" };
import eth from "../../../fixtures/yahoo-stocks/eth-usd-2026-12-06.json" with { type: "json" };
import googl from "../../../fixtures/yahoo-stocks/googl-closed-2026-12-06.json" with {
  type: "json",
};
import googlOpen from "../../../fixtures/yahoo-stocks/googl-open-2026-12-07.json" with {
  type: "json",
};
import gspc from "../../../fixtures/yahoo-stocks/gspc-index-closed-2026-12-06.json" with {
  type: "json",
};
import gspcOpen from "../../../fixtures/yahoo-stocks/gspc-index-open-2026-12-07.json" with {
  type: "json",
};
import ixic from "../../../fixtures/yahoo-stocks/ixic-index-closed-2026-12-06.json" with {
  type: "json",
};
import ixicOpen from "../../../fixtures/yahoo-stocks/ixic-index-open-2026-12-07.json" with {
  type: "json",
};
import msft from "../../../fixtures/yahoo-stocks/msft-closed-2026-12-06.json" with { type: "json" };
import msftOpen from "../../../fixtures/yahoo-stocks/msft-open-2026-12-07.json" with {
  type: "json",
};
import nvda from "../../../fixtures/yahoo-stocks/nvda-closed-2026-12-06.json" with { type: "json" };
import nvdaOpen from "../../../fixtures/yahoo-stocks/nvda-open-2026-12-07.json" with {
  type: "json",
};
import qqq from "../../../fixtures/yahoo-stocks/qqq-closed-2026-12-06.json" with { type: "json" };
import qqqOpen from "../../../fixtures/yahoo-stocks/qqq-open-2026-12-07.json" with { type: "json" };
import sol from "../../../fixtures/yahoo-stocks/sol-usd-2026-12-06.json" with { type: "json" };
import spy from "../../../fixtures/yahoo-stocks/spy-closed-2026-12-06.json" with { type: "json" };
import spyOpen from "../../../fixtures/yahoo-stocks/spy-open-2026-12-07.json" with { type: "json" };
import tsla from "../../../fixtures/yahoo-stocks/tsla-closed-2026-12-06.json" with { type: "json" };
import tslaOpen from "../../../fixtures/yahoo-stocks/tsla-open-2026-12-07.json" with {
  type: "json",
};
import unknown from "../../../fixtures/yahoo-stocks/unknown-symbol-2026-12-06.json" with {
  type: "json",
};
import xrp from "../../../fixtures/yahoo-stocks/xrp-usd-2026-12-06.json" with { type: "json" };
import { isNotFound, logo, MAX_NAME, normalize } from "./normalize";

/** When they were recorded: Sunday 2026-12-06, 23:26 UTC. US markets closed since Friday. */
const NOW = Date.UTC(2026, 11, 6, 23, 26);

/** Every recorded response, by the symbol asked for. */
const RECORDED = {
  AAPL: aapl,
  NVDA: nvda,
  MSFT: msft,
  AMZN: amzn,
  GOOGL: googl,
  TSLA: tsla,
  SPY: spy,
  QQQ: qqq,
  DIA: dia,
  "^GSPC": gspc,
  "^DJI": dji,
  "^IXIC": ixic,
  "BTC-USD": btc,
  "ETH-USD": eth,
  "SOL-USD": sol,
  "XRP-USD": xrp,
  "DOGE-USD": doge,
};

const STOCK_LOGOS = "https://cdn.jsdelivr.net/npm/us-stock-logos/dist/png";
const COIN_LOGOS = "https://cdn.jsdelivr.net/gh/nvstly/icons/crypto_icons";

/** When the open-market ones were recorded: Monday 2026-12-07, 17:35 UTC (12:35 ET), mid-session. */
const NOW_OPEN = Date.UTC(2026, 11, 7, 17, 36);

/** Every stock, ETF and index recorded during the regular session, by the symbol asked for. */
const RECORDED_OPEN = {
  AAPL: aaplOpen,
  NVDA: nvdaOpen,
  MSFT: msftOpen,
  AMZN: amznOpen,
  GOOGL: googlOpen,
  TSLA: tslaOpen,
  SPY: spyOpen,
  QQQ: qqqOpen,
  DIA: diaOpen,
  "^GSPC": gspcOpen,
  "^DJI": djiOpen,
  "^IXIC": ixicOpen,
};

const meta = (raw: unknown) =>
  (raw as { chart: { result: [{ meta: Record<string, unknown> }] } }).chart.result[0].meta;

/** `raw` with its meta changed by `edit`. */
const edited = (raw: unknown, edit: (meta: Record<string, unknown>) => void) => {
  const copy = JSON.parse(JSON.stringify(raw));
  edit(meta(copy));
  return copy;
};

describe("normalize", () => {
  it("reads price and previous close from every recorded response's meta", () => {
    for (const [symbol, raw] of Object.entries(RECORDED)) {
      const quote = normalize(raw, { symbol, now: NOW });
      expect(quote, symbol).toMatchObject({
        price: meta(raw).regularMarketPrice,
        previousClose: meta(raw).chartPreviousClose,
      });
      expect(quote?.name, symbol).toBeTruthy();
      expect(quote?.url, symbol).toMatch(/^https:\/\/finance\.yahoo\.com\/quote\//);
      // The v8 chart meta has no market cap (#270).
      expect(quote, symbol).not.toHaveProperty("marketCap");
    }
  });

  it("marks every recorded coin crypto, shown as its base coin, and no stock, ETF or index (#275)", () => {
    for (const [symbol, raw] of Object.entries(RECORDED)) {
      const quote = normalize(raw, { symbol, now: NOW });
      if (symbol.endsWith("-USD")) {
        expect(quote, symbol).toMatchObject({ symbol: symbol.slice(0, -4), crypto: true });
        // Still the pair's page: the display symbol is only what the board shows.
        expect(quote?.url, symbol).toBe(`https://finance.yahoo.com/quote/${symbol}`);
      } else {
        expect(quote?.symbol, symbol).toBe(symbol);
        expect(quote, symbol).not.toHaveProperty("crypto");
      }
    }
    // By Yahoo's instrument type, never by the symbol's shape.
    const notACoin = edited(btc, (m) => {
      m.instrumentType = "EQUITY";
    });
    expect(normalize(notACoin, { symbol: "BTC-USD", now: NOW })).toMatchObject({
      symbol: "BTC-USD",
    });
    expect(normalize(notACoin, { symbol: "BTC-USD", now: NOW })).not.toHaveProperty("crypto");
    expect(normalize(btc, { symbol: "BTC", now: NOW })?.symbol).toBe("BTC");
  });

  it("reads a stock on a Sunday as closed", () => {
    expect(normalize(aapl, { symbol: "AAPL", now: NOW })).toEqual({
      symbol: "AAPL",
      price: 345.87,
      previousClose: 346.85,
      marketState: "closed",
      name: "Apple Inc.",
      url: "https://finance.yahoo.com/quote/AAPL",
      decimals: 2,
      logo: `${STOCK_LOGOS}/AAPL.png`,
    });
  });

  it("names indexes and ETFs, and escapes the index caret in the URL", () => {
    expect(normalize(gspc, { symbol: "^GSPC", now: NOW })).toMatchObject({
      name: "S&P 500",
      marketState: "closed",
      url: "https://finance.yahoo.com/quote/%5EGSPC",
    });
    expect(normalize(spy, { symbol: "SPY", now: NOW })?.name).toBe(
      "State Street SPDR S&P 500 ETF Trust",
    );
  });

  it("reads the pre-market, open and after-hours windows of the session", () => {
    const at = (key: "pre" | "regular" | "post", edge: "start" | "end") => {
      const periods = meta(aapl).currentTradingPeriod as Record<string, Record<string, number>>;
      return (periods[key]?.[edge] ?? 0) * 1000;
    };
    const state = (now: number) => normalize(aapl, { symbol: "AAPL", now })?.marketState;
    expect(state(at("pre", "start") - 1000)).toBe("closed");
    expect(state(at("pre", "start"))).toBe("pre");
    expect(state(at("regular", "start"))).toBe("open");
    expect(state(at("regular", "end") - 1000)).toBe("open");
    expect(state(at("post", "start"))).toBe("after");
    expect(state(at("post", "end"))).toBe("closed");
  });

  it("reads a stock, ETF or index during the session as open, against the prior close", () => {
    for (const [symbol, raw] of Object.entries(RECORDED_OPEN)) {
      expect(normalize(raw, { symbol, now: NOW_OPEN }), symbol).toMatchObject({
        symbol,
        price: meta(raw).regularMarketPrice,
        previousClose: meta(raw).chartPreviousClose,
        marketState: "open",
      });
    }
    // While open, chartPreviousClose is still Friday's close, as recorded Sunday. (Not for every
    // symbol: GOOGL's official close differs from its last trade, so this checks AAPL only.)
    expect(normalize(aaplOpen, { symbol: "AAPL", now: NOW_OPEN })).toMatchObject({
      price: 346.42,
      previousClose: meta(aapl).regularMarketPrice,
    });
  });

  it("reads a coin as always open, named without its currency, in its own decimals", () => {
    expect(normalize(btc, { symbol: "BTC-USD", now: NOW })).toEqual({
      symbol: "BTC",
      price: 46280.69,
      // Yahoo's day for a coin starts at 00:00 UTC: this is that day's open, not 24 h ago (#271).
      previousClose: 43019.67,
      marketState: "open",
      name: "Bitcoin",
      url: "https://finance.yahoo.com/quote/BTC-USD",
      decimals: 2,
      logo: `${COIN_LOGOS}/BTC.png`,
      crypto: true,
    });
    expect(normalize(btc, { symbol: "BTC-USD", now: 0 })?.marketState).toBe("open");
    expect(normalize(xrp, { symbol: "XRP-USD", now: NOW })).toMatchObject({
      name: "XRP",
      decimals: 4,
    });
    expect(normalize(doge, { symbol: "DOGE-USD", now: NOW })).toMatchObject({
      name: "Dogecoin",
      price: 0.04888,
      decimals: 5,
    });
  });

  it("has no quote for an unknown symbol, and says it's not found", () => {
    expect(normalize(unknown, { symbol: "ZZZZZQX", now: NOW })).toBeNull();
    expect(isNotFound(unknown)).toBe(true);
    expect(isNotFound(aapl)).toBe(false);
    expect(isNotFound({})).toBe(false);
  });

  it("never throws on missing or odd fields, and needs a price and a previous close", () => {
    for (const raw of [null, 7, "x", [], {}, { chart: {} }, { chart: { result: [] } }]) {
      expect(normalize(raw, { symbol: "AAPL", now: NOW })).toBeNull();
    }
    const odd = [
      (m: Record<string, unknown>) => delete m.regularMarketPrice,
      (m: Record<string, unknown>) => (m.regularMarketPrice = "345.87"),
      (m: Record<string, unknown>) => (m.regularMarketPrice = -1),
      (m: Record<string, unknown>) => (m.regularMarketPrice = Number.NaN),
      (m: Record<string, unknown>) => delete m.chartPreviousClose,
    ];
    for (const edit of odd) {
      expect(normalize(edited(aapl, edit), { symbol: "AAPL", now: NOW })).toBeNull();
    }
    // Missing extras only drop themselves.
    const bare = edited(aapl, (m) => {
      delete m.longName;
      delete m.shortName;
      delete m.priceHint;
      delete m.currentTradingPeriod;
    });
    expect(normalize(bare, { symbol: "AAPL", now: NOW })).toEqual({
      symbol: "AAPL",
      price: 345.87,
      previousClose: 346.85,
      marketState: "closed",
      url: "https://finance.yahoo.com/quote/AAPL",
      logo: `${STOCK_LOGOS}/AAPL.png`,
    });
  });

  it("falls back to the short name and to previousClose", () => {
    const raw = edited(aapl, (m) => {
      delete m.longName;
      delete m.chartPreviousClose;
      m.previousClose = 340;
    });
    expect(normalize(raw, { symbol: "AAPL", now: NOW })).toMatchObject({
      name: "Apple Inc.",
      previousClose: 340,
    });
  });

  it("keeps a hostile name as plain, capped, single-line text", () => {
    const raw = edited(aapl, (m) => {
      m.longName = `<img src=x onerror=alert(1)>\n‮Apple${"A".repeat(10_000)}`;
    });
    const name = normalize(raw, { symbol: "AAPL", now: NOW })?.name ?? "";
    expect(Array.from(name)).toHaveLength(MAX_NAME);
    expect(name.startsWith("<img src=x onerror=alert(1)> Apple")).toBe(true);
    expect(name).not.toMatch(/[\p{Cc}\p{Cf}]/u);
    const blank = edited(aapl, (m) => {
      m.longName = " \n ";
      m.shortName = 42;
    });
    expect(normalize(blank, { symbol: "AAPL", now: NOW })).not.toHaveProperty("name");
  });

  it("ignores a decimals hint that isn't a small whole number", () => {
    for (const hint of [-1, 2.5, 99, "2"]) {
      const raw = edited(aapl, (m) => {
        m.priceHint = hint;
      });
      expect(normalize(raw, { symbol: "AAPL", now: NOW }), String(hint)).not.toHaveProperty(
        "decimals",
      );
    }
  });
});

describe("logo", () => {
  it("gives every recorded stock, ETF and coin a logo URL, and no index one", () => {
    const logos = Object.fromEntries(
      Object.entries(RECORDED).map(([symbol, raw]) => [
        symbol,
        normalize(raw, { symbol, now: NOW })?.logo,
      ]),
    );
    expect(logos).toEqual({
      AAPL: `${STOCK_LOGOS}/AAPL.png`,
      NVDA: `${STOCK_LOGOS}/NVDA.png`,
      MSFT: `${STOCK_LOGOS}/MSFT.png`,
      AMZN: `${STOCK_LOGOS}/AMZN.png`,
      GOOGL: `${STOCK_LOGOS}/GOOGL.png`,
      TSLA: `${STOCK_LOGOS}/TSLA.png`,
      // In neither set today: the fetch fails and the core draws the lettermark tile.
      SPY: `${STOCK_LOGOS}/SPY.png`,
      QQQ: `${STOCK_LOGOS}/QQQ.png`,
      DIA: `${STOCK_LOGOS}/DIA.png`,
      // Indexes get our own pixel art, or the tile (docs/logos.md).
      "^GSPC": undefined,
      "^DJI": undefined,
      "^IXIC": undefined,
      "BTC-USD": `${COIN_LOGOS}/BTC.png`,
      "ETH-USD": `${COIN_LOGOS}/ETH.png`,
      "SOL-USD": `${COIN_LOGOS}/SOL.png`,
      "XRP-USD": `${COIN_LOGOS}/XRP.png`,
      "DOGE-USD": `${COIN_LOGOS}/DOGE.png`,
    });
  });

  it("spells a share class with a dash, as the set does, and keeps the symbol's case", () => {
    expect(logo("BRK-B", "EQUITY")).toBe(`${STOCK_LOGOS}/BRK-B.png`);
    expect(logo("BRK.B", "EQUITY")).toBe(`${STOCK_LOGOS}/BRK-B.png`);
    expect(logo("BF.A", "EQUITY")).toBe(`${STOCK_LOGOS}/BF-A.png`);
    expect(logo("aapl", "EQUITY")).toBe(`${STOCK_LOGOS}/aapl.png`);
  });

  it("maps a coin pair to its base coin", () => {
    expect(logo("BTC-USD", "CRYPTOCURRENCY")).toBe(`${COIN_LOGOS}/BTC.png`);
    expect(logo("ETH-EUR", "CRYPTOCURRENCY")).toBe(`${COIN_LOGOS}/ETH.png`);
    expect(logo("BTC", "CRYPTOCURRENCY")).toBe(`${COIN_LOGOS}/BTC.png`);
  });

  it("has none for indexes, futures, currencies, funds or an unknown type", () => {
    expect(logo("^GSPC", "INDEX")).toBeUndefined();
    expect(logo("ES=F", "FUTURE")).toBeUndefined();
    expect(logo("EURUSD=X", "CURRENCY")).toBeUndefined();
    expect(logo("VFIAX", "MUTUALFUND")).toBeUndefined();
    for (const type of [undefined, null, 7, "", "equity"]) {
      expect(logo("AAPL", type), String(type)).toBeUndefined();
    }
    // A symbol that can't go in a URL path, whatever Yahoo calls it.
    expect(logo("^GSPC", "EQUITY")).toBeUndefined();
    expect(logo("ES=F", "EQUITY")).toBeUndefined();
    expect(logo("A/B", "EQUITY")).toBeUndefined();
    expect(logo("-USD", "CRYPTOCURRENCY")).toBeUndefined();
    // The type decides, not the symbol's shape: an equity named like a pair is looked up whole.
    expect(logo("BTC-USD", "EQUITY")).toBe(`${STOCK_LOGOS}/BTC-USD.png`);
  });

  it("drops the logo when the meta has no instrument type", () => {
    const raw = edited(aapl, (m) => {
      delete m.instrumentType;
    });
    expect(normalize(raw, { symbol: "AAPL", now: NOW })).not.toHaveProperty("logo");
  });
});
