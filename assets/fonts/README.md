# assets/fonts

Bitmap fonts (BDF) for the LED renderer. Public domain or OFL only, with each font's license file next to it (`<font>.LICENSE`).

The X11 misc-fixed fonts are the type ladder (`docs/design.md`, Type; `packages/core/src/led/type.ts`): Small 4x6, Body 5x7, Title 6x10 bold, Headline 9x15, and Big, 5x7 doubled in height and bold. #120 compared the public-domain and OFL sign fonts against them and found none better. News headlines use the bold members of the same family, 10x20, 9x15B and 7x13B (#205, ADR 0033); the owner chose them over Jersey 10. 5x8 isn't in the ladder; it stays as a public-domain spare that the font tests cover.

| Font | Rows | License | Source |
| --- | --- | --- | --- |
| `4x6.bdf` | 6 (capitals 5) | Public domain | X11 misc-fixed, [xorg/font/misc-misc](https://gitlab.freedesktop.org/xorg/font/misc-misc) |
| `5x7.bdf` | 7 | Public domain | X11 misc-fixed |
| `5x8.bdf` | 8 | Public domain | X11 misc-fixed |
| `6x10.bdf` | 10 | Public domain | X11 misc-fixed |
| `9x15.bdf` | 15 (the 16-row slot) | Public domain | X11 misc-fixed |
| `10x20.bdf` | 20 (capitals 13, 2-LED stems) | Public domain | X11 misc-fixed |
| `9x15B.bdf` | 15 (capitals 10), bold | Public domain | X11 misc-fixed |
| `7x13B.bdf` | 13 (capitals 9), bold | Public domain | X11 misc-fixed |

All are monospaced, so digits are tabular and scores and prices don't jitter. There's no public-domain 16-row font in misc-fixed; 9x15 fills that slot. 9x15B and 7x13B have fewer characters than 9x15 (no Cyrillic Extended, arrows or ▲▼; 7x13B also lacks `Ѐ Ѝ ‣ ․ ‥ ‧`), so a headline with one they lack skips that rung. `packages/core` parses them with `parseBdf`.
