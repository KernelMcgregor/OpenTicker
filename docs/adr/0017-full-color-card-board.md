# 17. A full-color, 32-row board of cards is the default look

Date: 2026-12-05

## Status
Accepted (supersedes the amber, single-line defaults in docs/design.md)

## Context
The owner shared the look they want (`docs/design-refs/reference-led-bars.png`): full-color LED bars where each item is a composed card (logo, stacked lines, one big number) rather than a line of text. The design up to now defaulted to a single amber color and a one-line strip (`paintStrip`), with logos only above 16 rows. That can't produce the reference.

## Decision
- **Full RGB is the default color mode**; single color (amber, red, green, white) stays a setting.
- **Square dots, 22% gap, unlit 5%** are the default LED style; round dots stay a setting. Flat, no glow (ADR 0013, unchanged).
- **The default board is 32 LED rows**, with a 16-row compact board for thin windows and a 64-row tall board later. The window height sets the LED size.
- **Items are drawn as cards** (stock, upcoming, live, final, headline, weather, clock) with the layouts, type ladder and colors in `docs/design.md`. The type ladder uses the bundled public-domain fonts, scaled by whole numbers; the big type is 5×7 doubled in height and bolded.
- The working reference is `docs/design-refs/board-mockup.html`.

## Consequences
- The layout engine (Phase 7) and the game and quote layouts (Phases 5 and 6) build cards, not a sentence. `paintStrip` stays as the compact board's starting point.
- The item model gains optional fields the cards need (team logo, colors, record, rank; quote name, market cap, logo, rank). Non-breaking, through the Rust model (ADR 0010).
- Logos become a first-class part of the look: see ADR 0018 and `docs/logos.md`.
- Golden images for the renderer are re-recorded once against the new defaults.
