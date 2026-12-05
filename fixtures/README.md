# fixtures

Saved real API and feed responses, one folder per plugin. Every adapter test (TS and Rust) runs on these; CI never calls a live API.

## Recording

`pnpm fixtures:record <plugin>`, by hand only, records the requests listed in `fixtures/<plugin>/cases.json`:

```json
[
  { "name": "top-stories", "url": "https://hacker-news.firebaseio.com/v0/topstories.json" },
  { "name": "feed", "url": "https://feeds.npr.org/1001/rss.xml", "ext": "xml" }
]
```

- Each one is fetched through the core's HTTP client (`apps/desktop/src-tauri/src/fixtures.rs`; the CLI is `examples/fixtures_record.rs` there), so it can only reach the plugin's `plugin.json` hosts, with the app's User-Agent and rate limits (ADR 0005).
- Each is saved as `<name>-<yyyy-mm-dd>.<ext>`. `ext` is sniffed (`json`, `xml` or `txt`) unless the case sets it.
- A file recorded the same day is never overwritten.
- Plugins that need a key can't be recorded yet (#158), nor can error responses: a non-2xx stops the run (#178). Save an error body by hand until then.

After recording: check the files for anything personal, and add a row per file to the plugin's `fixtures/<plugin>/README.md`. Keep old files when a source changes shape (`fix-source-adapter` skill).
