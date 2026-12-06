# assets/fonts

Bitmap fonts (BDF) for the LED renderer. Public domain or OFL only, with each font's license file next to it (`<font>.LICENSE`).

The X11 misc-fixed fonts are the type ladder (`docs/design.md`, Type; `packages/core/src/led/type.ts`): Small 4x6, Body 5x7, Title 6x10 bold, Headline 9x15, and Big, 5x7 doubled in height and bold. #120 compared the public-domain and OFL sign fonts against them and found none better. Whether headlines use Jersey 10 (OFL) instead of 9x15 is pending the owner's decision in #205. 5x8 isn't in the ladder; it stays as a public-domain spare that the font tests cover.

| Font | Rows | License | Source |
| --- | --- | --- | --- |
| `4x6.bdf` | 6 (capitals 5) | Public domain | X11 misc-fixed, [xorg/font/misc-misc](https://gitlab.freedesktop.org/xorg/font/misc-misc) |
| `5x7.bdf` | 7 | Public domain | X11 misc-fixed |
| `5x8.bdf` | 8 | Public domain | X11 misc-fixed |
| `6x10.bdf` | 10 | Public domain | X11 misc-fixed |
| `9x15.bdf` | 15 (the 16-row slot) | Public domain | X11 misc-fixed |

All are monospaced, so digits are tabular and scores and prices don't jitter. There's no public-domain 16-row font in misc-fixed; 9x15 fills that slot. `packages/core` parses them with `parseBdf`.
