# plugins/finnhub-stocks

Module: stocks (alternate). Built in: Phase 6.

**Source:** Finnhub `/quote` and WebSocket trades. Free personal-use key, 60 calls a minute, from the keychain.

**Produces:** Same output as `yahoo-stocks`. Used when the user picks it or Yahoo fails.

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/finnhub-stocks/`.
