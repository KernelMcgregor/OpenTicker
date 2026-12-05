# Design brief

How Open Ticker looks and moves. Required reading for any work in the renderer, the ticker window or the settings window. Behaviour is in `docs/spec.md`; this file is about the look.

## The idea in one line

A real LED sign on your desktop: the sportsbook board, the stock-exchange crawl, the subway departure sign. Pixel-exact, bright, calm.

## The target

`docs/design-refs/reference-led-bars.png` is the look we're building: a full-color LED bar made of **cards**. Each card is a logo, a stack of short lines, and one big number. `docs/design-refs/board-mockup.html` is a working mockup of it with the repo's real fonts. Open it in a browser and play with the settings.

What makes the reference work, and what we copy:

1. **Full color on black.** Team colors, green / red for moves, cyan prices, yellow secondary facts, white for everything else. Not a single amber color.
2. **A tall board.** About 32 LED rows, so a card can stack two or three lines next to a 24-row logo.
3. **Cards, not a sentence.** Each item is a small composed block (logo + stacked text + big number), separated by space, not a line of text with dots between.
4. **One big number per card.** Price, score or banner in tall, condensed, bold digits about 14 rows high.
5. **Pixel logos.** Real logos down-sampled to 24×24 LEDs, with strong colors and a dark outline so they read on black.
6. **Hierarchy by size and color, not by boxes.** The only boxes are the rank box on a stock and the source tag on a headline.

## LED style (default)

- **Grid first.** Everything sits on whole LEDs. No anti-aliased text, no half-pixel offsets, no smooth gradients inside a glyph.
- **Full RGB by default** (ADR 0014). Single color (amber `#FFB000`, red, green, white) stays a setting. In single-color mode, meaning comes from shape and position, never from hue.
- **Square dots by default**, matching the reference: a gap of 22% of the pitch. Round dots are a setting.
- **Unlit LEDs are just visible.** Default unlit brightness 5%: the board reads as hardware without greying the black.
- **Flat dots, no glow by default** (ADR 0013). Glow stays an option.
- **Separators:** 7 LEDs of black between cards, with a 2-LED dim tick in the middle row. Group labels (`NFL`, `MARKETS`, `NEWS`) are a card of their own when a module starts.

## The board

The board is a fixed number of LED rows; the window's height sets the LED size, its width sets how many columns are visible (snapped to whole LEDs). Cards are drawn in LED units, so they look identical at any window size.

| Board | Rows | When | Cards |
| --- | --- | --- | --- |
| **Standard** (default) | 32 | Any window taller than about 1:12 | Full cards, below |
| **Compact** | 16 | Thin strips; the user can force it | One-line cards: 14-row logo, then `ABBR SCORE  ABBR SCORE  Q3 4:12` in the 10-row font |
| **Tall** (later) | 64 | Square and full-screen windows | Two standard rows stacked, or a sportsbook board grid |

The layout engine picks the board from the window's aspect ratio (spec 1.1.2) and the user can lock it in Settings.

## Type

Every size comes from the bundled public-domain bitmap fonts (`assets/fonts`), used as is or scaled by whole numbers. No new font files are needed for v1.

| Role | Font | Rows (cap height) | Used for |
| --- | --- | --- | --- |
| **Big** | 5×7, height ×2, bold | 14 (12) | Prices, scores, temperatures, times, winner banners |
| **Title** | 6×10, bold | 10 (7) | Symbols (`$AAPL`), team names and abbreviations, situation (`2ND & 5`) |
| **Body** | 5×7 | 7 (6) | Change %, market cap, date, time, line, period and clock |
| **Small** | 4×6 | 6 (5) | Records (`11-0`), ages (`12M`), high / low, `vs` |
| **Headline** | 9×15 | 15 (10) | Headline text on the standard board |

- **Bold** is the glyph drawn twice, 1 LED apart horizontally, with 1 LED of extra letter spacing so letters don't merge.
- **Big** is the 5×7 font doubled vertically only: tall and condensed like a stadium scoreboard. Never double the width; it turns into blobs.
- Digits are tabular in every font (all bundled fonts are monospaced), so scores and prices don't jitter.
- Text is uppercase on the board except headlines, which keep the source's case in the clean style and go uppercase in LED style.
- **Later:** a hand-drawn condensed bold font (MIT, ours) at 14 and 20 rows could replace the scaled 5×7 if it looks better; the type ladder stays the same.

## Color

| Role | RGB | Used for |
| --- | --- | --- |
| Primary text | `#F0F0F5` | Symbols, names when no team color, rank box |
| Price / value | `#00E6E6` (cyan) | Stock prices |
| Up / winning | `#28E65A` | Change ▲, winning score in single-color fallbacks |
| Down / losing | `#FF3C32` | Change ▼, live dot |
| Secondary fact | `#FFD600` (yellow) | Market cap, lines (`NY -1.5`), situation |
| Muted | `#78788A` | `vs`, totals, ages, loser's final score, separators |
| Team / brand | The team's primary color, LED-safe | Team names, abbreviations, winning score, banner |
| Source tag | `#FF961E` block, black text | `AP`, `NPR`, `BBC` |

**LED-safe team colors.** Dark brand colors (navy, maroon, forest green) vanish on a black board. Lift them by scaling all three channels until the brightest is at least 200; if a team's two colors end up too close to black or to each other, use the secondary color or white. The source of team colors is ESPN's `color` / `alternateColor` per team (see `docs/logos.md`).

## Cards (standard board, 32 rows)

Row numbers are from the top. Each card has 1 LED of padding left and right. Widths are whatever the content needs; a card never wraps.

