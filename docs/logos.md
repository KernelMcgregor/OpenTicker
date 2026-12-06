# Logos

Where team, company, crypto and league logos come from, how they become 24×24 LED art, and the rules that keep that legal and polite. Read with `docs/design.md` (Logos) and ADR 0018.

## The short version

| Logo | Default source (free, no key) | Alternates | Fallback |
| --- | --- | --- | --- |
| Pro teams (NFL, NBA, MLB, NHL, MLS, WNBA, soccer) | The `team.logo` URL ESPN already returns with every game (`a.espncdn.com/i/teamlogos/...`) | User logo packs | Team-color disc with the abbreviation |
| College teams (FBS, FCS, NCAA basketball, every conference) | Same ESPN `team.logo` URL; colleges use numeric ids (`.../ncaa/500/61.png`) | User logo packs | Team-color disc with the abbreviation |
| Stocks and ETFs | The open `us-stock-logos` set on jsDelivr: `cdn.jsdelivr.net/npm/us-stock-logos/dist/png/<SYMBOL>.png` | `nvstly/icons` on jsDelivr; Logo.dev, Brandfetch or LogoKit with the user's free publishable key | Lettermark tile in a brand color |
| Crypto | `nvstly/icons` `crypto_icons/<COIN>.png` on jsDelivr | Same keyed providers | Lettermark tile |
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
- **Symbol mapping:** normalize share classes (`BRK.B` ↔ `BRK-B`) and try both; crypto pairs map to the base coin (`BTC-USD` → `BTC`).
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
4. **Lift the darks:** near-black logo pixels would vanish on the board, so pixels with brightness under 12% become `#303038`. Then lift dark colors with the same LED-safe rule as team colors.
5. **Quantize:** at most 12 colors (median cut), so flat areas stay flat and don't shimmer.
6. **Saturate:** +15% saturation; LEDs wash colors out.
7. **Outline (only when it helps):** if the logo's edge LEDs are mostly dark, add a 1-LED outline in the team's alternate color or white.
8. **Cache:** store the result as a tiny PNG keyed by `source + id + box + pipeline version`, so a pipeline change regenerates everything.

The playground gets a logo page: drop any PNG on it and see the result at every size, next to the placeholder. Tune the thresholds there with real logos locally, then commit only the numbers.

## Caching and refresh

- Cache folder: the app's cache directory, `logos/<source>/<key>@<w>x<h>.png`, plus the original download for re-processing.
- Refresh: 30 days, with `ETag` / `If-Modified-Since`. A logo is fetched only when a card needs it, never in bulk.
- Budget: at most 2 logo requests a second per host, queued behind data requests, so logos never delay scores.
- Offline: cached logos keep working; missing ones show the placeholder.

## Rules

- **Never commit or bundle a third-party logo** (CLAUDE.md, licensed assets). Not in `assets/`, `fixtures/`, golden images or screenshots in the repo. Tests use synthetic images; golden images use placeholders.
- **Logos are trademarks of their owners**, shown only to identify the team or company. The About screen says so. This is not legal advice; for a public release, check with someone who knows trademark law.
- **No scraping** of logo websites. Only the URLs above, a user's keyed provider, or a user's pack.
- **Everything through the Rust core** and the plugin's declared hosts (ADR 0005).
- A logo never changes behavior: it's an image, checked before it's decoded, and a failed decode shows the placeholder. The core (`HttpClient::get_image`) accepts only PNG, JPEG, GIF or WebP (by `Content-Type` and by the file's header; never SVG), at most 512 KB and 4096 px a side, read from the header without decoding. The side cap is what bounds a decode (at most 64 MB, briefly; GIF frames count, not just the screen size). The ticker (`decodeLogo`) checks again and decodes with `createImageBitmap`'s resize to at most 4 pixels per LED, so the bitmap it keeps and draws is small.
