# Design references

Visual targets for the ticker and the settings window: mockups, screenshots and photos of real signs. They are pictures, not code to copy. The rules live in `docs/design.md`; these files show what those rules look like together.

| File | What it is |
| --- | --- |
| `compositor-v1.png` | The first Canvas 2D compositor (#21), headless Chrome at 2×: a 16-row amber strip in 9x15, an 8-row strip in 5x7, RGB mode with arrows and a weather sprite, single-color green, and square dots. Default style: round dots, 20% gap, glow 0.6, unlit 8%. |
| `clean-v1.png` | The clean style (#22) under the LED style, from the same layout calls (headless Chrome at 2×): the same cells, so each item starts at the same x; system UI font, left-aligned in its cell, tabular digits. |
| `playground-v1.png` | The renderer playground (#24, `pnpm playground`): every style and size of the demo items, scrolling (headless Chromium at 2×). |
| `reference-led-bars.png` | The owner's target look (2026-12-05): two full-color LED bars of cards — stocks (rank box, logo, `$AAPL`, market cap, change, big price) and games (logos, team names in team color, date / time / line, big scores, a winner banner). ADR 0017. |
| `board-mockup.html` | A working mockup of four looks (Cards, Broadcast flips, Two-band tape, Sportsbook board; ADR 0020) and of that look with the repo's real bitmap fonts: channels with the vertical side label and slide-up, every game state (pre-game with odds, mixed, all live, all final), news pages with fade / dissolve / wipe, stocks, crypto, weather, clocks, flight overhead, launch countdown and bet tracking, on the 32- and 16-row boards. Drop real logo files on it to see them through the LED logo pipeline. Open it in a browser. **Agents: don't read it whole** (about 30k tokens, mostly embedded fonts); use the pictures below, and grep for a card's function when you need its exact rules. |

## The target, card by card (for agents)

Every card state and board frame in `board-mockup.html`, rendered from its gallery and player with placeholder logos (no real logos). Use them when building the card, channel or look an issue names:

1. **Read the `@5x` picture** of each card or board you're building. It shows each LED as a dot, about 200 tokens per image. That is the look to match: layout, which font size goes where, colors, spacing.
2. **Compare your golden image with the pixel reference** (`cards/<name>.png`, one pixel per LED). Positions, sizes and colors should match. Pixels match exactly only while the fonts are the mockup's (X11 misc-fixed); if #120 changes the fonts, match the layout, not the pixels.
3. **For exact numbers**, grep `board-mockup.html` for the mockup function in the table (`grep -n "function clockCard" -A 12`) instead of opening the file.
4. Sample data (teams, prices, headlines) and the clock times are the mockup's, not real. A real logo replaces the lettermark disc or tile in the same box.

### Whole boards

`board/board-cards-32-<channel>.png`: the Cards look on the 32-row board, one frame per channel (`times`, `news`, `nfl`, `ncaaf`, `nba`, `ncaab`, `nhl`, `stocks`, `crypto`, `weather`, and later ones), with the side label. `board/board-cards-16-<channel>.png`: the same on the one-line 16-row board (`times`, `news`, `nfl`, `stocks`). `board/board-broadcast-nfl.png`, `board/board-tape-nfl.png`, `board/board-board-nfl.png`: the other three looks (phase 8). Board frames are screenshots of the mockup at 4 screen pixels per LED, not pixel references.

### Cards

### Phase 5 · Times and headlines

The news pictures (`news-*.png`) show the old, thinner headline ladder (9x15, Title, Body). Since #205 headlines are bold and larger (ADR 0033; `docs/design.md`, News pages): the tag, category and age still match these pictures, but the headline doesn't. The golden images in `packages/core/src/render/__screenshots__` show the current headline ladder.

| Card | Picture (read this) | Pixel reference | Size (LEDs) | Mockup function |
| --- | --- | --- | --- | --- |
| World clock | [`world-clock@5x.png`](cards/world-clock@5x.png) | [`world-clock.png`](cards/world-clock.png) | 32×32 | `clockCard()` |
| News: breaking | [`news-breaking@5x.png`](cards/news-breaking@5x.png) | [`news-breaking.png`](cards/news-breaking.png) | 190×32 | `newsPage()` |
| News: politics | [`news-politics@5x.png`](cards/news-politics@5x.png) | [`news-politics.png`](cards/news-politics.png) | 190×32 | `newsPage()` |
| News: world | [`news-world@5x.png`](cards/news-world@5x.png) | [`news-world.png`](cards/news-world.png) | 190×32 | `newsPage()` |
| News: business | [`news-business@5x.png`](cards/news-business@5x.png) | [`news-business.png`](cards/news-business.png) | 190×32 | `newsPage()` |
| News: tech | [`news-tech@5x.png`](cards/news-tech@5x.png) | [`news-tech.png`](cards/news-tech.png) | 190×32 | `newsPage()` |
| News: sports | [`news-sports@5x.png`](cards/news-sports@5x.png) | [`news-sports.png`](cards/news-sports.png) | 190×32 | `newsPage()` |
| News page, 32 rows | [`news-page-32-1@5x.png`](cards/news-page-32-1@5x.png) | [`news-page-32-1.png`](cards/news-page-32-1.png) | 256×32 | `newsPage()` |
| News page, 32 rows | [`news-page-32-2@5x.png`](cards/news-page-32-2@5x.png) | [`news-page-32-2.png`](cards/news-page-32-2.png) | 256×32 | `newsPage()` |
| News page, 32 rows | [`news-page-32-3@5x.png`](cards/news-page-32-3@5x.png) | [`news-page-32-3.png`](cards/news-page-32-3.png) | 256×32 | `newsPage()` |
| News page, 16 rows | [`news-page-16-1@5x.png`](cards/news-page-16-1@5x.png) | [`news-page-16-1.png`](cards/news-page-16-1.png) | 256×16 | `newsPage()` |
| News page, 16 rows | [`news-page-16-2@5x.png`](cards/news-page-16-2@5x.png) | [`news-page-16-2.png`](cards/news-page-16-2.png) | 256×16 | `newsPage()` |
| News page, 16 rows | [`news-page-16-3@5x.png`](cards/news-page-16-3@5x.png) | [`news-page-16-3.png`](cards/news-page-16-3.png) | 256×16 | `newsPage()` |

### Phase 6 · Sports

| Card | Picture (read this) | Pixel reference | Size (LEDs) | Mockup function |
| --- | --- | --- | --- | --- |
| Matchup: pre-game | [`matchup-pre-game@5x.png`](cards/matchup-pre-game@5x.png) | [`matchup-pre-game.png`](cards/matchup-pre-game.png) | 133×32 | `matchup()` |
| Matchup: live football | [`matchup-live-football@5x.png`](cards/matchup-live-football@5x.png) | [`matchup-live-football.png`](cards/matchup-live-football.png) | 95×32 | `matchup()` |
| Matchup: live basketball | [`matchup-live-basketball@5x.png`](cards/matchup-live-basketball@5x.png) | [`matchup-live-basketball.png`](cards/matchup-live-basketball.png) | 130×32 | `matchup()` |
| Matchup: live baseball (#240: designed in code, not in the mockup) | [`matchup-live-baseball@5x.png`](cards/matchup-live-baseball@5x.png) | [`matchup-live-baseball.png`](cards/matchup-live-baseball.png) | 103×32 | `gameCard()` in `packages/core/src/render/cards.ts` |
| Matchup: live hockey | [`matchup-live-hockey@5x.png`](cards/matchup-live-hockey@5x.png) | [`matchup-live-hockey.png`](cards/matchup-live-hockey.png) | 110×32 | `matchup()` |
| Matchup: final | [`matchup-final@5x.png`](cards/matchup-final@5x.png) | [`matchup-final.png`](cards/matchup-final.png) | 74×32 | `matchup()` |
| Matchup: college final | [`matchup-college-final@5x.png`](cards/matchup-college-final@5x.png) | [`matchup-college-final.png`](cards/matchup-college-final.png) | 81×32 | `matchup()` |
| One-line matchup (16-row bands) | [`one-line-matchup-16-row-bands@5x.png`](cards/one-line-matchup-16-row-bands@5x.png) | [`one-line-matchup-16-row-bands.png`](cards/one-line-matchup-16-row-bands.png) | 101×16 | `inlineGame()` |
| One-line matchup, live | [`one-line-matchup-live@5x.png`](cards/one-line-matchup-live@5x.png) | [`one-line-matchup-live.png`](cards/one-line-matchup-live.png) | 121×16 | `inlineGame()` |

### Phase 7 · Stocks and crypto

| Card | Picture (read this) | Pixel reference | Size (LEDs) | Mockup function |
| --- | --- | --- | --- | --- |
| Stock | [`stock@5x.png`](cards/stock@5x.png) | [`stock.png`](cards/stock.png) | 115×32 | `stockCard()` |
| Crypto | [`crypto@5x.png`](cards/crypto@5x.png) | [`crypto.png`](cards/crypto.png) | 90×32 | `stockCard()` |

### Phase 10 · More sources

| Card | Picture (read this) | Pixel reference | Size (LEDs) | Mockup function |
| --- | --- | --- | --- | --- |
| Weather | [`weather@5x.png`](cards/weather@5x.png) | [`weather.png`](cards/weather.png) | 56×32 | `weatherCard()` |

### Later (docs/ideas.md)

| Card | Picture (read this) | Pixel reference | Size (LEDs) | Mockup function |
| --- | --- | --- | --- | --- |
| Portfolio: summary | [`portfolio-summary@5x.png`](cards/portfolio-summary@5x.png) | [`portfolio-summary.png`](cards/portfolio-summary.png) | 111×32 | `portfolioCard()` |
| Portfolio: hidden value | [`portfolio-hidden-value@5x.png`](cards/portfolio-hidden-value@5x.png) | [`portfolio-hidden-value.png`](cards/portfolio-hidden-value.png) | 92×32 | `portfolioCard()` |
| Portfolio: holding | [`portfolio-holding@5x.png`](cards/portfolio-holding@5x.png) | [`portfolio-holding.png`](cards/portfolio-holding.png) | 115×32 | `holdingCard()` |
| Portfolio: holding, hidden | [`portfolio-holding-hidden@5x.png`](cards/portfolio-holding-hidden@5x.png) | [`portfolio-holding-hidden.png`](cards/portfolio-holding-hidden.png) | 76×32 | `holdingCard()` |
| Fantasy: head-to-head | [`fantasy-head-to-head@5x.png`](cards/fantasy-head-to-head@5x.png) | [`fantasy-head-to-head.png`](cards/fantasy-head-to-head.png) | 193×32 | `fantasyMatchup()` |
| Fantasy: starter, live | [`fantasy-starter-live@5x.png`](cards/fantasy-starter-live@5x.png) | [`fantasy-starter-live.png`](cards/fantasy-starter-live.png) | 143×32 | `playerCard()` |
| Fantasy: starter, yet to play | [`fantasy-starter-yet-to-play@5x.png`](cards/fantasy-starter-yet-to-play@5x.png) | [`fantasy-starter-yet-to-play.png`](cards/fantasy-starter-yet-to-play.png) | 107×32 | `playerCard()` |
| Transit: NYC departures | [`transit-nyc-departures@5x.png`](cards/transit-nyc-departures@5x.png) | [`transit-nyc-departures.png`](cards/transit-nyc-departures.png) | 109×32 | `transitCard()` |
| Transit: leave now | [`transit-leave-now@5x.png`](cards/transit-leave-now@5x.png) | [`transit-leave-now.png`](cards/transit-leave-now.png) | 130×32 | `transitCard()` |
| Transit: service alert | [`transit-service-alert@5x.png`](cards/transit-service-alert@5x.png) | [`transit-service-alert.png`](cards/transit-service-alert.png) | 250×32 | `transitCard()` |
| Transit: DC Metro | [`transit-dc-metro@5x.png`](cards/transit-dc-metro@5x.png) | [`transit-dc-metro.png`](cards/transit-dc-metro.png) | 122×32 | `transitCard()` |
| Flight overhead | [`flight-overhead@5x.png`](cards/flight-overhead@5x.png) | [`flight-overhead.png`](cards/flight-overhead.png) | 130×32 | `flightCard()` |
| Launch countdown | [`launch-countdown@5x.png`](cards/launch-countdown@5x.png) | [`launch-countdown.png`](cards/launch-countdown.png) | 134×32 | `launchCard()` |
| My bets: covering | [`my-bets-covering@5x.png`](cards/my-bets-covering@5x.png) | [`my-bets-covering.png`](cards/my-bets-covering.png) | 151×32 | `betCard()` |
| My bets: needs | [`my-bets-needs@5x.png`](cards/my-bets-needs@5x.png) | [`my-bets-needs.png`](cards/my-bets-needs.png) | 182×32 | `betCard()` |
| My bets: won | [`my-bets-won@5x.png`](cards/my-bets-won@5x.png) | [`my-bets-won.png`](cards/my-bets-won.png) | 177×32 | `betCard()` |
