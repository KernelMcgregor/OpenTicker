import type { Framebuffer, Rgb } from "./framebuffer";

/** RGBA pixels, 4 bytes each, row by row: the shape of a canvas `ImageData`. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: ArrayLike<number>;
}

/** An image at LED size, made by {@link downsample}. */
export interface LedImage {
  readonly width: number;
  readonly height: number;
  /** RGBA per LED, straight (not premultiplied) alpha. */
  readonly data: Uint8ClampedArray;
  /** 1 where single-color mode lights an LED: the image's shape, worked out once. */
  readonly mask: Uint8Array;
}

/** Larger sources are refused; the loader must cap bytes and dimensions before decoding. */
export const MAX_SOURCE_PIXELS = 4096 * 4096;

/** How far (RGB distance) a pixel must be from an opaque image's background to count as shape. */
const SHAPE_CONTRAST = 64;

const EMPTY: LedImage = {
  width: 0,
  height: 0,
  data: new Uint8ClampedArray(0),
  mask: new Uint8Array(0),
};

const isSize = (n: number) => Number.isInteger(n) && n > 0;

/**
 * The largest size with `width`/`height`'s aspect ratio that fits `maxCols` x `maxRows`, in whole
 * LEDs (small images scale up, blocky, which suits the LED look). 0 x 0 for sizes that aren't
 * positive whole numbers.
 */
export function fitSize(
  width: number,
  height: number,
  maxCols: number,
  maxRows: number,
): { width: number; height: number } {
  if (![width, height, maxCols, maxRows].every(isSize)) return { width: 0, height: 0 };
  // Integer maths, so a side that should fill the box exactly never comes out one short.
  if (maxCols * height <= maxRows * width) {
    return { width: maxCols, height: Math.max(1, Math.floor((height * maxCols) / width)) };
  }
  return { width: Math.max(1, Math.floor((width * maxRows) / height)), height: maxRows };
}

/**
 * Shrinks `src` to fit `maxCols` x `maxRows` LEDs, keeping its aspect ratio. Each LED averages the
 * source pixels it covers, weighted by how much of each it covers, with alpha premultiplied so a
 * logo's edges don't darken. Pure, so it gives the same LEDs everywhere (golden images rely on it).
 *
 * Images come from sources, so bad sizes or a source over {@link MAX_SOURCE_PIXELS} give an empty
 * image, and missing bytes count as transparent. Run it once per logo and size, not per frame.
 */
export function downsample(src: RgbaImage, maxCols: number, maxRows: number): LedImage {
  if (!isSize(src.width) || !isSize(src.height) || src.width * src.height > MAX_SOURCE_PIXELS) {
    return EMPTY;
  }
  const { width, height } = fitSize(src.width, src.height, maxCols, maxRows);
  if (width === 0) return EMPTY;
  const data = new Uint8ClampedArray(width * height * 4);
  const sx = src.width / width;
  const sy = src.height / height;
  let opaque = true;
  for (let ty = 0; ty < height; ty++) {
    const y0 = ty * sy;
    const y1 = y0 + sy;
    for (let tx = 0; tx < width; tx++) {
      const x0 = tx * sx;
      const x1 = x0 + sx;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let area = 0;
      for (let py = Math.floor(y0); py < Math.ceil(y1) && py < src.height; py++) {
        const wy = Math.min(y1, py + 1) - Math.max(y0, py);
        for (let px = Math.floor(x0); px < Math.ceil(x1) && px < src.width; px++) {
          const w = (Math.min(x1, px + 1) - Math.max(x0, px)) * wy;
          const i = (py * src.width + px) * 4;
          const alpha = (src.data[i + 3] ?? 0) / 255;
          if (alpha < 1) opaque = false;
          r += (src.data[i] ?? 0) * alpha * w;
          g += (src.data[i + 1] ?? 0) * alpha * w;
          b += (src.data[i + 2] ?? 0) * alpha * w;
          a += alpha * w;
          area += w;
        }
      }
      const o = (ty * width + tx) * 4;
      if (a > 0) {
        data[o] = r / a;
        data[o + 1] = g / a;
        data[o + 2] = b / a;
      }
      data[o + 3] = area > 0 ? (a / area) * 255 : 0;
    }
  }
  return { width, height, data, mask: shape(data, width, height, opaque) };
}

/**
 * Which LEDs single-color mode lights. With transparency: the silhouette. Opaque: the pixels that
 * stand out from the background (the border's average color), so a logo on white isn't drawn as a
 * negative; an image with no such contrast lights fully.
 */
function shape(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  opaque: boolean,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  if (!opaque) {
    for (let i = 0; i < mask.length; i++) mask[i] = (data[i * 4 + 3] ?? 0) >= 128 ? 1 : 0;
    return mask;
  }
  const bg = [0, 0, 0];
  let border = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x !== 0 && y !== 0 && x !== width - 1 && y !== height - 1) continue;
      const o = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) bg[c] = (bg[c] ?? 0) + (data[o + c] ?? 0);
      border++;
    }
  }
  const [br = 0, bgG = 0, bb = 0] = bg.map((v) => v / border);
  let any = false;
  for (let i = 0; i < mask.length; i++) {
    const o = i * 4;
    const d = Math.hypot((data[o] ?? 0) - br, (data[o + 1] ?? 0) - bgG, (data[o + 2] ?? 0) - bb);
    if (d > SHAPE_CONTRAST) {
      mask[i] = 1;
      any = true;
    }
  }
  if (!any) mask.fill(1);
  return mask;
}

/**
 * Draws `img` with its top-left at (`x`, `y`), on whole LEDs, clipped. In RGB mode an LED is lit
 * where the image is at least half opaque, in the image's color. In single-color mode (`color`)
 * the image's shape (its mask) is lit in that color; inner detail of one color merges into it.
 */
export function drawImage(
  fb: Framebuffer,
  x: number,
  y: number,
  img: LedImage,
  options: { readonly color?: Rgb } = {},
): void {
  const left = Math.floor(x);
  const top = Math.floor(y);
  const { data, mask, width, height } = img;
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const i = row * width + col;
      if (options.color) {
        if (mask[i]) fb.set(left + col, top + row, options.color);
        continue;
      }
      const o = i * 4;
      if ((data[o + 3] ?? 0) < 128) continue;
      fb.set(left + col, top + row, [data[o] ?? 0, data[o + 1] ?? 0, data[o + 2] ?? 0]);
    }
  }
}
