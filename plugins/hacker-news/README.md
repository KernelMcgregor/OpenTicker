# plugins/hacker-news

Module: headlines (optional). Built in: Phase 4.

**Source:** Hacker News official API: `/v0/topstories.json`, then `/v0/item/{id}.json` for the top 25.

**Produces:** Headline items tagged `HN` with points. Every 10 min.

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/hacker-news/`.
