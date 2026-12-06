import type { Rgb } from "./framebuffer";
import { downsample, type LedImage, MAX_SOURCE_PIXELS, type RgbaImage } from "./image";
import { ledSafe } from "./palette";

/**
 * Bumped whenever {@link ledLogo}'s output can change, so anything cached by it (the ticker keys
 * its logos by URL, box and this) is made again.
 */
export const LOGO_PIPELINE_VERSION = 2;

/** The most colors a logo keeps, so flat areas stay flat and don't shimmer. */
export const LOGO_COLORS = 12;

/** An LED is on when its pixels are at least this opaque (0-255), off below. */
const ALPHA_ON = 128;

/** Pixels whose brightest channel is under 12% would vanish on the board... */
const NEAR_BLACK = 0.12 * 255;
/** ...so they become this dark gray. */
export const NEAR_BLACK_LIFT: Rgb = [0x30, 0x30, 0x38];

/**
 * A box of colors whose widest channel spans less than this isn't split: shades this close are one
 * flat color (an edge's slightly different mix of a bar's yellow, say), not more colors to shimmer.
 */
const MIN_SPLIT = 32;

/** LEDs wash colors out: saturation goes up 15%. */
const SATURATE = 1.15;

/** An edge LED this dark or darker counts as dark when deciding on an outline. */
const DARK_EDGE = 100;

/** The outline when the caller has no color for it. */
const OUTLINE_WHITE: Rgb = [240, 240, 245];

export interface LedLogoOptions {
  /** The outline's color, if the logo needs one: the team's alternate color. White without it. */
  readonly outline?: Rgb;
}

/**
 * Turns a decoded logo into LED art `cols` x `rows` LEDs (24, 22 or 14 square), following
 * `docs/logos.md`: trim transparent borders, fit with {@link downsample} and center, every LED on
 * or off (composited over black), lift near-black and dark colors, quantize to
 * {@link LOGO_COLORS} colors (median cut), +15% saturation, and a 1-LED outline when the logo's
 * edge is mostly dark.
 *
 * Pure, and run once per logo and size, never per frame. `null` when there's nothing to draw (bad
 * sizes, too big, or fully transparent): the card shows its placeholder. Tested on synthetic
 * images only: real logos never enter the repo.
 */
export function ledLogo(
  src: RgbaImage,
  cols: number,
  rows: number = cols,
  options: LedLogoOptions = {},
): LedImage | null {
  if (!isSize(cols) || !isSize(rows)) return null;
  if (!isSize(src.width) || !isSize(src.height) || src.width * src.height > MAX_SOURCE_PIXELS) {
    return null;
  }
  const trimmed = trim(src);
  if (!trimmed) return null;
  const leds = light(downsample(trimmed, cols, rows));
  if (!leds) return null;
  if (cols > 2 && rows > 2 && mostlyDarkEdge(leds)) {
    const inner = light(downsample(trimmed, cols - 2, rows - 2));
    if (inner) return outlined(inner, cols, rows, ledSafe(options.outline ?? OUTLINE_WHITE));
  }
  return centered(leds, cols, rows);
}

const isSize = (n: number) => Number.isInteger(n) && n > 0;

/** `src` without its fully transparent borders, or `null` if nothing in it is visible. */
function trim(src: RgbaImage): RgbaImage | null {
  const { width, height, data } = src;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let i = 0; i < w * 4; i++) out[y * w * 4 + i] = data[((y + y0) * width + x0) * 4 + i] ?? 0;
  }
  return { width: w, height: h, data: out };
}

/** The LED colors of a downsampled logo: on or off, lifted, quantized, saturated. */
interface Leds {
  readonly width: number;
  readonly height: number;
  /** One color per LED, `null` where it's off. */
  readonly px: (Rgb | null)[];
}

function light(img: LedImage): Leds | null {
  if (img.width === 0) return null;
  const px: (Rgb | null)[] = [];
  let any = false;
  for (let i = 0; i < img.width * img.height; i++) {
    const a = img.data[i * 4 + 3] ?? 0;
    if (a < ALPHA_ON) {
      px.push(null);
      continue;
    }
    // Composited over black: a half-transparent edge is a darker LED.
    const k = a / 255;
    const c: Rgb = [
      (img.data[i * 4] ?? 0) * k,
      (img.data[i * 4 + 1] ?? 0) * k,
      (img.data[i * 4 + 2] ?? 0) * k,
    ];
    px.push(lift(c));
    any = true;
  }
  if (!any) return null;
  // Keyed by the very color objects in `px` (lift makes each, or shares NEAR_BLACK_LIFT).
  const palette = quantize(px);
  return {
    width: img.width,
    height: img.height,
    px: px.map((c) => (c ? (palette.get(c) ?? c) : null)),
  };
}

/** Near-black becomes {@link NEAR_BLACK_LIFT}; any other dark color is made LED-safe. */
function lift(c: Rgb): Rgb {
  if (Math.max(c[0], c[1], c[2]) < NEAR_BLACK) return NEAR_BLACK_LIFT;
  return ledSafe(c);
}

