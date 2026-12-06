# 22. `ctx.http.getFeed` returns plain-text entries parsed in the core

Date: 2026-12-05

## Status
Accepted (refines ADR 0014, which said only that `getFeed` "parses RSS / Atom with `feed-rs` in Rust and returns normalized JSON")

## Context
The headlines plugin (#36) needs RSS and Atom feeds. Plugins are TypeScript in a Web Worker and can't run `feed-rs`; ADR 0014 put the parsing in the core but left the returned shape open. Feed titles are untrusted and often carry HTML, entities escaped twice, or `javascript:` links, and CLAUDE.md says source data is rendered as text only and opens only http(s) URLs.

## Decision
- `ctx.http.getFeed(url)` fetches through the shared client (declared hosts, rate limits, ETag) and parses RSS 2.0 / 1.0 / 0.x, Atom and JSON Feed with `feed-rs`.
- It returns `Feed { title?, entries: FeedEntry[] }` with `FeedEntry { id, title, link?, published? }`, defined in Rust and generated to TypeScript (ADR 0010):
  - `title`: plain text: entities decoded (titles are often escaped twice), then tags removed, then control, bidi and invisible format characters and runs of whitespace turned into one space, at most 512 characters. The input is cut first, so cleaning stays linear on hostile text. Entries without a title are dropped.
  - `id`: the entry's guid (or one `feed-rs` derives), without control or format characters, at most 512 characters.
  - `link`: the first http(s) link, normalized, at most 2048 characters; none otherwise.
  - `published`: publication time, or else last update, in milliseconds since the epoch.
  - At most 200 entries, in the feed's order.
- A body that isn't a feed rejects with `HttpError("invalid-response")`.
- Fixtures keep TS tests on real responses: a Rust test parses every recorded `fixtures/rss-headlines/*.xml` and compares it with the committed `*.feed.json` next to it (`UPDATE_FIXTURES=1 cargo test` rewrites them); the plugin's TS tests load those JSON files through `fakeContext`.

## Consequences
- Plugins never see raw feed XML, so no plugin can render HTML from a feed by accident.
- Summaries, authors, images and categories aren't passed on yet; adding one is a non-breaking optional field.
- A parser change shows up as a `.feed.json` diff in review.
