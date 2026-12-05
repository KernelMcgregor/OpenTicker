# Design brief

How Open Ticker looks and moves. Required reading for any work in the renderer, the ticker window or the settings window. Behaviour is in `docs/spec.md`; this file is about the look.

## The idea in one line

A real LED sign on your desktop: the sportsbook board, the stock-exchange crawl, the subway departure sign. Pixel-exact, bright, calm.

## LED style (default)

- **Grid first.** Everything sits on whole LEDs. No anti-aliased text, no half-pixel offsets, no smooth gradients inside a glyph.
- **Dots, not squares by default.** Round dots with a small gap (default gap = 20% of pitch). Square dots are a setting.
- **Unlit LEDs are visible.** Default unlit brightness 8%, so the board reads as hardware even when empty.
- **Flat dots by default.** No glow unless the user turns it on (ADR 0013). When on, it is one soft bloom layer at low opacity; if it makes text harder to read, it's too strong.
- **Color modes:** single color (amber `#FFB000` default, red, green, white) or full RGB. In single-color mode, meaning comes from shape and position, never from hue.
- **Fonts:** bitmap fonts at fixed row heights: about 5–6, 7, 8, 10 and 15–16 rows (the bundled X11 misc-fixed sizes are 4×6, 5×7, 5×8, 6×10 and 9×15). Use the tallest font that fits the window's LED rows. Numbers use a tabular (fixed-width) font so scores and prices don't jitter as they change.
- **Icons:** hand-drawn pixel sprites (8×8, 16×16) for weather, possession, bases, arrows. Team logos are down-sampled at load time and only shown at 16 rows or more.
- **Separators:** a 1-LED gap plus a dim dot or a group label (`NFL`, `MARKETS`, `NEWS`) between modules.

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

- Default scroll speed 40 LEDs per second; always whole-LED steps in LED style.
- Transitions are short (300–600 ms) and mechanical in feel: slide, push, wipe, pixel dissolve, flip-dot, typewriter. No bouncy easing.
- Interruptions (score change, final, big move) take over for at most 5 s, then the ticker resumes where it left off.
- Respect the OS "reduce motion" setting: paging instead of scrolling, no flashes, no flicker.

## Layouts by shape

| Shape | Layout | Example |
| --- | --- | --- |
| Strip (wider than 3:1) | One row, horizontal scroll | `NYG 21  DAL 17  Q3 4:12  2nd & 5 at DAL 14` |
| Column (taller than 1:3) | Stacked cards, scrolling up | One game, quote or headline per card |
| Board (in between) | Grid of cards, static or paged | A sportsbook board: games × spread / total / win % |

## Settings window

A normal, calm macOS / Windows settings window. Tabs: Layout, Appearance, Modules, Sources and keys, Profiles, About. A live preview strip at the top shows the ticker as it will look. Use the `frontend-design` plugin for the visual pass, and keep it native-feeling: no marketing styling.

## Accessibility

- Minimum LED text height 5 rows; warn in settings when the window is too small to read.
- WCAG AA contrast in the clean style and the settings window.
- Every setting reachable by keyboard; visible focus.

## References

Put mockups and screenshots in `docs/design-refs/` with a line each in its README. Real-world references worth studying: sportsbook odds boards, NYSE / Times Square tickers, transit departure signs, flip-dot displays, the Pi LED scoreboard projects in `docs/prior-art.md`.
