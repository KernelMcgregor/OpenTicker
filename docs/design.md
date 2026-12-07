# Design brief

How Open Ticker looks and moves. Required reading for any work in the renderer, the ticker window or the settings window. Behaviour is in `docs/spec.md`; this file is about the look.

## The idea in one line

A real LED sign on your desktop: the sportsbook board, the stock-exchange crawl, the subway departure sign. Pixel-exact, bright, calm.

## The target

`docs/design-refs/reference-led-bars.png` is the look we're building: a full-color LED bar made of **cards**. Each card is a logo, a stack of short lines, and one big number. `docs/design-refs/board-mockup.html` is a working mockup with the repo's real fonts: channels, every game state (pre-game, mixed, all live, all final), news pages, and a logo drop-in that runs the LED logo pipeline on real logo files. Open it in a browser. Every card state and board frame in it is also rendered as pictures in `docs/design-refs/cards/` and `docs/design-refs/board/`, indexed by phase in `docs/design-refs/README.md`: **agents building a card, channel or look read those pictures** (and compare their golden images with the pixel references) instead of the HTML.

What makes the reference work, and what we copy:

1. **Full color on black.** Team colors, green / red for moves, cyan prices, yellow secondary facts, white for everything else. Not a single amber color.
2. **A tall board.** About 32 LED rows, so a card can stack two or three lines next to a 24-row logo.
3. **Cards, not a sentence.** Each item is a small composed block (logo + stacked text + big number), separated by space, not a line of text with dots between.
4. **One big number per card.** Price, score or banner in tall, condensed, bold digits about 14 rows high.
5. **Pixel logos.** Real logos down-sampled to 24×24 LEDs, with strong colors and a dark outline so they read on black.
6. **Hierarchy by size and color, not by boxes.** The only boxes are the rank box on a stock and the source tag on a headline.

## LED style (default)

- **Grid first.** Everything sits on whole LEDs. No anti-aliased text, no half-pixel offsets, no smooth gradients inside a glyph.
- **Full RGB by default** (ADR 0017). Single color (amber `#FFB000`, red, green, white) stays a setting. In single-color mode, meaning comes from shape and position, never from hue.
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
| **Tall** | 64 | Square and full-screen windows | The Sportsbook board look: odds grid for games, two shelves of cards for everything else |

The layout engine picks the board from the window's aspect ratio (spec 1.1.2) and the user can lock it in Settings.

## Type

Every size comes from the bundled public-domain bitmap fonts (`assets/fonts`, X11 misc-fixed), used as is or scaled by whole numbers.

| Role | Font | Rows (cap height) | Used for |
| --- | --- | --- | --- |
| **Big** | 5×7, height ×2, bold | 14 (12) | Prices, scores, temperatures, times, winner banners |
| **Title** | 6×10, bold | 10 (7) | Symbols (`$AAPL`), team names and abbreviations, situation (`2ND & 5`) |
| **Body** | 5×7 | 7 (6) | Change %, market cap, date, time, line, period and clock |
| **Small** | 4×6 | 6 (5) | Records (`11-0`), ages (`12M`), high / low, `vs` |
| **Headline XL** | 10×20 (bold) | 20 (13) | A short headline, one line, standard board |
| **Headline L** | 9×15B | 15 (10) | One or two lines of headline; one line on the compact board |
| **Headline M** | 7×13B | 13 (9) | One or two lines of a longer headline |
| **Headline** | 9×15 | 15 (10) | Placeholder tiles' letters (no longer used for headlines) |

The headline rungs and the order they're tried in are under News pages (ADR 0033).

- **Bold** is the glyph drawn twice, 1 LED apart horizontally, with 1 LED of extra letter spacing so letters don't merge.
- **Big** is the 5×7 font doubled vertically only: tall and condensed like a stadium scoreboard. Never double the width; it turns into blobs.
- Digits are tabular in every font (all bundled fonts are monospaced), so scores and prices don't jitter.
- **Change arrows** (▲ ▼) are a 5×3 sprite in the up / down color, never a font glyph: 4×6 has none, and every card uses the same arrow.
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

## Looks

The same channels and data can be shown four ways (ADR 0020). The user picks a look in Settings; the default follows the window's shape. The MVP builds **Cards** only (ADR 0021); the other three come in build-plan phase 8.

