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
- Error responses are saved like any other, so adapters are tested on failures too: point a case at a URL that fails (a missing feed, an unknown id) and the recorder saves its body. It prints each file's HTTP status. Only a failure to fetch at all (a refused host, a redirect to an undeclared host, a timeout, a body over the cap) stops the run.
- Plugins that need a key can't be recorded yet (#158).

After recording: check the files for anything personal, and add a row per file to the plugin's `fixtures/<plugin>/README.md`, with the status the recorder printed. Keep old files when a source changes shape (`fix-source-adapter` skill).
