import { fitSize, MAX_SOURCE_PIXELS, type RgbaImage } from "./image";

/** Logo files larger than this are refused; the core caps downloads at the same size (#126, `net/image.rs`). */
export const MAX_LOGO_BYTES = 512 * 1024;

/** The longest side accepted, in pixels, as the core checks it; 4096² is {@link MAX_SOURCE_PIXELS}. */
export const MAX_LOGO_SIDE = 4096;

/** Logos decode at this many pixels per LED, at most: enough for `downsample` to average well. */
export const DECODE_SCALE = 4;

/** A logo's bytes as the core hands them over, with the size it read from the file's header. */
export interface LogoFile {
  readonly bytes: Uint8Array<ArrayBuffer>;
  /** `image/png`, `image/jpeg`, `image/gif` or `image/webp`. */
  readonly type: string;
  readonly width: number;
  readonly height: number;
}

/** Decodes `blob`, scaled to `width` x `height`, to RGBA pixels. */
export type DecodeImage = (blob: Blob, width: number, height: number) => Promise<RgbaImage>;

const TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

const isSide = (n: number) => Number.isInteger(n) && n > 0 && n <= MAX_LOGO_SIDE;

/**
 * The size to decode a `width` x `height` image at for a `maxCols` x `maxRows` LED box: at most
 * {@link DECODE_SCALE} pixels per LED, never larger than the image. 0 x 0 for bad sizes.
 */
export function decodeSize(
  width: number,
  height: number,
  maxCols: number,
  maxRows: number,
): { width: number; height: number } {
  const fit = fitSize(width, height, maxCols * DECODE_SCALE, maxRows * DECODE_SCALE);
  if (fit.width === 0) return fit;
  return fit.width >= width || fit.height >= height ? { width, height } : fit;
}

/**
 * Decodes a logo small, for `downsample` to a `maxCols` x `maxRows` LED box. Logos are untrusted:
 * a file over {@link MAX_LOGO_BYTES}, of another type, or with a side of 0 or over
 * {@link MAX_LOGO_SIDE} is refused before decoding; that side cap is what bounds the decode (at most
 * 64 MB RGBA, briefly). The browser resizes while decoding, to a few times the LED size, so the
 * bitmap that's kept and drawn is small. `null` when refused or when decoding fails: the card shows
 * its placeholder.
 */
export async function decodeLogo(
  logo: LogoFile,
  maxCols: number,
  maxRows: number,
  decode: DecodeImage = decodeWithBitmap,
): Promise<RgbaImage | null> {
  const { bytes, type, width, height } = logo;
  if (bytes.byteLength > MAX_LOGO_BYTES || !TYPES.has(type)) return null;
  if (!isSide(width) || !isSide(height) || width * height > MAX_SOURCE_PIXELS) return null;
  const size = decodeSize(width, height, maxCols, maxRows);
  if (size.width === 0) return null;
  try {
    const image = await decode(new Blob([bytes], { type }), size.width, size.height);
    const ok =
      image.width === size.width &&
      image.height === size.height &&
      image.data.length === size.width * size.height * 4;
    return ok ? image : null;
  } catch {
    return null;
  }
}

/** The browser's decoder: `createImageBitmap` resizes while decoding, then one small canvas read. */
export async function decodeWithBitmap(
  blob: Blob,
  width: number,
  height: number,
): Promise<RgbaImage> {
  const bitmap = await createImageBitmap(blob, {
    resizeWidth: width,
    resizeHeight: height,
    resizeQuality: "high",
    premultiplyAlpha: "none",
  });
  try {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2D offscreen canvas");
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, width, height);
  } finally {
    bitmap.close();
  }
}
