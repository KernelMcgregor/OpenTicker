# 33. A bold headline ladder from misc-fixed

Date: 2026-12-06

## Status
Accepted (#205; extends ADR 0003's bitmap fonts and #58's headline fitting)

## Context
News pages set a headline in the largest type the whole headline fits (#58): one line of 9x15, else two of Title, three of Body, four of Small. 9x15 is a thin font with 10-row capitals, so a short headline on the 32-row board sat in thin type with a lot of empty board around it, and longer ones dropped straight to small thin type. #205 asked whether to switch to Jersey 10 (OFL). The owner decided against it (no Greek or Cyrillic, a checked-in TTF conversion, a different look) and asked for a bolder ladder from the same public-domain X11 misc-fixed family instead, with short headlines filling the board.

## Decision
- **New fonts in `assets/fonts`, unchanged from xorg's misc-misc, public domain:** `10x20` (2-LED stems, 13-row capitals), `9x15B` (10-row capitals) and `7x13B` (9-row capitals). They are new rungs of the type ladder (`headlineXl`, `headlineL`, `headlineM`); 9x15 stays for placeholder tiles and as the fallback.
- **The headline ladder, largest first:**
  - 32 rows: 1 line of 10x20 (top row 6), 1 or 2 lines of 9x15B (row 9; rows 1 / 16), 1 or 2 of 7x13B (row 9; rows 3 / 16), up to 3 of bold Body (5x7 drawn twice with a 1-LED gap: row 13; rows 8 / 18; rows 2 / 12 / 22). Then the thin rungs as a last resort: 3 lines of Body, 4 of Small, with `...` only when nothing fits.
  - 16 rows: 1 line of 9x15B (row 1), 1 of 7x13B (row 2), 1 or 2 of bold Body (row 5; rows 1 / 9). Then 2 lines of Body, 2 of Small.
  - Lines sit so their capitals are centred on the board. A rung that needs fewer lines than it allows uses the layout for that many lines, so one line of a two-line rung is centred, not drawn at the top.
- **Fitting is unchanged:** the largest rung that fits, worked out once per layout; drawing only paints.
- **A rung is skipped when its font lacks a character in the headline**, because a missing glyph draws as the font's fallback character. If no rung has every character, the largest rung that fits is used, as before. 10x20 has every character 9x15 has for headlines. 9x15B and 7x13B have Latin-1, Latin Extended-A, modern Greek and basic Cyrillic. 7x13B lacks `Ѐ Ѝ` (U+0400, U+040D) and `‣ ․ ‥ ‧`. Both lack most of Cyrillic Extended, arrows and ▲▼.
- **Not used:** 9x18B, whose capitals are 10 rows like 9x15B's, so one line of it is never bigger than one line of 9x15B. Also 6x13B, whose letters are a full 6 LEDs wide with no gap between them (`HOUSE` reads as one block on the board). Three lines of a 13-row font don't fit 32 rows, so bold Body is the bold three-line rung.

## Consequences
- Every headline that fits bold Body reads as bold; only very long headlines on narrow boards fall back to thin Body and Small.
- The ticker bundle carries three more BDFs (about 1.4 MB of text, 267 kB gzipped for the whole ticker chunk) and parses them once at startup (about 37 ms).
- The news pictures in `docs/design-refs/cards/` show the old, thinner ladder. The unit tests now compare only their left block (tag, category, age); the headline is covered by the golden images.
- Bold Body draws `N` close to `M`, as the tag and Big already do; a hand-drawn bold small font (design.md, Type, Later) would fix both.
