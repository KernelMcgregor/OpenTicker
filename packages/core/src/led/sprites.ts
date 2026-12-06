import type { Icon } from "../generated/Icon";
import type { Framebuffer, Rgb } from "./framebuffer";
import { COLORS } from "./palette";

/**
 * Sprite colors by palette key; a new color gets a new key here (sprites belong to the renderer,
 * so plugins never add any). `#` is the board color. In single-color mode every lit pixel takes
 * the board color instead, so meaning comes from shape, never hue (docs/design.md).
 */
const PALETTE: Readonly<Record<string, Rgb | "board">> = {
  "#": "board",
  Y: [255, 196, 0], // sun, lightning
  W: [230, 230, 235], // cloud, moon, snow
  B: [70, 150, 255], // rain
  S: [140, 140, 150], // fog
  G: COLORS.up,
  R: COLORS.down,
  N: [170, 95, 40], // ball
};

/** A small pixel image drawn on whole LEDs. Make one with {@link sprite}. */
export interface Sprite {
  readonly width: number;
  readonly height: number;
  /** Lit pixels, with their palette key. */
  readonly pixels: readonly { readonly x: number; readonly y: number; readonly key: string }[];
}

/** Parses a sprite from rows of characters: `.` is off, anything else a palette key. */
export function sprite(rows: readonly string[]): Sprite {
  const width = rows[0]?.length ?? 0;
  if (rows.length === 0 || width === 0) throw new Error("sprite is empty");
  if (rows.some((row) => row.length !== width)) throw new Error("sprite rows aren't rectangular");
  const pixels = [];
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < width; x++) {
      const key = rows[y]?.[x] ?? ".";
      if (key === ".") continue;
      if (!(key in PALETTE)) throw new Error(`sprite uses "${key}", which isn't in the palette`);
      pixels.push({ x, y, key });
    }
  }
  return { width, height: rows.length, pixels };
}

export interface DrawSpriteOptions {
  /** Single-color mode: every lit pixel in this color. */
  readonly color?: Rgb;
  /** RGB mode: the color for `#` pixels (white if not given). */
  readonly boardColor?: Rgb;
  /** Scales every pixel's color, 0 to 1 (stale items draw at 0.5). */
  readonly brightness?: number;
}

const WHITE: Rgb = [255, 255, 255];

/** The color a sprite pixel with palette `key` is drawn in, under `options`. */
export function pixelColor(key: string, options: DrawSpriteOptions = {}): Rgb {
  const entry = PALETTE[key];
  // sprite() only accepts palette keys, so `entry` is always defined; the check is for the types.
  const color =
    options.color ??
    (entry === "board" || entry === undefined ? (options.boardColor ?? WHITE) : entry);
  const k = options.brightness ?? 1;
  return k === 1 ? color : [color[0] * k, color[1] * k, color[2] * k];
}

/** Draws `s` with its top-left at (`x`, `y`), on whole LEDs, clipped to the board. */
export function drawSprite(
  fb: Framebuffer,
  x: number,
  y: number,
  s: Sprite,
  options: DrawSpriteOptions = {},
): void {
  const left = Math.floor(x);
  const top = Math.floor(y);
  for (const p of s.pixels) {
    const color = pixelColor(p.key, options);
    fb.set(left + p.x, top + p.y, color);
  }
}

