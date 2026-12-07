# fixtures/yahoo-stocks

Saved real responses for `plugins/yahoo-stocks`, one file per case, named `<case>-<yyyy-mm-dd>.<ext>`. Record with `pnpm fixtures:record yahoo-stocks`; never edit a response by hand except to remove personal data. Keep old shapes when a source changes (`fix-source-adapter` skill).

Every file is one v8 chart response (`query1.finance.yahoo.com/v8/finance/chart/{symbol}?range=1d&interval=1d`). The `-2026-12-06` files were recorded Sunday 2026-12-06 around 23:26 UTC, so every stock, ETF and index is closed (its last session Friday 2026-12-04) and every coin is live. The `-open-2026-12-07` files were recorded Monday 2026-12-07 around 17:35 UTC (12:35 ET), mid-session: `regularMarketTime` is inside `currentTradingPeriod.regular`, and `chartPreviousClose` is still the prior session's official close (Friday's; for most symbols the same as Sunday's `regularMarketPrice`, but not GOOGL: 285.17 against 285.39, its last trade before the close). None has a market cap (#270) or an after-hours price. Pre-market and after-hours responses are still #269.

| File | Case | Status | Recorded |
| --- | --- | --- | --- |
| `aapl-closed-2026-12-06.json` | `AAPL`, equity, closed (Sunday) | 200 | 2026-12-06 |
| `aapl-open-2026-12-07.json` | `AAPL`, equity, open (Monday, 12:35 ET) | 200 | 2026-12-07 |
| `amzn-closed-2026-12-06.json` | `AMZN`, equity, closed (Sunday) | 200 | 2026-12-06 |
| `amzn-open-2026-12-07.json` | `AMZN`, equity, open (Monday, 12:35 ET) | 200 | 2026-12-07 |
| `btc-usd-2026-12-06.json` | `BTC-USD`, cryptocurrency, open (crypto trades all weekend) | 200 | 2026-12-06 |
| `dia-closed-2026-12-06.json` | `DIA`, etf, closed (Sunday) | 200 | 2026-12-06 |
| `dia-open-2026-12-07.json` | `DIA`, etf, open (Monday, 12:35 ET) | 200 | 2026-12-07 |
| `dji-index-closed-2026-12-06.json` | `^DJI`, index, closed (Sunday) | 200 | 2026-12-06 |
| `dji-index-open-2026-12-07.json` | `^DJI`, index, open (Monday, 12:35 ET) | 200 | 2026-12-07 |
| `doge-usd-2026-12-06.json` | `DOGE-USD`, cryptocurrency, open (crypto trades all weekend) | 200 | 2026-12-06 |
| `eth-usd-2026-12-06.json` | `ETH-USD`, cryptocurrency, open (crypto trades all weekend) | 200 | 2026-12-06 |
| `googl-closed-2026-12-06.json` | `GOOGL`, equity, closed (Sunday) | 200 | 2026-12-06 |
| `googl-open-2026-12-07.json` | `GOOGL`, equity, open (Monday, 12:35 ET) | 200 | 2026-12-07 |
| `gspc-index-closed-2026-12-06.json` | `^GSPC`, index, closed (Sunday) | 200 | 2026-12-06 |
| `gspc-index-open-2026-12-07.json` | `^GSPC`, index, open (Monday, 12:35 ET) | 200 | 2026-12-07 |
| `ixic-index-closed-2026-12-06.json` | `^IXIC`, index, closed (Sunday) | 200 | 2026-12-06 |
| `ixic-index-open-2026-12-07.json` | `^IXIC`, index, open (Monday, 12:35 ET) | 200 | 2026-12-07 |
| `msft-closed-2026-12-06.json` | `MSFT`, equity, closed (Sunday) | 200 | 2026-12-06 |
| `msft-open-2026-12-07.json` | `MSFT`, equity, open (Monday, 12:35 ET) | 200 | 2026-12-07 |
| `nvda-closed-2026-12-06.json` | `NVDA`, equity, closed (Sunday) | 200 | 2026-12-06 |
| `nvda-open-2026-12-07.json` | `NVDA`, equity, open (Monday, 12:35 ET) | 200 | 2026-12-07 |
| `qqq-closed-2026-12-06.json` | `QQQ`, etf, closed (Sunday) | 200 | 2026-12-06 |
| `qqq-open-2026-12-07.json` | `QQQ`, etf, open (Monday, 12:35 ET) | 200 | 2026-12-07 |
| `sol-usd-2026-12-06.json` | `SOL-USD`, cryptocurrency, open (crypto trades all weekend) | 200 | 2026-12-06 |
| `spy-closed-2026-12-06.json` | `SPY`, etf, closed (Sunday) | 200 | 2026-12-06 |
| `spy-open-2026-12-07.json` | `SPY`, etf, open (Monday, 12:35 ET) | 200 | 2026-12-07 |
| `tsla-closed-2026-12-06.json` | `TSLA`, equity, closed (Sunday) | 200 | 2026-12-06 |
| `tsla-open-2026-12-07.json` | `TSLA`, equity, open (Monday, 12:35 ET) | 200 | 2026-12-07 |
| `unknown-symbol-2026-12-06.json` | Unknown symbol `ZZZZZQX`: `chart.error` "Not Found", no result | 404 | 2026-12-06 |
| `xrp-usd-2026-12-06.json` | `XRP-USD`, cryptocurrency, open (crypto trades all weekend) | 200 | 2026-12-06 |
