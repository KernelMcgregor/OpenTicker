# 33. A bold headline ladder from misc-fixed

Date: 2026-12-06

## Status
Accepted (#205; extends ADR 0003's bitmap fonts and #58's headline fitting)

## Context
News pages set a headline in the largest type the whole headline fits (#58): one line of 9x15, else two of Title, three of Body, four of Small. 9x15 is a thin font with 10-row capitals, so a short headline on the 32-row board sat in thin type with a lot of empty board around it, and longer ones dropped straight to small thin type. #205 asked whether to switch to Jersey 10 (OFL). The owner decided against it (no Greek or Cyrillic, a checked-in TTF conversion, a different look) and asked for a bolder ladder from the same public-domain X11 misc-fixed family instead, with short headlines filling the board.

## Decision
- **New fonts in `assets/fonts`, unchanged from xorg's misc-misc, public domain:** `10x20` (2-LED stems, 13-row capitals), `9x15B` (10-row capitals) and `7x13B` (9-row capitals). They are new rungs of the type ladder (`headlineXl`, `headlineL`, `headlineM`); 9x15 stays for placeholder tiles and is no longer used for headlines.
- **The headline ladder, largest first:**
  - 32 rows: 1 line of 10x20 (top row 6), 1 or 2 lines of 9x15B (row 9; rows 1 / 16), 1 or 2 of 7x13B (row 9; rows 3 / 16), up to 3 of Title (6x10 bold: row 12; rows 7 / 17; rows 1 / 11 / 21). Then the thin rungs as a last resort: 3 lines of Body, 4 of Small, with `...` only when nothing fits.
  - 16 rows: 1 line of 9x15B (row 1), 1 of 7x13B (row 2). Then 2 lines of Body, 2 of Small.
  - Lines sit so their capitals are centred on the board. A rung that needs fewer lines than it allows uses the layout for that many lines, so one line of a two-line rung is centred, not drawn at the top.
- **Fitting is unchanged:** the largest rung that fits, worked out once per layout; drawing only paints.
- **A rung is skipped when its font lacks a character in the headline**, because a missing glyph draws as the font's fallback character. If no rung that fits has every character, the largest rung that fits is used, as before. Zero-width spaces and joiners, which feeds carry, are dropped from headlines first. 10x20 has the Latin, Greek and Cyrillic blocks, punctuation, currency signs, arrows and shapes that 9x15 has; it lacks about 340 of 9x15's code points elsewhere (some Lao, enclosed alphanumerics). 9x15B and 7x13B have Latin-1, Latin Extended-A, modern Greek and basic Cyrillic. 7x13B lacks `Ѐ Ѝ ѐ ѝ` (U+0400, U+040D, U+0450, U+045D) and `‣ ․ ‥ ‧`. Both lack most of Cyrillic Extended, arrows and ▲▼.
- **Not used:** 9x18B, whose capitals are 10 rows like 9x15B's, so one line of it is never bigger than one line of 9x15B. Also 6x13B, whose letters are a full 6 LEDs wide with no gap between them (`HOUSE` reads as one block on the board). Three lines of a 13-row font don't fit 32 rows, so Title (6x10 bold, as team names use) is the bold three-line rung. Bold Body (5x7 drawn twice) was tried and dropped: its `N` reads as `M` and its `Y` as `T` (#272). So no bold rung fits two lines on 16 rows, and long headlines there stay in thin Body.

## Consequences
- Short and medium headlines read bold and fill the board; long ones on 32 rows read as bold Title. Only very long headlines, and anything longer than one line on 16 rows, fall back to thin Body and Small.
- The ticker bundle carries three more BDFs (about 1.4 MB of text, 267 kB gzipped for the whole ticker chunk) and parses them once at startup (about 37 ms).
- The news pictures in `docs/design-refs/cards/` show the old, thinner ladder. The unit tests now compare only their left block (tag, category, age); the headline is covered by the golden images.
- A legible bold small font (#272; design.md, Type, Later) would give the 16-row board a bold two-line rung.
