# fixtures/yahoo-stocks

Saved real responses for `plugins/yahoo-stocks`, one file per case, named `<case>-<yyyy-mm-dd>.<ext>`. Record with `pnpm fixtures:record yahoo-stocks`; never edit a response by hand except to remove personal data. Keep old shapes when a source changes (`fix-source-adapter` skill).

Every file is one v8 chart response (`query1.finance.yahoo.com/v8/finance/chart/{symbol}?range=1d&interval=1d`), recorded Sunday 2026-12-06 around 23:26 UTC, so every stock, ETF and index is closed (its last session Friday 2026-12-04) and every coin is live. None has a market cap (#270). Open, pre-market and after-hours stock responses are #269: record them on a weekday.

| File | Case | Status | Recorded |
| --- | --- | --- | --- |
| `aapl-closed-2026-12-06.json` | `AAPL`, equity, closed (Sunday) | 200 | 2026-12-06 |
| `amzn-closed-2026-12-06.json` | `AMZN`, equity, closed (Sunday) | 200 | 2026-12-06 |
| `btc-usd-2026-12-06.json` | `BTC-USD`, cryptocurrency, open (crypto trades all weekend) | 200 | 2026-12-06 |
| `dia-closed-2026-12-06.json` | `DIA`, etf, closed (Sunday) | 200 | 2026-12-06 |
| `dji-index-closed-2026-12-06.json` | `^DJI`, index, closed (Sunday) | 200 | 2026-12-06 |
| `doge-usd-2026-12-06.json` | `DOGE-USD`, cryptocurrency, open (crypto trades all weekend) | 200 | 2026-12-06 |
| `eth-usd-2026-12-06.json` | `ETH-USD`, cryptocurrency, open (crypto trades all weekend) | 200 | 2026-12-06 |
| `googl-closed-2026-12-06.json` | `GOOGL`, equity, closed (Sunday) | 200 | 2026-12-06 |
| `gspc-index-closed-2026-12-06.json` | `^GSPC`, index, closed (Sunday) | 200 | 2026-12-06 |
| `ixic-index-closed-2026-12-06.json` | `^IXIC`, index, closed (Sunday) | 200 | 2026-12-06 |
| `msft-closed-2026-12-06.json` | `MSFT`, equity, closed (Sunday) | 200 | 2026-12-06 |
| `nvda-closed-2026-12-06.json` | `NVDA`, equity, closed (Sunday) | 200 | 2026-12-06 |
| `qqq-closed-2026-12-06.json` | `QQQ`, etf, closed (Sunday) | 200 | 2026-12-06 |
| `sol-usd-2026-12-06.json` | `SOL-USD`, cryptocurrency, open (crypto trades all weekend) | 200 | 2026-12-06 |
| `spy-closed-2026-12-06.json` | `SPY`, etf, closed (Sunday) | 200 | 2026-12-06 |
| `tsla-closed-2026-12-06.json` | `TSLA`, equity, closed (Sunday) | 200 | 2026-12-06 |
| `unknown-symbol-2026-12-06.json` | Unknown symbol `ZZZZZQX`: `chart.error` "Not Found", no result | 404 | 2026-12-06 |
| `xrp-usd-2026-12-06.json` | `XRP-USD`, cryptocurrency, open (crypto trades all weekend) | 200 | 2026-12-06 |
