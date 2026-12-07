# Logos

Where team, company, crypto and league logos come from, how they become 24×24 LED art, and the rules that keep that legal and polite. Read with `docs/design.md` (Logos) and ADR 0018.

## The short version

| Logo | Default source (free, no key) | Alternates | Fallback |
| --- | --- | --- | --- |
| Pro teams (NFL, NBA, MLB, NHL, MLS, WNBA, soccer) | The `team.logo` URL ESPN already returns with every game (`a.espncdn.com/i/teamlogos/...`) | User logo packs | Team-color disc with the abbreviation |
| College teams (FBS, FCS, NCAA basketball, every conference) | Same ESPN `team.logo` URL; colleges use numeric ids (`.../ncaa/500/61.png`) | User logo packs | Team-color disc with the abbreviation |
| Stocks and ETFs | The open `us-stock-logos` set on jsDelivr: `cdn.jsdelivr.net/npm/us-stock-logos/dist/png/<SYMBOL>.png` | `nvstly/icons` on jsDelivr; Logo.dev, Brandfetch or LogoKit with the user's free publishable key | Lettermark tile in a brand color |
| Crypto | `nvstly/icons` on jsDelivr: `cdn.jsdelivr.net/gh/nvstly/icons/crypto_icons/<COIN>.png` | Same keyed providers | Lettermark tile |
| Indexes (S&P 500, Dow, Nasdaq, Russell), futures, rates | Our own pixel sprites (`SPX`, `DOW`, `NDX`, `RUT`, `10Y`, oil, gold) | — | Lettermark tile |
| Leagues and conferences (group labels) | ESPN league logo URLs | User logo packs | The label in Title type |

Nothing is bundled in the repo. Every logo is fetched at runtime through the Rust core, processed once, and cached on disk.

## Sources in detail

### ESPN (teams and leagues)