/**
 * Median cut: the lit LEDs' colors split, at the median of the widest channel, into at most
 * {@link LOGO_COLORS} boxes, never splitting one that spans less than {@link MIN_SPLIT}; each color
 * maps to its box's mean, saturated. Keyed by the color objects in `px`.
 */
function quantize(px: (Rgb | null)[]): Map<Rgb, Rgb> {
  const lit = px.filter((c): c is Rgb => c !== null);
  const boxes: Rgb[][] = [lit];
  while (boxes.length < LOGO_COLORS) {
    let best = -1;
    let bestRange = MIN_SPLIT - 1;
    let bestChannel = 0;
    boxes.forEach((box, i) => {
      for (let ch = 0; ch < 3; ch++) {
        let lo = 255;
        let hi = 0;
        for (const c of box) {
          lo = Math.min(lo, c[ch] ?? 0);
          hi = Math.max(hi, c[ch] ?? 0);
        }
        if (hi - lo > bestRange) {
          bestRange = hi - lo;
          best = i;
          bestChannel = ch;
        }
      }
    });
    // Every box is one color, or close enough: nothing left to split.
    if (best < 0) break;
    const box = (boxes[best] ?? []).sort((a, b) => (a[bestChannel] ?? 0) - (b[bestChannel] ?? 0));
    let mid = box.length >> 1;
    // Split between different values, so equal colors stay in one box.
    const v = (c: Rgb | undefined) => c?.[bestChannel] ?? 0;
    while (mid > 0 && v(box[mid - 1]) === v(box[mid])) mid--;
    if (mid === 0) {
      mid = box.length >> 1;
      while (mid < box.length && v(box[mid - 1]) === v(box[mid])) mid++;
    }
    boxes.splice(best, 1, box.slice(0, mid), box.slice(mid));
  }
  const map = new Map<Rgb, Rgb>();
  for (const box of boxes) {
    const mean = [0, 0, 0];
    for (const c of box)
      for (let ch = 0; ch < 3; ch++) mean[ch] = (mean[ch] ?? 0) + (c[ch] ?? 0) / box.length;
    const color = saturate(mean as unknown as Rgb);
    for (const c of box) map.set(c, color);
  }
  return map;
}

/** +15% saturation, around the color's gray, rounded to whole channel values. */
function saturate(c: Rgb): Rgb {
  const gray = (c[0] + c[1] + c[2]) / 3;
  const s = (v: number) => Math.min(255, Math.max(0, Math.round(gray + (v - gray) * SATURATE)));
  return [s(c[0]), s(c[1]), s(c[2])];
}

/** Whether most lit LEDs on the logo's edge (next to an off LED or the border) are dark. */
function mostlyDarkEdge({ width, height, px }: Leds): boolean {
  let edge = 0;
  let dark = 0;
  const off = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height || !px[y * width + x];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = px[y * width + x];
      if (!c || !(off(x - 1, y) || off(x + 1, y) || off(x, y - 1) || off(x, y + 1))) continue;
      edge++;
      if (Math.max(c[0], c[1], c[2]) <= DARK_EDGE) dark++;
    }
  }
  return dark * 2 > edge;
}

/** An empty `cols` x `rows` LED image. */
function blank(cols: number, rows: number): { data: Uint8ClampedArray; mask: Uint8Array } {
  return { data: new Uint8ClampedArray(cols * rows * 4), mask: new Uint8Array(cols * rows) };
}

function put(img: { data: Uint8ClampedArray; mask: Uint8Array }, i: number, c: Rgb): void {
  img.data.set([c[0], c[1], c[2], 255], i * 4);
  img.mask[i] = 1;
}

/** `leds` centered in a `cols` x `rows` box. */
function centered(leds: Leds, cols: number, rows: number): LedImage {
  const out = blank(cols, rows);
  const ox = Math.floor((cols - leds.width) / 2);
  const oy = Math.floor((rows - leds.height) / 2);
  leds.px.forEach((c, i) => {
    if (c) put(out, (oy + Math.floor(i / leds.width)) * cols + ox + (i % leds.width), c);
  });
  return { width: cols, height: rows, ...out };
}

/** `leds` centered in a `cols` x `rows` box, with a 1-LED outline in `color` around its shape. */
function outlined(leds: Leds, cols: number, rows: number, color: Rgb): LedImage {
  const inner = centered(leds, cols, rows);
  const out = blank(cols, rows);
  out.data.set(inner.data);
  out.mask.set(inner.mask);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (inner.mask[y * cols + x]) continue;
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) {
        for (let dx = -1; dx <= 1 && !near; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          near = nx >= 0 && ny >= 0 && nx < cols && ny < rows && inner.mask[ny * cols + nx] === 1;
        }
      }
      if (near) put(out, y * cols + x, color);
    }
  }
  return { width: cols, height: rows, ...out };
}