| Look | Modeled on | How it moves | Best for |
| --- | --- | --- | --- |
| **Cards** (default for strips) | The reference bars | Each channel scrolls once, stops with its last card at the right edge, holds 1.6 s, then the board slides up to the next channel | A strip across the top of the screen |
| **Broadcast flips** | ESPN's BottomLine, which shows scores "push-then-scroll" and later moved to two-line "flips" | Each channel is cut into full-width pages of matchups / cards, spaced evenly; a page holds 4.5 s, then flips up to the next | Wide strips; easiest to read at a glance |
| **Two-band tape** | CNBC's two tickers, the Times Square zipper | Headlines loop on the top band, every other channel loops on the bottom band behind a colored channel chip; both bands loop seamlessly and never stop | Glancing; maximum information density |
| **Sportsbook board** (default for square and full-screen windows) | Vegas LED odds boards: rotation numbers, two team rows per game, columns per market | 64 rows: header row, then games with ROT, TEAM, SCR, STATUS, SPRD, TOTAL, WIN columns; pages flip up. Non-sports channels show two shelves of cards | A square or tall window, a second monitor |

**Never a black bar.** No look lets the board run out into black:
- Scrolling stops when the end of the channel reaches the right edge, not when it leaves the screen; a channel shorter than the board is centered and held.
- Pages spread their cards evenly across the full width.
- The tape loops each band end to end, with no gap.
- Channel changes slide the next channel in as the last one leaves, so both are on screen during the move.

## Channels

The board plays **channels**, one at a time (ADR 0019). A channel is one module or league: NEWS, NFL, NCAAF, NBA, NCAAB, NHL, MLB, STOCKS, CRYPTO, WEATHER, TIMES, OVERHEAD, MY BETS. The user picks which channels play and in what order.

- **Side label:** the left 10 columns (8 on the compact board) are a solid block in the channel's color with its name in black, set vertically in the 4×6 font, reading bottom to top. On the compact board it uses a short name (`CFB`, `CBB`, `MKT`, `WX`). Each plugin declares its channel's name (up to 8 letters), short name (up to 4) and color in `plugin.json` (`channel`); one without shows its module's name in white. A plugin that labels its groups plays one channel per group, such as the scores plugin's one per league (ADR 0032).
- **Content:** to the right of the label, 2 columns in. Score and market channels scroll their cards across once; news shows one story at a time.
- **Change of channel:** when the last card has held at the right edge (1.6 s; a channel that fits the board is centered and held 4.5 s), or the last story has faded, the whole board, label included, **slides up** one row at a time over about 0.55 s, and the next channel rises in with its first card already in place.
- Empty channels are skipped (no games today, markets closed with nothing configured). A channel with live games can be set to repeat until nothing is live.

## Cards (standard board, 32 rows)

Row numbers are from the top. Each card has 1 LED of padding left and right. Widths are whatever the content needs; a card never wraps. **A logo always stands alone:** no team name or abbreviation next to it. Under a team logo goes only the rank (yellow, colleges) and record in Small. Abbreviations appear only inside odds text (`BUF -2.5`) and on placeholders.

**Game (matchup)**: the two teams of a game always sit **inside one frame**, away on top and home below, the way a sportsbook board or an out-of-town scoreboard lists them. Games are never laid out side by side as logo, score, logo, score (it reads as four unrelated things).
1. Frame: a 1-LED rectangle in `#2C2C36` around the whole matchup, full board height; 7 LEDs between matchups.
2. Left column: away logo 14×14 at row 1, home logo 14×14 at row 17.
3. **Pre-game:** next to each logo, that team's rank and record (Small), its own spread (Body yellow: `-2.5` / `+2.5`) and its win probability (Body cyan: `57%` / `43%`), like two lines on a betting board. Right column: start time in Title (row 2), day and network in Small (row 14), `O/U 48.5` in Body (row 23).
4. **Live:** each team's score in Big beside its logo (rows 1 and 17); the ball sprite after the score of the team with possession. Right column: red live dot (pulsing: 4 brightness steps down to 25% and back every 1.2 s; still with reduced motion) + period and clock (Body, row 1), situation in Title yellow (row 11), detail in Small muted (row 24). **Red zone** (`redZone`): both situation lines turn red (`#FF3C32`), the down and distance (`2ND & 5`) and the yard line (`AT KC 14`); nothing else changes. **Baseball** adds, 4 LEDs after the inning on row 1, the bases as a diamond of 5×5 bases (a taken base filled yellow, an empty one outlined muted), then three 3×3 out lights (white per out, unlit in the frame color); on the one-line card, the same 5×5 bases, the diamond's top level with the status text (rows 4–11), then 2×2 lights centered on it (rows 7–8). Drawn from the item's `bases` and `outs`, never from the league.
5. **Final:** the loser's score muted, a small white arrow after the winner's score; `FINAL`, `F/OT`, or the final's own note (`F/SO`, `F/10`) in Title. A followed team's win can add the two-line banner card after the matchup.
6. **One-line matchup** (16-row boards and the tape look): away logo, `27 - 24`, home logo, status, inside a 16-row frame. The dash between the scores makes it read as one result.
7. **Not played as scheduled** (ADR 0030): the logos and the frame, then the status label (`PPD`, `CANC`) in Title muted at row 11, where the score goes. No score, time, record or line. On the one-line matchup: away logo, `@`, home logo, the label in Title muted where the start time goes.

