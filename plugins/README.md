# plugins

Every content source, one folder each, written exactly like a third-party plugin (ADR 0004). Add one with the `add-source-plugin` skill; fix a broken one with `fix-source-adapter`.

| Folder            | Module        | Default?       | Source                          | Key               |
| ----------------- | ------------- | -------------- | ------------------------------- | ----------------- |
| `clocks`          | clocks        | yes            | local `Intl.DateTimeFormat`     | none              |
| `espn-scores`     | scores, lines | yes            | ESPN site API scoreboard        | none              |
| `kalshi-odds`     | odds          | yes            | Kalshi public market data       | none              |
| `polymarket-odds` | odds          | alternate      | Polymarket Gamma + CLOB         | none              |
| `yahoo-stocks`    | stocks        | yes            | Yahoo Finance v8 chart endpoint | none              |
| `finnhub-stocks`  | stocks        | alternate      | Finnhub                         | free key          |
| `open-meteo`      | weather       | yes            | Open-Meteo forecast + geocoding | none              |
| `nws-weather`     | weather       | alternate (US) | api.weather.gov                 | none (User-Agent) |
| `rss-headlines`   | headlines     | yes            | Google News + outlet RSS feeds  | none              |
| `hacker-news`     | headlines     | optional       | Hacker News API                 | none              |

Details, endpoints and refresh rules: `docs/data-sources.md`.

## A plugin folder

```
plugins/<id>/
├── plugin.json     # id, name, module, provider, hosts, needsKey, minRefreshMs, configSchema
├── index.ts        # defineSource({ fetch }) — fetch raw data with ctx.http, return { items, nextRefreshMs }
├── normalize.ts    # pure: raw response -> TickerItem[]; the only part the fixtures test
├── normalize.test.ts
├── package.json
└── README.md       # source, endpoints, terms, limits, refresh, what it must not do
```

Fixtures live in `fixtures/<id>/`, not in the plugin folder, so the Rust tests can read them too.

Every plugin must: call only the hosts in its `plugin.json`; never refresh faster than `minRefreshMs`; return plain text and http(s) URLs only; have fixture tests for every state of its source.
