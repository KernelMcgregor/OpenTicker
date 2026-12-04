# plugins/polymarket-odds

Module: odds (alternate). Built in: Phase 6.

**Source:** Polymarket Gamma API `https://gamma-api.polymarket.com` (`/sports`, `/events?series_id=…&closed=false`) and the CLOB market WebSocket for live prices. No key.

**Produces:** Same output and matching as `kalshi-odds`. Stays far below Polymarket's per-IP limits. Read-only (ADR 0007).

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/polymarket-odds/`.
