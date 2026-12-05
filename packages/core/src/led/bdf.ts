/** One character's bitmap, in a BDF font's terms. */
export interface Glyph {
  /** How far the pen moves after this glyph, in LEDs. */
  readonly advance: number;
  /** Bounding box of the bitmap, in LEDs. */
  readonly width: number;
  readonly height: number;
  /** Offset of the bitmap's left edge from the pen. */
  readonly xOffset: number;
  /** Offset of the bitmap's bottom edge from the baseline (negative = below it). */
  readonly yOffset: number;
  /** One bitmask per row, top first; bit `width - 1` is the leftmost LED. */
  readonly rows: readonly number[];
}

/** A parsed bitmap font. Parse once with {@link parseBdf}, then draw with `drawText`. */
export interface BitmapFont {
  readonly name: string;
  /** LEDs above the baseline. */
  readonly ascent: number;
  /** LEDs below the baseline. */
  readonly descent: number;
  /** Line height: ascent plus descent. */
  readonly height: number;
  readonly glyphs: ReadonlyMap<number, Glyph>;
  /** The glyph for a code point, or the font's fallback for ones it doesn't have. */
  glyph(codePoint: number): Glyph | undefined;
}

function numbers(line: string): number[] {
  return line.trim().split(/\s+/).slice(1).map(Number);
}

/**
 * Parses a BDF font (the format the Pi LED sign projects use) into glyph bitmaps. Missing
 * characters fall back to the font's `DEFAULT_CHAR`, then to `?`.
 */
export function parseBdf(text: string): BitmapFont {
  const lines = text.split(/\r?\n/);
  if (!lines[0]?.startsWith("STARTFONT")) throw new Error("not a BDF font");

  let name = "";
  let ascent = 0;
  let descent = 0;
  let defaultChar: number | undefined;
  const glyphs = new Map<number, Glyph>();

  let encoding = -1;
  let advance = 0;
  let bbx = [0, 0, 0, 0];
  let rows: number[] | null = null;

  for (const line of lines) {
    const keyword = line.split(" ", 1)[0];
    if (rows) {
      if (keyword === "ENDCHAR") {
        const [width = 0, height = 0, xOffset = 0, yOffset = 0] = bbx;
        if (encoding >= 0) glyphs.set(encoding, { advance, width, height, xOffset, yOffset, rows });
        rows = null;
      } else {
        // Each row is hex, padded to whole bytes; keep only the `width` leftmost bits.
        const hex = line.trim();
        rows.push(Number.parseInt(hex, 16) >>> (hex.length * 4 - (bbx[0] ?? 0)));
      }
      continue;
    }
    switch (keyword) {
      case "FONT":
        name = line.slice(5).trim();
        break;
      case "FONT_ASCENT":
        ascent = numbers(line)[0] ?? 0;
        break;
      case "FONT_DESCENT":
        descent = numbers(line)[0] ?? 0;
        break;
      case "DEFAULT_CHAR":
        defaultChar = numbers(line)[0];
        break;
      case "ENCODING":
        encoding = numbers(line)[0] ?? -1;
        break;
      case "DWIDTH":
        advance = numbers(line)[0] ?? 0;
        break;
      case "BBX":
        bbx = numbers(line);
        break;
      case "BITMAP":
        rows = [];
        break;
    }
  }

  const fallback =
    (defaultChar === undefined ? undefined : glyphs.get(defaultChar)) ?? glyphs.get(0x3f);
  return {
    name,
    ascent,
    descent,
    height: ascent + descent,
    glyphs,
    glyph: (codePoint) => glyphs.get(codePoint) ?? fallback,
  };
}