- **What:** every competitor in the ESPN scoreboard response carries `team.logo` (a 500×500 PNG on `a.espncdn.com`), `team.color` and `team.alternateColor` (hex without `#`). College teams also have `curatedRank` and records. No extra API call: the URL arrives with the game.
- **Variants:** ESPN also serves dark-background variants for many teams under a `500-dark` path. Prefer the dark variant when it exists (it's drawn for black backgrounds, like our board), fall back to the standard one. Check the exact path when building; it isn't documented.
- **Coverage:** all major pro leagues and every Division I college program ESPN covers, which is the same set the scores plugin shows.
- **Host to declare:** `a.espncdn.com` (in `plugins/espn-scores/plugin.json`).

### Stocks, ETFs and crypto

- **`us-stock-logos`** ([npm / jsDelivr](https://cdn.jsdelivr.net/npm/us-stock-logos@1.0.1/README.md)): a community set for US-listed stocks, ADRs and ETFs, transparent PNG up to 128×128. The tooling is MIT; the logos stay their owners' trademarks. Keep the symbol's case as given (some symbols are case-sensitive). Default.
- **`nvstly/icons`** ([GitHub](https://github.com/nvstly/icons)): stock, crypto, crypto-exchange and forex-flag icons, ~250×250 PNG, mostly recolored for dark backgrounds, named by symbol in capitals. No license file. Alternate, and the default for crypto.
- **Keyed providers** (optional alternates, ADR 0006): Logo.dev (`img.logo.dev/ticker/<SYMBOL>?token=…`), Brandfetch and LogoKit all look logos up by ticker with a free publishable key. The key lives in the keychain like any other.
- **Symbol mapping:** share classes are spelled with a dash, as `us-stock-logos` and Yahoo both spell them (`BRK.B` → `BRK-B.png`; the set has no dotted names); crypto pairs map to the base coin (`BTC-USD` → `BTC`). A quote carries one URL, so a symbol in neither set (SPY, QQQ, DIA today) gets a URL that fails, and the lettermark tile shows. The stocks plugin builds these URLs (#216); the core never maps keys.
- **Hosts to declare:** `cdn.jsdelivr.net` (and the keyed provider's host only when it's chosen).

### Our own pixel art

Indexes, futures, rates, weather icons and the placeholders are drawn by us, MIT like the code, in `assets/sprites`.

### User logo packs

Auto down-sampling a 500-pixel logo to 22 LEDs is good, not great. Hand-drawn pixel logos look much better, and the LED-scoreboard community already makes them. So the app accepts **logo packs**: a folder the user installs, never shipped by us.

```
~/.openticker/logos/<pack-name>/
├── pack.json                 # name, author, sizes, version
├── nfl/<espn-team-id>.png    # drawn at the exact LED size: 22×22, 24×24 or 14×14
├── ncaa/<espn-team-id>.png
└── stocks/<SYMBOL>.png
```

A pack image at the exact LED size is drawn pixel for pixel, with no processing. Packs override the automatic logo for that key. Settings → Appearance lists installed packs and their order.

## The pipeline

One function in `packages/core`, `ledLogo(image, box)`, pure and tested on synthetic images (never on real logos, which can't be committed).

1. **Decode and trim:** drop fully transparent borders.
2. **Fit:** scale to fit the box (24×24, 22×22 or 14×14), keeping aspect ratio, with the existing area-averaging `downsample()`; center it.
3. **Alpha:** every LED is either on or off: alpha ≥ 50% keeps the pixel (composited over black), below is off.
4. **Lift the darks:** near-black logo pixels would vanish on the board, so pixels whose brightest channel is under 12% become `#303038`. (The brightest channel, not luminance, so navy stays blue instead of turning gray.) Then lift every other dark color with the same LED-safe rule as team colors (`ledSafe`: scale until the brightest channel is at least 200).
5. **Quantize:** at most 12 colors (median cut), so flat areas stay flat and don't shimmer.
6. **Saturate:** +15% saturation; LEDs wash colors out.
7. **Outline (only when it helps):** if the logo's edge LEDs are mostly dark, fit it one LED smaller on each side and add a 1-LED outline in the team's alternate color or white.
8. **Cache:** the ticker keeps the result in memory, keyed by URL, box, outline color and `LOGO_PIPELINE_VERSION`, so a pipeline change remakes everything (ADR 0026). Making it again after a restart costs well under a millisecond per logo; the slow part, the download, is cached by the core.

Until a logo is ready, or if it never is, the card draws its placeholder (`drawBadge` for a team: a disc in its LED-safe color with a ring in its alternate color and the abbreviation in white; `drawTile` for a quote: a square with cut corners in its brand color with the first letter in bold black). Both are in `packages/core/src/led/placeholder.ts`, drawn as in `docs/design-refs/cards/matchup-final.png` and `stock.png`.

The playground's logo page (`pnpm playground`, then `/logos.html`): drop any PNG on it and see the result at every size, next to the placeholder. The file is read in the page only, never uploaded or saved. Tune the thresholds there with real logos locally, then commit only the numbers (and bump `LOGO_PIPELINE_VERSION` if the output changes); never a real logo, or a screenshot of one.

## Caching and refresh

- Where: the original download, with its `ETag` / `Last-Modified`, in the core's SQLite cache (the `logos` table, at most 1,024 logos, least recently fetched dropped first), apart from data responses so logos never push them out. The LED art lives in the ticker's memory (step 8).
- Refresh: 30 days. An older copy is still shown while it's revalidated with `ETag` / `If-Modified-Since`.
- What's fetched: the logo a card asks for, first; then, behind those, the logos of the items on the board, which come from the modules, leagues and watchlists the user turned on (ADR 0026). Never a whole logo set in bulk. A card waits at most 30 seconds for a logo, then keeps its placeholder and asks again later.
- Budget: at most 2 logo requests a second per host, counted apart from the host's data budget. Logos are fetched one at a time, each after its host's image budget allows it and then only once no data request is in flight, so logos never delay scores. A 429 or 5xx pauses logo fetching (for `Retry-After`, else a minute).
- Failures: a logo that fails isn't asked for again for 6 hours (the ticker asks the core again after 10 minutes and gets the same answer).
- Offline: cached logos keep working, however old; missing ones show the placeholder.

## Rules

- **Never commit or bundle a third-party logo** (CLAUDE.md, licensed assets). Not in `assets/`, `fixtures/`, golden images or screenshots in the repo. Tests use synthetic images; golden images use placeholders.
- **Logos are trademarks of their owners**, shown only to identify the team or company. The About screen says so. This is not legal advice; for a public release, check with someone who knows trademark law.
- **No scraping** of logo websites. Only the URLs above, a user's keyed provider, or a user's pack.
- **Everything through the Rust core** and the plugin's declared hosts (ADR 0005). Before any fetch, the core refuses a logo URL that isn't `http` / `https` (no `file:`, `data:`, `javascript:` or relative URLs), carries a user name or password, is over 2,048 bytes, or names a host the source's `plugin.json` doesn't declare; that logo shows its placeholder (#212). The ticker asks for a logo by source and URL, and the core serves only a URL that's on the board now as the logo of one of that source's items.
- A logo never changes behavior: it's an image, checked before it's decoded, and a failed decode shows the placeholder. The core (`HttpClient::get_image`) accepts only PNG, JPEG, GIF or WebP (by `Content-Type` and by the file's header; never SVG), at most 512 KB and 4096 px a side, read from the header without decoding. The side cap is what bounds a decode (at most 64 MB, briefly; GIF frames count, not just the screen size). The ticker (`decodeLogo`) checks again and decodes with `createImageBitmap`'s resize to at most 4 pixels per LED, so the bitmap it keeps and draws is small.
