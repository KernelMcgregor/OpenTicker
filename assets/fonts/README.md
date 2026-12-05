# assets/fonts

Bitmap fonts (BDF) for the LED renderer, at fixed row heights: about 5–6, 7, 8, 10 and 15–16 rows; the renderer uses the tallest that fits (docs/design.md). Public domain or OFL only, with each font's license file next to it (`<font>.LICENSE`). Candidates: X11 misc-fixed (4×6, 5×7, 6×10, public domain), trip5/Matrix-Fonts (8-row), an OFL 5×8 dot-matrix font. Check each license before adding.

| Font | Rows | License | Source |
| --- | --- | --- | --- |
| `4x6.bdf` | 6 (capitals 5) | Public domain | X11 misc-fixed, [xorg/font/misc-misc](https://gitlab.freedesktop.org/xorg/font/misc-misc) |
| `5x7.bdf` | 7 | Public domain | X11 misc-fixed |
| `5x8.bdf` | 8 | Public domain | X11 misc-fixed |
| `6x10.bdf` | 10 | Public domain | X11 misc-fixed |
| `9x15.bdf` | 15 (the 16-row slot) | Public domain | X11 misc-fixed |

All are monospaced, so digits are tabular and scores and prices don't jitter. There's no public-domain 16-row font in misc-fixed; 9x15 fills that slot. `packages/core` parses them with `parseBdf`.
