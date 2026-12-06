# fixtures/rss-headlines

Saved real responses for `plugins/rss-headlines`, one file per case, named `<case>-<yyyy-mm-dd>.<ext>`. Record with `pnpm fixtures:record rss-headlines`; never edit a response by hand except to remove personal data. Keep old shapes when a source changes (`fix-source-adapter` skill).

Each `.xml` has a `.feed.json` next to it: what the core's `getFeed` returns for it, checked by a Rust test (`net/feed/tests.rs`) and loaded by the plugin's TS tests. Rewrite them after recording with `UPDATE_FIXTURES=1 cargo test`.

| File | Case | Status | Recorded |
| --- | --- | --- | --- |
| `top-2026-12-06.xml` | top | 200 | 2026-12-06 |
| `ap-2026-12-06.xml` | ap | 200 | 2026-12-06 |
| `npr-2026-12-06.xml` | npr | 200 | 2026-12-06 |
| `bbc-2026-12-06.xml` | bbc | 200 | 2026-12-06 |
| `politics-2026-12-06.xml` | politics | 200 | 2026-12-06 |
| `error-not-found-2026-12-06.xml` | error-not-found (an empty 404 body) | 404 | 2026-12-06 |
