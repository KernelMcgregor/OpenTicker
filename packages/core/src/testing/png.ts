// Test helper: reads the design pixel references (docs/design-refs/cards/*.png, one pixel per LED)
// so tests can compare a framebuffer with them LED by LED. Handles what those files are: 8-bit RGB
// or RGBA, not interlaced. Uses only web APIs (DecompressionStream), so no new dependency.
import type { Framebuffer, Rgb } from "../led/framebuffer";

/** A decoded PNG: its size and each pixel's color (alpha dropped). */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  at(x: number, y: number): Rgb;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Decodes a PNG given as a `data:` URL (a Vite `?inline` import). */
export async function decodePng(dataUrl: string): Promise<Pixels> {
  const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), (c) =>
    c.charCodeAt(0),
  );
  const view = new DataView(bytes.buffer);
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Uint8Array[] = [];
  for (let at = 8; at < bytes.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const data = bytes.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      const [depth, colorType, , , interlace] = data.subarray(8);
      if (depth !== 8 || interlace !== 0 || (colorType !== 2 && colorType !== 6)) {
        throw new Error("only 8-bit RGB / RGBA, non-interlaced PNGs");
      }
      channels = colorType === 6 ? 4 : 3;
    } else if (type === "IDAT") {
      idat.push(data);
    }
    at += 12 + length;
  }
  const joined = new Uint8Array(idat.reduce((n, d) => n + d.length, 0));
  let offset = 0;
  for (const chunk of idat) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  const raw = await inflate(joined);

  // Undo each row's filter (PNG spec, section 9).
  const stride = width * channels;
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const value = raw[y * (stride + 1) + 1 + i] ?? 0;
      const a = i >= channels ? (out[y * stride + i - channels] ?? 0) : 0;
      const b = y > 0 ? (out[(y - 1) * stride + i] ?? 0) : 0;
      const c = y > 0 && i >= channels ? (out[(y - 1) * stride + i - channels] ?? 0) : 0;
      let predicted = 0;
      if (filter === 1) predicted = a;
      else if (filter === 2) predicted = b;
      else if (filter === 3) predicted = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + i] = (value + predicted) & 0xff;
    }
  }
  return {
    width,
    height,
    at: (x, y) => {
      const i = (y * width + x) * channels;
      return [out[i] ?? 0, out[i + 1] ?? 0, out[i + 2] ?? 0];
    },
  };
}

/**
 * Every LED in `fb` that differs from the pixel reference, outside `skip` (logos, which aren't
 * ours yet), as `(x, y): want r,g,b, got r,g,b`. A size mismatch is one entry.
 */
export function mismatches(
  fb: Framebuffer,
  ref: Pixels,
  skip: readonly [x: number, y: number, w: number, h: number][] = [],
): string[] {
  if (fb.cols !== ref.width || fb.rows !== ref.height) {
    return [`size: want ${ref.width} x ${ref.height}, got ${fb.cols} x ${fb.rows}`];
  }
  const out: string[] = [];
  for (let y = 0; y < ref.height; y++) {
    for (let x = 0; x < ref.width; x++) {
      if (skip.some(([sx, sy, w, h]) => x >= sx && x < sx + w && y >= sy && y < sy + h)) continue;
      const want = ref.at(x, y).join();
      const got = (fb.get(x, y) ?? [0, 0, 0]).join();
      if (want !== got) out.push(`(${x}, ${y}): want ${want}, got ${got}`);
    }
  }
  return out;
}
