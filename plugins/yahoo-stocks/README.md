# plugins/yahoo-stocks

Module: stocks (default). Built in: Phase 6.

**Source:** Yahoo Finance chart endpoint `query1.finance.yahoo.com/v8/finance/chart/{symbol}`. Unofficial; the v7 quote endpoint needs a crumb and must not be used.

**Produces:** Price, previous close, change and percent change from `chart.result[0].meta`. One request per symbol, spread across the interval: 15–30 s while the market is open, 2 min pre / after hours, 30 min closed.

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/yahoo-stocks/`.