**Stock**: rank box (optional) 12×15; logo 24×24; `$SYMBOL` in Title white + market cap in Body yellow (row 1); arrow and change % in Body green / red (row 10); price at row 17 as a small Body `$` top-aligned, then the digits in Big cyan. Never scale the `$` itself; doubled, it turns into a smudge.

**Crypto**: the stock card without the rank box; the coin's name in Small muted after the symbol, and `24H` after the change.

**Weather**: 11×11 pixel icon; place (Body muted) row 1; temperature in Big row 10 with a 3×3 degree ring; `H45 L32` in Small row 26.

**World clock**: city (Body muted) row 1; time in Big row 10, live; day in Small row 26.

**Flight overhead** (see `docs/ideas.md`): plane sprite and a direction arrow (from you to the plane) with its compass point; `JFK → ATL` in Title; airline and flight number in Body cyan; altitude and distance in Body muted; aircraft type in Small.

**Portfolio: summary** (later, see `docs/ideas.md`): framed. Portfolio name in Body muted (row 1); value in Big white with the small `$` (row 10); arrow and today's change in dollars (Body) and `0.72% TODAY` (Small), green / red. Row 27: allocation bar 3 LEDs tall, one segment per holding in whole LEDs, 1-LED gaps, in a fixed categorical order (blue, teal, orange, lavender), largest first.

**Portfolio: holding**: logo 24×24; symbol in Title + shares held in Body muted; today's P/L in Title and its percent in Body, green / red; `TOTAL +$9,840 +142%` in Small (gain since cost basis). Shown after its portfolio card, largest move first.

**Privacy mode** (per portfolio, on by default for a new one): no dollar amount or share count is ever drawn; value becomes five dim dots, changes are percent only. The board is always on top and visible to anyone walking by.

**Fantasy: head-to-head** (later, see `docs/ideas.md`): framed like a game matchup, your team on top. Each row: a 14×14 avatar tile in the team's color with its two-letter tag (Sleeper avatars when set), team name in Body white, `2 LIVE · 3 LEFT` in Small muted; points in Big, the leader's green. Right column: `UP 5.7` / `DN 5.7` in Body green / red, `PROJ 121-112` in Small muted, win chance in Small cyan.

**Fantasy: starter**: one card per starter, in lineup order after the head-to-head. Position tag 15×11 in the position's color (QB pink, RB teal, WR blue, TE orange, K lavender, DEF brown, FLEX grey) with the player's NFL team logo under it; name in Title; game state in Body (red live dot and clock while live, muted `FINAL`, or kickoff time); stat line in Small muted (`2 TD 241 YD`); points in Big cyan. A scoring play adds `+6.0` in Body yellow for 10 s. A player yet to play is dimmed, showing kickoff and projection.

**Transit departures** (later): a station sign for one stop and direction. Line bullet 20×20: a round bullet in the line's color for NYC (letter or number in Title), a square tile for DC Metro (`RD`, `OR`, `SV`, `BL`...). Destination in Title, stop in Body muted, direction or car count in Small. The next train's minutes in Big (yellow at 2 minutes or less), `MIN` in Small, the two after it in Body muted. Line colors are the agencies' published colors, not recolored.

