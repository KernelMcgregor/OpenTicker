# Design references

Visual targets for the ticker and the settings window: mockups, screenshots and photos of real signs. They are pictures, not code to copy. The rules live in `docs/design.md`; these files show what those rules look like together.

| File | What it is |
| --- | --- |
| `compositor-v1.png` | The first Canvas 2D compositor (#21), headless Chrome at 2×: a 16-row amber strip in 9x15, an 8-row strip in 5x7, RGB mode with arrows and a weather sprite, single-color green, and square dots. Default style: round dots, 20% gap, glow 0.6, unlit 8%. |
| `clean-v1.png` | The clean style (#22) under the LED style, from the same layout calls (headless Chrome at 2×): the same cells, so each item starts at the same x; system UI font, left-aligned in its cell, tabular digits. |
| `playground-v1.png` | The renderer playground (#24, `pnpm playground`): every style and size of the demo items, scrolling (headless Chromium at 2×). |
| `reference-led-bars.png` | The owner's target look (2026-12-05): two full-color LED bars of cards — stocks (rank box, logo, `$AAPL`, market cap, change, big price) and games (logos, team names in team color, date / time / line, big scores, a winner banner). ADR 0014. |
| `board-mockup.html` | A working mockup of four looks (Cards, Broadcast flips, Two-band tape, Sportsbook board; ADR 0017) and of that look with the repo's real bitmap fonts: channels with the vertical side label and slide-up, every game state (pre-game with odds, mixed, all live, all final), news pages with fade / dissolve / wipe, stocks, crypto, weather, clocks, flight overhead, launch countdown and bet tracking, on the 32- and 16-row boards. Drop real logo files on it to see them through the LED logo pipeline. Open it in a browser. |
