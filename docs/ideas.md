# Ideas: niche things to put on the ticker

A backlog of channels and cards beyond the v1 modules, with a free data source for each where one exists. Nothing here is in the build plan yet; promote an idea by writing it into `docs/spec.md` and `docs/data-sources.md` with an ADR. Every idea must still follow the hard rules in `CLAUDE.md` (free no-key defaults, read-only, Rust core does the network).

**Effort:** S = a plugin in a day or two; M = a plugin plus a new card or a new core capability; L = needs accounts, OAuth or new platform code.

## Your location: what's around and above you

These need the computer's location. Get it once from the OS (Core Location on Mac, Windows.Devices.Geolocation on Windows) with permission, or let the user type a place. Keep it on the machine: send sources only coordinates rounded to 2 decimals (about 1 km), and never log it.

| Idea | What the card shows | Free source | Effort |
| --- | --- | --- | --- |
| **Flight overhead** | The nearest aircraft: `JFK → ATL`, airline and flight, altitude, distance, direction from you, aircraft type | Positions: adsb.lol `GET /v2/lat/{lat}/lon/{lon}/dist/{nm}` (no key today; it says a key may be required later), adsb.fi open data (same shape), OpenSky (400 credits a day anonymous). Route from callsign: adsbdb `GET /v0/callsign/{CALLSIGN}` or hexdb.io. ADS-B itself doesn't carry origin and destination, so routes come from these databases and can be missing for private or irregular flights. | M |
| **Planes passing now** | A count of aircraft within 10 miles and the lowest one, refreshed every 15–30 s | Same as above | S once the above exists |
| **ISS overhead** | Next visible ISS pass: start time, direction, max elevation; a live "ISS OVERHEAD" alert | Open Notify (`iss-now.json`, no key), or compute passes locally from CelesTrak orbital elements | M |
| **Next rocket launch** | Vehicle, mission, site, live countdown; "LAUNCHING NOW" | Launch Library 2 (The Space Devs), free with rate limits when anonymous | S |
| **Sunrise, sunset, golden hour, moon phase** | Today's times and a moon sprite | Computed locally (no network) | S |
| **Weather alerts** | Official warnings for your area, as a breaking-style interruption | NWS alerts API (US, no key) | S |
| **Air quality and pollen** | AQI with a color band, top pollen | Open-Meteo Air Quality API (no key, non-commercial) | S |
| **Transit departures** | Next trains at your stop, "leave in 4 min", and alerts for your lines, like a station sign; channel shown only in your commute windows | NYC subway: MTA GTFS-realtime, no key (buses need a free Bus Time key). DC Metro: WMATA API, free developer key required (keychain, optional provider; the demo key is not for apps). Elsewhere: any agency's GTFS-realtime feed | M |

## Sports extras

| Idea | What it shows | Source | Effort |
| --- | --- | --- | --- |
| **Upset alert** | An interruption when an underdog (by Kalshi / Polymarket odds) leads late | Scores + odds already planned | S |
| **Win-probability line** | A tiny live sparkline of the market's win % on a live card | Kalshi / Polymarket price history, or record prices locally over the game | M |
| **Line movement** | ▲ / ▼ next to a spread or total that moved since open | Store the first-seen line locally | S |
| **Rankings and standings** | AP Top 25, conference standings, playoff picture | ESPN rankings and standings endpoints | S |
| **Golf, F1, NASCAR leaderboards** | Top 5 with position changes; F1 lights-out countdown | ESPN leaderboard endpoints | M |
| **Fantasy matchup** | Your score vs your opponent's, live, then each starter: position, game state, stat line, points | Sleeper API (`/league/{id}/matchups/{week}`; read-only, no key; stay under 1000 calls/min; no projections endpoint). ESPN fantasy: public leagues need nothing; private leagues need the user's `espn_s2` and `SWID` cookies (keychain only) | M |
| **On this day in sports** | One line of history | Wikipedia "On this day" feed (free) | S |
| **Goal / touchdown celebration** | A short full-board pixel animation in team colors when a followed team scores | Score-change events already planned | S |

## My bets (tracking only)

What it is: you type in a bet you placed somewhere else (`BUF -2.5 -110 $20`), and the board tracks it against the live game: `COVERING`, `NEEDS 14`, `LOSING`, `WON +$28.75`. A daily line sums the day: `TODAY +$18.75`.

- Entered by hand in Settings, stored only on the computer. No sportsbook accounts, links or imports.
- Parlays track each leg, with legs left.
- **Needs an owner decision first.** ADR 0007 says the app never places, links to or encourages bets. A manual tracker places nothing and links nowhere, but it is closer to betting than anything else here. Writing it would need a new ADR that keeps it manual, off by default, and free of any sportsbook branding or links.
- The mockup shows the cards (`My bets` channel, off by default).
- Effort: M.

## Markets extras

| Idea | What it shows | Source | Effort |
| --- | --- | --- | --- |
| **Crypto** (planned) | BTC, ETH, SOL… price and 24 h change | Yahoo chart (`BTC-USD`) | S |
| **Portfolios** | Several named portfolios (Retirement, Play money…): value, today's change, allocation bar, then each holding's day P/L and total gain. A privacy mode per portfolio shows percent only | Holdings typed in or imported from a broker CSV, kept on this computer only; prices from the quote providers already planned (stocks and crypto), so only symbols leave the machine. No broker login or sync by default (it needs accounts and keys, ADR 0006). Read-only: no trade buttons or broker links (ADR 0007) | M |
| **Movers** | Top gainers and losers today in your watchlist or an index | Computed from the watchlist; or Yahoo screener (unofficial) | S |
| **Earnings today** | Who reports today, before or after the bell | Free earnings calendars are scarce; Finnhub's needs a free key | M |
| **Prediction markets** | Trending Kalshi / Polymarket markets outside sports (economy, weather, awards) with their odds | Same public APIs as sports odds | S |
| **Portfolio** | Your holdings' value and day change, entered by hand, stored locally | Quotes already planned | M |
| **Gas, rates, FX, commodities** | Oil, gold, 10-year yield, EUR/USD | Yahoo chart symbols (`CL=F`, `GC=F`, `^TNX`, `EURUSD=X`) | S |

## Your desk and your day

| Idea | What it shows | Source | Effort |
| --- | --- | --- | --- |
| **Next meeting** | `NEXT: DESIGN REVIEW IN 12 MIN` | A calendar's ICS link, or the OS calendar | M |
| **Focus timer** | A Pomodoro countdown that takes over the board | Local | S |
| **Countdowns** | Days to a trip, a launch, Opening Day | Local | S |
| **GitHub / CI** | Failing builds, PRs waiting on you | GitHub API with a token from the keychain | M |
| **Home Assistant** | Any sensor (door open, temperature, power use) | Local Home Assistant API with a token | M |
| **Now playing** | Song and artist | Spotify needs OAuth; macOS Now Playing is local | L |
| **System stats** | CPU, memory, battery, network | Local | S |
| **Word, quote or fact of the day** | One line | Wikipedia featured feeds (free) | S |

## Pick-up order (suggestion)

1. **Flight overhead**: the most delightful, and it proves the "location" capability other ideas reuse.
2. **Next rocket launch** and **sunrise / moon**: small, fun, no location precision needed.
3. **Upset alert** and **line movement**: they reuse data already planned and make the sports channels smarter.
4. **Prediction markets beyond sports** and **movers**: cheap extensions of planned plugins.
5. **My bets**, after the ADR decision.
