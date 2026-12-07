# plugins/yahoo-stocks

Module: stocks (default). Built in: Phase 7.

**Source:** Yahoo Finance's v8 chart endpoint: `query1.finance.yahoo.com/v8/finance/chart/{symbol}?range=1d&interval=1d`, one request per symbol. Unofficial and unsupported, free, no key. The v7 quote endpoint needs a cookie and crumb and is never used. `src/yahoo.ts` only builds the URL and returns raw JSON; every field is read in `src/normalize.ts`, which turns anything missing or odd into a dropped field or no quote, never a throw.

**Config:** `symbols`: the stocks, ETFs and indexes (`^GSPC`, `^DJI`, `^IXIC`) in the order they play, Yahoo's symbols; `coins`: the coins (`BTC-USD`), the same way. At most 20 in all, `symbols` first (the first refresh reads them all, at 1 request a second, inside the core's 30 s fetch timeout). Default: `SPY AAPL NVDA MSFT AMZN GOOGL TSLA` and `BTC-USD ETH-USD SOL-USD XRP-USD DOGE-USD`.

**Channels:** two groups (ADR 0032), labelled in `plugin.json`: STOCKS (`MKT`, green) and CRYPTO (`CRY`, `#F7931A`). A quote's group is its asset class, so a coin listed in `symbols` still plays on CRYPTO. A channel with no quotes isn't played.

**Produces:** one `quote` item per symbol Yahoo knows, id `quote:{SYMBOL}` (the symbol asked for), `group` `STOCKS` or `CRYPTO`: the stocks, then the coins, each in watchlist order with `rank` its position on its channel, `url` its page on `finance.yahoo.com`. Built by `defineQuoteSource()` in `@openticker/plugin-sdk/stocks`, which every stocks provider shares; this plugin is only the `QuoteProvider`. From `chart.result[0].meta`:

- `price`: `regularMarketPrice`. Previous close: `chartPreviousClose` (with a one-day range, the last session's close), else `previousClose`. `change` and `changePct` are computed from those two, the change rounded to Yahoo's `priceHint` decimals and the percent to 2.
- `name`: `longName`, else `shortName`, plain text, one line, 40 characters at most; a coin's without its currency (`Bitcoin`, not `Bitcoin USD`).
- **Coins** (`instrumentType` `CRYPTOCURRENCY`, #275): `crypto: true`, and `symbol` the base coin the board shows (`BTC-USD` → `BTC`); the request, id and page still use `BTC-USD`.
- `marketState`: `pre`, `open` or `after` when the time falls in `currentTradingPeriod`'s pre, regular or post window, else `closed`; a coin (`instrumentType` `CRYPTOCURRENCY`) is always `open`. Yahoo's periods know the exchange's holidays, so the item's state is Yahoo's; the SDK's US calendar only paces the reads.
- **Coins:** Yahoo's day for a coin starts at 00:00 UTC, and `chartPreviousClose` is that day's open, so a coin's change is **since midnight UTC**, not over 24 hours (#271).
- `marketCap`: never filled. The v8 meta has no market cap (#270).
- `logo`: a full URL by `instrumentType` (`docs/logos.md`, #216). `EQUITY` and `ETF`: `cdn.jsdelivr.net/npm/us-stock-logos/dist/png/<SYMBOL>.png`, the symbol's case kept, a share class with a dash (`BRK.B` → `BRK-B`). `CRYPTOCURRENCY`: `cdn.jsdelivr.net/gh/nvstly/icons/crypto_icons/<COIN>.png` (`BTC-USD` → `BTC`). Indexes, futures and anything else: none (our pixel art or the lettermark). A symbol in neither set (SPY, QQQ, DIA today) gets a URL that fails, and the core draws the lettermark tile.

An unknown symbol (Yahoo's 404, `chart.error` "Not Found") is dropped with a warning and not asked for again until its turn comes round; a 200 with no usable meta counts as a failed read.

**Refresh:** one chart request per symbol, spread across the interval (`spread()` in the SDK): each refresh reads the next few symbols in turn, at least 15 s apart (`minRefreshMs`), and returns every symbol's latest quote, so each symbol is read once per pass. A pass is 30 s while the US market is open (a refresh every 15 s), 2 min pre-market and after-hours, 30 min closed, from the SDK's US exchange calendar; a symbol whose last quote was trading (a coin, always `open`) keeps its own faster pass, so coins stay live overnight and at weekends. A symbol that fails keeps its last quote; a 429, or a refresh whose reads all fail, fails the refresh so the core backs off. The core keeps Yahoo to 1 request a second and sends the User-Agent.

**Hosts:** `query1.finance.yahoo.com` for quotes, and `cdn.jsdelivr.net` for the logos the core fetches (#212); the plugin itself asks only Yahoo.

**Must not:** call hosts not in `plugin.json`, call the v7 quote endpoint or scrape a page, refresh below its `minRefreshMs`, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/yahoo-stocks/`.
