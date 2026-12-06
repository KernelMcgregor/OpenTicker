# plugins/rss-headlines

Module: headlines (default). Built in: Phase 4.

**Source:** any RSS, Atom or JSON Feed document, fetched and parsed by the core with `ctx.http.getFeed` (`feed-rs`, ADR 0022), so the plugin only sees plain-text entries with http(s) links: HTML in a title is removed by the core (tested in `net/feed/tests.rs`). Defaults: Google News Top (TOP), AP via Google News (AP), NPR, BBC, Politico (POLITICS). More feeds and their URLs: `docs/data-sources.md`, Headlines sources. Free, no key; each outlet's feed terms allow personal reading.

**Config:** `feeds: [{ tag, url, category? }]` (at most 20; `tag` up to 10 characters; `category` one of top, world, us, politics, business, tech, sports, for the news colors in `docs/design.md`), `maxAgeHours` (12), `maxItems` (40).

**Produces:** `headline` items: the feed's tag, the title (Google News' " - Publisher" suffix removed, since the tag says it), age (`12M`, `3H`), category and the story's link as `url`. Stories older than `maxAgeHours` are dropped; near-identical titles (over 80% of words shared) are shown once, from the first feed in config order; feeds are mixed round-robin so one busy feed can't fill the ticker. A feed that fails is skipped with a warning; if all fail, the refresh fails and the core backs off and keeps the last items.

**Refresh:** every 10 min, never under 5 min (`docs/data-sources.md`); the core sends `If-None-Match` / `If-Modified-Since`.

**Hosts:** the default feeds' hosts plus the outlets whose feed URLs `docs/data-sources.md` lists (NYT, Washington Post, New York Post, The Hill, Fox News, Guardian, Al Jazeera); a feed on any other host is refused by the core. To support another site, add its host here (at most 16) and its feed to `docs/data-sources.md` (ADR 0025).

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/rss-headlines/`.
