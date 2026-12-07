# Data sources

Which source fills each module by default, the alternates, how odds and headlines work, and how often everything refreshes. Part of the spec: change it only with an ADR.

Every default source is free and needs no API key or account. Each module has a provider slot: the default works out of the box, alternates are one dropdown away, and anyone can add a new provider as a plugin.

## How providers work

1. Each module (scores, lines, prediction-market odds, stocks, weather, headlines, clocks) defines one item shape and a list of providers that can fill it.
2. Settings show a **Provider** dropdown per module: the default, the built-in alternates, or any installed plugin provider.
3. Fallback chain: if a provider fails 3 times in a row or its response stops parsing, the module switches to the next provider in its chain and labels items "via \<provider>". It switches back once the first one recovers.
4. Providers can be mixed within a module, for example ESPN for NFL and the NHL's own feed for hockey.
5. Each provider declares its hosts, whether it needs a key, its rate budget and its refresh rules (below).

## Default and alternate sources

| Module | Default (free, no key) | Alternates | Notes |
| --- | --- | --- | --- |
| Scores, schedules, live situation | [ESPN site API](https://gist.github.com/nntrn/ee26cb2a0716de0947a0a4e9a157bc1c) `/{sport}/{league}/scoreboard` | [NHL Web API](https://github.com/Zmalski/NHL-API-Reference) (`api-web.nhle.com/v1/scoreboard/now`), MLB Stats API (`statsapi.mlb.com`), NBA live data (`cdn.nba.com`), [Polymarket sports WebSocket](https://docs.polymarket.com/getting-started/api.md) | ESPN covers every league in one format, including football down and distance. All of these are undocumented and unsupported. Followed teams (`myTeams`) are ESPN abbreviations, which repeat across leagues (`MIA` is the Dolphins, Heat and Marlins), so an entry can name its league id: `nfl:mia` matches in the NFL only, a bare `mia` in every league. |
| Sportsbook lines | ESPN scoreboard `odds` field: one book per game (for example DraftKings) with spread, total and moneylines | None free | Multi-book odds APIs are paid or tightly capped, so they are left out. ESPN posts one book's line, usually close to start time. |
| Prediction-market odds (after the MVP) | [Kalshi public market data](https://docs.kalshi.com/getting_started/quick_start_market_data) | [Polymarket Gamma + CLOB](https://docs.polymarket.com/market-data/overview.md) | Prices of 0–100¢ are implied win probabilities. Details below. |
| Stocks, indexes, crypto (MVP) | Yahoo Finance chart endpoint `query1.finance.yahoo.com/v8/finance/chart/{symbol}` | Finnhub (free key, 60 calls / min), Alpha Vantage (free key) | Unofficial. The old `/v7/finance/quote` endpoint now needs a cookie + crumb; the v8 chart endpoint does not ([details](https://dev.to/avabuildsdata/how-to-get-historical-stock-data-from-yahoo-finance-without-paying-for-an-api-key-5ein)). Stooq now requires a key. Price, previous close (`chartPreviousClose` with `?range=1d&interval=1d`) and name come from `chart.result[0].meta`; it has no market cap (#270). A coin's previous close is its 00:00 UTC open, so its change is since midnight UTC, not 24 hours (#271). Providers share one interface, `@openticker/plugin-sdk/stocks`. |
| Weather (after the MVP) | [Open-Meteo](https://open-meteo.com/) forecast + geocoding | [NWS api.weather.gov](https://www.weather.gov/documentation/services-web-api) (US only, adds official alerts) | weather.com has no free public API. NWS needs a `User-Agent` header and about 1 request a second at most. |
| Headlines | [Google News](https://feeder.co/knowledge-base/rss-feed-creation/google-news-rss-feeds/) + major-outlet RSS feeds | ESPN news endpoints, any feed on the listed hosts (more added on request, ADR 0025), OPML import | Default feeds: Google News Top, AP, NPR, BBC, Politico. Full list in Headlines sources below. |
| World clocks | Built in (`Intl.DateTimeFormat`) | — | No network. |
| Logos | ESPN `team.logo` for teams and leagues; `us-stock-logos` (jsDelivr) for stocks and ETFs; `nvstly/icons` for crypto | Logo.dev, Brandfetch, LogoKit (free key); user logo packs | Fetched at runtime, never bundled; processed to LED art and cached 30 days. See `docs/logos.md`. |

## Free odds from Kalshi and Polymarket

Both exchanges publish read-only market data with no key, login or wallet. A contract price in cents is the market's implied probability.

1. **Kalshi (default)**
   1. Base URL `https://api.elections.kalshi.com/trade-api/v2`; the public endpoints used are `/series`, `/events` and `/markets`.
   2. Structure: each market type (game winner, spread, total) is its own series; each series has one event per game, holding the YES / NO markets. Examples: series `KXNFLGAME` and `KXEPLGAME`; event `KXNFLGAME-26SEP20CLETB`.
   3. Discovery, once a day: `GET /series?category=Sports` to find the series tickers per league and market type; cache them.
   4. Each refresh: `GET /markets?series_ticker=<ticker>&status=open` → `yes_bid`, `yes_ask`, `last_price`, volume.
   5. Use only `/markets` prices. Kalshi's docs disagree on whether the order book needs authentication.
2. **Polymarket (alternate, or shown alongside)**
   1. Gamma API `https://gamma-api.polymarket.com`: `/sports` lists leagues with series ids and tags; `/events?series_id=<id>&closed=false` returns games with their markets and outcome prices.
   2. Live updates: the CLOB market WebSocket (`wss://ws-subscriptions-clob.polymarket.com/ws/market`) pushes price changes; the sports WebSocket (`wss://sports-api.polymarket.com/ws`) pushes live game status.
   3. Limits are per IP and throttle rather than reject; listing `/markets` and `/events` allows 900 requests per 10 s ([rate limits](https://docs.polymarket.com/api-reference/rate-limits)).
3. **Matching a market to a game**
   1. Keep an alias table per league that maps each exchange's team names and abbreviations to ESPN team ids.
   2. Match on league + both teams + game date (allow ±1 day for late games across time zones).
   3. Markets that don't match a game are left off game cards but can still run in a separate "Odds" ticker.
4. **Display**
   1. Probability = midpoint of bid and ask, falling back to the last trade price.
   2. Default display is "KC 64%". Optional American odds: if p ≥ 50, odds = −100 × p / (100 − p), so 64% → −178; if p < 50, odds = +100 × (100 − p) / p, so 36% → +178.
   3. Spread and total markets list several lines per game; show the line priced closest to 50%.
   4. Tag each number with its source ("KALSHI", "POLY", "DK via ESPN").

## Headlines sources

Headlines come from free RSS feeds, with Google News as the backbone because it aggregates every major outlet and has a feed for any topic or search. Hacker News is just one optional feed among many.

**On by default** (a balanced general-news mix):

| Tag | Feed | Covers | Feed URL |
| --- | --- | --- | --- |
| TOP | Google News, Top stories (US) | Front page of Google News, all outlets | `https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en` |
| AP | AP via Google News | AP stories, last 24 h (AP has no official RSS) | `https://news.google.com/rss/search?q=when:24h+site:apnews.com&hl=en-US&gl=US&ceid=US:en` |
| NPR | NPR News | US and world | `https://feeds.npr.org/1001/rss.xml` |
| BBC | BBC News | World, front page | `https://feeds.bbci.co.uk/news/rss.xml` |
| POLITICS | Politico | US politics | `https://rss.politico.com/politics-news.xml` |

**One click to add** (grouped in settings):

| Group | Feeds and URLs |
| --- | --- |
| Google News topics | World, Nation, Business, Technology, Sports, Science, Health, Entertainment: `https://news.google.com/rss/headlines/section/topic/<TOPIC>?hl=en-US&gl=US&ceid=US:en` |
| Local news | Any city or state: `https://news.google.com/rss/headlines/section/geo/<Place>?hl=en-US&gl=US&ceid=US:en` |
| National papers | NYT home `https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml`, NYT Politics `…/nyt/Politics.xml`, WaPo Politics `https://feeds.washingtonpost.com/rss/politics`, New York Post `https://nypost.com/feed/` |
| Politics, across the spectrum | NPR Politics `https://feeds.npr.org/1014/rss.xml`, The Hill `https://thehill.com/news/feed/`, Fox News Politics `https://moxie.foxnews.com/google-publisher/politics.xml` |
| World | Guardian World `https://www.theguardian.com/world/rss`, Al Jazeera `https://www.aljazeera.com/xml/rss/all.xml`, NYT World `…/nyt/World.xml` |
| Reuters | No official RSS since June 2020; use Google News: `https://news.google.com/rss/search?q=when:24h+site:reuters.com&hl=en-US&gl=US&ceid=US:en` |
| Sports news | BBC Sport `https://feeds.bbci.co.uk/sport/rss.xml`, ESPN news endpoints per league |
| Tech | Hacker News (official API), The Verge, Ars Technica |

Feed URLs from Feeder's checked lists ([news feeds](https://feeder.co/knowledge-base/rss-content/rss-lists-popular-and-useful-rss-feeds/), [Google News](https://feeder.co/knowledge-base/rss-feed-creation/google-news-rss-feeds/), [Reuters](https://feeder.co/knowledge-base/rss-content/reuters-rss-feeds/)). Re-check each one in the adapter tests before release.

**Follow a topic.** Any search becomes a feed: `https://news.google.com/rss/search?q=<words>+when:24h&hl=en-US&gl=US&ceid=US:en`. Settings offer "Follow…" for your teams, stock symbols or any phrase, so a headline about the Giants or NVDA shows up next to its score or price.

**Optional keyed sources (later).** Guardian Open Platform (free non-commercial developer key) adds clean section and tag filtering; GNews and NewsData.io offer small free tiers. None are needed for the defaults.

**Display rules**

1. Every headline carries a short source tag (AP, NPR, BBC, FOX…) so you can tell outlets apart at a glance.
2. Dedupe across feeds: Google News and the outlets themselves often carry the same story, so near-identical titles (normalized words, over 80% overlap) are shown once.
3. Mix by round-robin across enabled feeds, so one busy feed can't fill the ticker.
4. Drop items older than 12 hours by default (adjustable); Google News items open through their Google News link.
5. Breaking-news option: a headline that appears in 3 or more feeds within 30 minutes is flagged and can briefly take over the ticker.

## Refresh policy

| Data | State | Interval | How |
| --- | --- | --- | --- |
| Scores | A game in a followed league is live | 10–15 s | Poll the scoreboard per league. A game still to start counts as live from 10 min before its start and through a start delayed by up to an hour, so the first score shows quickly |
| Scores | Game day, nothing live, a game still to start today | 2 min | Speeds up 10 min before the first start |
| Scores | No games today, or every game today final | 30 min | Yesterday's finals come from the window's once-a-day fetch below (ADR 0034, ADR 0035) |
| Scores | The other days in the window (`window.pastDays` / `futureDays`; yesterday by default) | Once a day | One `?dates=yyyymmdd` request per league and day (ESPN rejects a range), read after today's boards in a normal refresh, in ESPN's (US Eastern) days, past days from 05:00 Eastern and finals only. At most 15 requests a refresh in all, the rest within 2 min; a failed day is asked again after 30 min. Kept in memory for the day; never sets the pace (ADR 0035) |
| Sportsbook lines (ESPN) | Any | With scores | Same response, no extra requests |
| Prediction-market odds | Pre-game | 60 s | Kalshi `/markets` per series |
| Prediction-market odds | Game live | 10–15 s, or push | Polymarket WebSocket when it is the chosen provider |
| Stocks | Market open | 15–30 s | One chart request per symbol, spread evenly across the interval (a symbol not yet read, as on the first refresh, is read at once): each symbol every 30 s, a refresh every 15 s. Crypto never closes: a coin stays at this pace at any hour |
| Stocks | Pre-market / after-hours | 2 min | US sessions in New York time: pre-market 4:00–9:30, open 9:30–16:00, after-hours 16:00–20:00; on an early-close day open until 13:00 and after-hours until 17:00 |
| Stocks | Market closed | 30 min | Holds the closing price. Nights, weekends and NYSE holidays, from a dated list in the stocks SDK (no network calendar); the pace speeds up again at 4:00 |
| Weather | Any | 15 min | Forecast models update about hourly |
| Headlines, Hacker News | Any | 10 min | `ETag` / `If-Modified-Since` to skip unchanged feeds |
| Clocks | Any | 1 h (the renderer ticks every minute, or every second when seconds are on) | Local, no network: the plugin only re-emits the configured zones |

Scheduler rules:

1. Stale-while-revalidate: show cached data at once, refresh in the background, and mark items older than 3 intervals as stale.
2. Add ±10% jitter so sources never fire in bursts.
3. On HTTP 429 or 5xx (or no network), double the interval in use (up to 10 min, or the source's own interval if that is longer; never sooner than a `Retry-After`); after 3 failures, move to the next provider in the chain.
4. Slow every interval 4× when the ticker is hidden, the screen is locked or the laptop is in low-power mode.
5. Fetch only enabled modules, and only the leagues, symbols and feeds that are configured.
6. Per-host budgets: ESPN at most 1 request a second, NWS 1 a second with a `User-Agent`, Open-Meteo under 10,000 a day, Kalshi and Polymarket far below their limits.
7. All requests go through the Rust core, so there are no CORS problems and keys never reach plugin code. Each source's last good items are cached on disk with their fetch time, so the ticker starts instantly and works offline; responses with an `ETag` or `Last-Modified` are cached too (keyed by a hash of the URL), so a restart revalidates instead of refetching.
8. Every unofficial source (ESPN, Yahoo, league feeds) gets its own adapter with tests against saved sample responses, so a format change breaks one file.

**Refresh speed setting.** One control in Settings (`refreshSpeed` in `config.json`) scales every interval above: **Live** (0.5×, for game days), **Normal** (1×, default) and **Saver** (3×, for battery). Each module can also override its own interval, but never below its source's safe minimum (10 s for scores and odds, 15 s for stocks, 5 min for news and weather).