/** Weather icons, 8 x 8, by the names `WeatherItem.icon` uses. */
export const WEATHER = {
  sun: sprite([
    "...Y....",
    ".Y.Y.Y..",
    "..YYY...",
    "YYYYYYY.",
    "..YYY...",
    ".Y.Y.Y..",
    "...Y....",
    "........",
  ]),
  moon: sprite([
    "..WWW...",
    ".WW.....",
    "WW......",
    "WW......",
    "WW......",
    ".WW.....",
    "..WWW...",
    "........",
  ]),
  cloud: sprite([
    "........",
    "...WW...",
    "..WWWW..",
    ".WWWWWW.",
    "WWWWWWWW",
    "WWWWWWWW",
    "........",
    "........",
  ]),
  "partly-cloudy": sprite([
    ".Y.Y....",
    "..YY....",
    "YYYYWW..",
    "..YWWWW.",
    ".YWWWWWW",
    ".WWWWWWW",
    "........",
    "........",
  ]),
  rain: sprite([
    "...WW...",
    "..WWWW..",
    ".WWWWWW.",
    "WWWWWWWW",
    "........",
    ".B..B..B",
    "B..B..B.",
    "........",
  ]),
  snow: sprite([
    "...WW...",
    "..WWWW..",
    ".WWWWWW.",
    "WWWWWWWW",
    "........",
    ".W...W..",
    "...W...W",
    ".W...W..",
  ]),
  storm: sprite([
    "...WW...",
    "..WWWW..",
    ".WWWWWW.",
    "WWWWWWWW",
    "...YY...",
    "..YY....",
    "..YYYY..",
    "....Y...",
  ]),
  fog: sprite([
    "........",
    "SSSSSS..",
    "........",
    "..SSSSSS",
    "........",
    "SSSSSS..",
    "........",
    "..SSSSSS",
  ]),
} as const satisfies Record<Exclude<Icon, "unknown">, Sprite>;

/**
 * The weather icon named `name`, or `undefined` for a name it doesn't know (draw no icon then).
 * Names come from source data, so this never reaches into the object's prototype.
 */
export function weatherIcon(name: string): Sprite | undefined {
  return Object.hasOwn(WEATHER, name) ? WEATHER[name as keyof typeof WEATHER] : undefined;
}

/**
 * The stale mark, 2 x 2: drawn raised, right after a stale item (design.md, "Stale data"), so it
 * can't be mistaken for the centred separator dot.
 */
export const STALE_DOT = sprite(["##", "##"]);

/**
 * Change arrows, 5 x 3, the mockup's (docs/design-refs/board-mockup.html, `ARROW`). Always this
 * sprite, never a font glyph: 4x6 has no ▲ / ▼, and every size of card uses the same arrow.
 */
export const ARROWS = {
  // Solid triangles: at real sizes an arrow with a stem reads as a plus sign.
  up: sprite(["..G..", ".GGG.", "GGGGG"]),
  down: sprite(["RRRRR", ".RRR.", "..R.."]),
} as const;

/** The football possession marker, 5 x 3. */
export const POSSESSION = sprite([".NNN.", "NN.NN", ".NNN."]);

const BASE_EMPTY = [".#.", "#.#", ".#."];
const BASE_TAKEN = [".#.", "###", ".#."];

/**
 * One base of a matchup card's diamond, drawn in the board color: filled with a runner on it,
 * outlined when empty, so single-color mode tells them apart by shape. 3 x 3 on the 16-row board,
 * 5 x 5 on the 32-row one.
 */
export const BASES = {
  small: { taken: sprite(BASE_TAKEN), empty: sprite(BASE_EMPTY) },
  large: {
    taken: sprite(["..#..", ".###.", "#####", ".###.", "..#.."]),
    empty: sprite(["..#..", ".#.#.", "#...#", ".#.#.", "..#.."]),
  },
} as const;

/**
 * A baseball diamond, 7 x 6: second base on top, third on the left, first on the right. Occupied
 * bases are filled, empty ones outlined.
 */
export function diamond([first, second, third]: readonly [boolean, boolean, boolean]): Sprite {
  const grid = Array.from({ length: 6 }, () => Array<string>(7).fill("."));
  const place = (base: readonly string[], left: number, top: number) =>
    base.forEach((row, y) => {
      for (let x = 0; x < row.length; x++)
        if (row[x] === "#") (grid[top + y] as string[])[left + x] = "#";
    });
  place(second ? BASE_TAKEN : BASE_EMPTY, 2, 0);
  place(third ? BASE_TAKEN : BASE_EMPTY, 0, 3);
  place(first ? BASE_TAKEN : BASE_EMPTY, 4, 3);
  return sprite(grid.map((row) => row.join("")));
}