**Transit: leave now**: line bullet; `LEAVE IN` in Body muted, minutes in Big yellow, `5:42P TO 8 AV · WALK 5 MIN` in Small. Minutes = next catchable departure − your walk time.

**Transit: service alert**: line bullet; `SERVICE ALERT` in Body red, the alert's header text in Title (text only, length-capped). Only for lines you follow.

**My bet** (later, see `docs/ideas.md`): team logo; pick in Title (`BUF -2.5`); odds and stake in Body muted; game state in Body muted; status in Title: `COVERING` green, `NEEDS 14` yellow, `LOSING` red, `WON +$28.75` green.

## News pages

News never scrolls a long headline past the reader. Each story is a **page** that fills the visible width, is held whole, then changes.

- **Left block:** a source tag (orange is the default; red for breaking) in Body bold black on the category color, with the category in Small (row 17) and the age in Small muted (row 25).
- **Headline:** uppercase and bold, in the largest type in which the whole headline fits the width left (ADR 0033), so a short headline fills the board:
  - **32 rows:** 1 line of Headline XL (row 6), else 1 or 2 lines of Headline L (row 9; rows 1 / 16), else 1 or 2 of Headline M (row 9; rows 3 / 16), else up to 3 of Title (row 12; rows 7 / 17; rows 1 / 11 / 21).
  - **16 rows:** 1 line of Headline L (row 1), else 1 of Headline M (row 2). No bold type fits two lines in 16 rows and stays readable (bold Body turns `N` into `M`), so longer headlines go to the thin rungs.
  - Then, as a last resort, the thin rungs: 3 lines of Body (rows 2 / 12 / 22) and 4 of Small on 32 rows, 2 of Body (rows 0 / 8) and 2 of Small on 16, with `...` only when nothing fits.
  - Lines are placed so their capitals sit centred on the board. A rung whose font lacks a character in the headline is skipped; if no rung that fits has them all, the largest that fits is used. Zero-width characters are dropped.
  - The width depends on the window, so this is decided when the page is laid out, once; drawing only paints.
- **Timing:** hold 5 s (longer for longer headlines: +1 s per 40 characters, up to 9 s), then change.
- **Change:** a fade in 6 brightness steps out and in (0.45 s each), the default. Settings offer pixel dissolve and wipe-up. Reduced motion: cut, no animation.
- **Category colors:** BREAKING red, US white, POLITICS lavender (deliberately neither party color), WORLD teal, BUSINESS green, TECH blue, SPORTS orange. TOP stories, and headlines with no category (or one this version doesn't know), use the default orange tag.
- Clicking the board while a story is shown opens it.

**Data the cards need that the item model doesn't have yet** (a Rust model change, ADR 0010; non-breaking, all optional):

| Item | New field | Source |
| --- | --- | --- |
| `Team` | `logo` (URL), `color` + `alternateColor`, `record`, `rank` | ESPN scoreboard: `team.logo`, `team.color`, `team.alternateColor`, `records[0].summary`, `curatedRank.current` |
| `GameItem` | `overtime: bool` | ESPN `status.period` vs regulation periods |
| `QuoteItem` | `name`, `marketCap`, `logo` (URL or logo key), `rank` (watchlist position), `crypto` (a coin: the Crypto card) | Yahoo chart `meta` (`instrumentType` `CRYPTOCURRENCY`); market cap from a quote endpoint or left out; logo from `docs/logos.md` |

## Logos

Logos are what make the board look like the reference, and what will take the most care. `docs/logos.md` covers where they come from, the license question and the down-sampling pipeline. On the board:

- **Sizes:** 24×24 on stock cards, 22×22 per team on game cards, 14×14 on the compact board.
- **Look:** a 1-LED dark outline around the shape, colors limited to about 12, saturation lifted, nothing semi-transparent.
- **No logo yet or none found:** a placeholder that still looks designed: a lettermark tile in the brand color for stocks, a disc in the team colors with the abbreviation for teams. The mockup shows both. A disc's letters are white, or black when white's contrast with the fill is under 3:1 (WCAG), as on a team with no colors (neutral gray) or a light one (gold).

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
| Changed value | Brief flash (300 ms): the value's lit LEDs go white, then back (a quote's price) | Same |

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
