# plugins/kalshi-odds

Module: odds (default). Built in: Phase 6.

**Source:** Kalshi public market data: `https://api.elections.kalshi.com/trade-api/v2` — `/series?category=Sports` daily, `/markets?series_ticker=<ticker>&status=open` per refresh. No key.

**Produces:** Win probability = midpoint of `yes_bid` / `yes_ask`, else `last_price`. Matched to ESPN games by league, teams and date with alias tables. 60 s pre-game, 10–15 s live. Read-only: never touches order or portfolio endpoints (ADR 0007).

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/kalshi-odds/`.