**Stock** — `$AAPL  $3.61T / ▲1.73% / $232.63`
1. Rank box (optional, watchlist position): 12×15 white outline at row 9, the digit in Title.
2. Logo: 24×24 at row 4 (see Logos).
3. Line 1, row 1: `$SYMBOL` in Title white, then market cap in Body yellow, 3 LEDs after.
4. Line 2, row 10: ▲ / ▼ 5×3 arrow and change % in Body, green or red.
5. Line 3, row 18: price in Big cyan.

**Upcoming game** — `[logo] vs [logo]  KNICKS / HEAT   DEC 18 / 8:00P / NY -1.5 / O/U 208.5`
1. Away logo, `vs` in Small muted, home logo: 22×22 each, centered vertically.
2. Team names stacked at rows 3 and 18 in Title, each in its LED-safe team color.
3. Info column, Body, rows 1 / 9 / 17 / 25: date, local start time, line (yellow), total or win probability (muted). The line comes from ESPN; the probability from Kalshi / Polymarket (`KC 64%`).

**Live game** — logos, then the score column, then status
1. Score column: away abbreviation (Title, team color) row 1 with record (Small) row 11; home at rows 17 / 27. Scores in Big at rows 1 and 17, right-aligned, the leader in team color.
2. Status column: red live dot + `Q3 4:12` (Body) at row 1; situation (`2ND & 5`, Title yellow) at row 12; possession or bases / outs (Small, orange or a sprite) at row 25.

**Final** — same score column; the loser's score muted; then a two-line winner banner in Big and the winner's team color (`GEORGIA / WINS`), centered. `F/OT` in Small under the scores when it went to overtime.

**Headline** — orange source tag block (Body bold, black) at row 3, age in Small muted at row 18; headline in the Headline font at row 9, one line, scrolling with the tape.

**Weather** — 11×11 pixel icon centered vertically; place (Body muted) row 1; temperature in Big row 10 with a 3×3 degree ring; `H45 L32` in Small row 26.

**World clock** — city (Body muted) row 1; time in Big row 11.

**Data the cards need that the item model doesn't have yet** (a Rust model change, ADR 0010; non-breaking, all optional):

| Item | New field | Source |
| --- | --- | --- |
| `Team` | `logo` (URL), `color` + `alternateColor`, `record`, `rank` | ESPN scoreboard: `team.logo`, `team.color`, `team.alternateColor`, `records[0].summary`, `curatedRank.current` |
| `GameItem` | `overtime: bool` | ESPN `status.period` vs regulation periods |
| `QuoteItem` | `name`, `marketCap`, `logo` (URL or logo key), `rank` (watchlist position) | Yahoo chart `meta`; market cap from a quote endpoint or left out; logo from `docs/logos.md` |

## Logos

Logos are what make the board look like the reference, and what will take the most care. `docs/logos.md` covers where they come from, the license question and the down-sampling pipeline. On the board:

- **Sizes:** 24×24 on stock cards, 22×22 per team on game cards, 14×14 on the compact board.
- **Look:** a 1-LED dark outline around the shape, colors limited to about 12, saturation lifted, nothing semi-transparent.
- **No logo yet or none found:** a placeholder that still looks designed: a lettermark tile in the brand color for stocks, a disc in the team colors with the abbreviation for teams. The mockup shows both.

## Clean style

- Same layout cells, drawn with crisp vector text (system UI font, tabular numerals), full-resolution logos and team / module accent colors.
- Dark glass background by default; respects the OS light / dark setting.

## Color meaning

| Meaning | RGB mode | Single-color mode |
| --- | --- | --- |
| Up / gain / winning | Green | ▲ arrow |
| Down / loss | Red | ▼ arrow |
| Live | Pulsing dot | Pulsing dot |
| Final | Dimmed, winner at full brightness | Same |
| Stale data | 50% brightness + a small raised dot right after the item (2 × 2 LEDs, at the top), so it can't be mistaken for the centred separator | Same |
| Changed value | Brief flash (300 ms) | Same |

## Motion

- Default scroll speed 32 LEDs per second on the standard board (cards are wider than text, so slower reads better); always whole-LED steps in LED style.
- Transitions are short (300–600 ms) and mechanical in feel: slide, push, wipe, pixel dissolve, flip-dot, typewriter. No bouncy easing.
- Interruptions (score change, final, big move) take over for at most 5 s, then the ticker resumes where it left off.
- Respect the OS "reduce motion" setting: paging instead of scrolling, no flashes, no flicker.

## Layouts by shape

| Shape | Layout | Example |
| --- | --- | --- |
| Strip (wider than 3:1) | One row of cards, horizontal scroll | The reference bars: stock, game, headline cards in a row |
| Column (taller than 1:3) | The same cards stacked, scrolling up | One card per 32-row slot |
| Board (in between) | Grid of cards, static or paged | A sportsbook board: games × spread / total / win % |

## Settings window

A normal, calm macOS / Windows settings window. Tabs: Layout, Appearance, Modules, Sources and keys, Profiles, About. A live preview strip at the top shows the ticker as it will look. Use the `frontend-design` plugin for the visual pass, and keep it native-feeling: no marketing styling.

## Accessibility

- Minimum LED text height 5 rows; warn in settings when the window is too small to read.
- WCAG AA contrast in the clean style and the settings window.
- Every setting reachable by keyboard; visible focus.

## References

Put mockups and screenshots in `docs/design-refs/` with a line each in its README. Real-world references worth studying: sportsbook odds boards, NYSE / Times Square tickers, transit departure signs, flip-dot displays, the Pi LED scoreboard projects in `docs/prior-art.md`.
