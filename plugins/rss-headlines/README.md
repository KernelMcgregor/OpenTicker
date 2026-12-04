# plugins/rss-headlines

Module: headlines (default). Built in: Phase 4.

**Source:** Any RSS / Atom feed, parsed by the core (`feed-rs`). Defaults: Google News Top, AP (via Google News), NPR, BBC, Politico. Full list and URLs in `docs/data-sources.md`, Headlines sources.

**Produces:** Headline items with a short source tag. Dedupe near-identical titles, round-robin across feeds, drop items older than 12 h. Every 10 min with ETag / If-Modified-Since. "Follow a topic" builds a Google News search feed.

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/rss-headlines/`.
