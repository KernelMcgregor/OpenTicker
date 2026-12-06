import { describe, expect, it, vi } from "vitest";
import type { RgbaImage } from "./image";
import {
  type DecodeImage,
  decodeLogo,
  decodeSize,
  type LogoFile,
  MAX_LOGO_BYTES,
  MAX_LOGO_SIDE,
} from "./logo-decode";

/** A stand-in for the browser's decoder: a blank image at the size asked for. */
const blank: DecodeImage = async (_blob, width, height) => ({
  width,
  height,
  data: new Uint8ClampedArray(width * height * 4),
});

/** Synthetic bytes: the decoder is stubbed, so only their length and type matter. */
function logo(width: number, height: number, overrides: Partial<LogoFile> = {}): LogoFile {
  return { bytes: new Uint8Array(1024), type: "image/png", width, height, ...overrides };
}

describe("decodeSize", () => {
  it("decodes at up to 4 pixels per LED, keeping the aspect ratio", () => {
    expect(decodeSize(500, 500, 24, 24)).toEqual({ width: 96, height: 96 });
    expect(decodeSize(500, 250, 22, 22)).toEqual({ width: 88, height: 44 });
    expect(decodeSize(4096, 4096, 14, 14)).toEqual({ width: 56, height: 56 });
  });

  it("never decodes larger than the image", () => {
    expect(decodeSize(64, 64, 24, 24)).toEqual({ width: 64, height: 64 });
    expect(decodeSize(128, 40, 24, 24)).toEqual({ width: 96, height: 30 });
    expect(decodeSize(90, 40, 24, 24)).toEqual({ width: 90, height: 40 });
  });

  it("gives 0 x 0 for bad sizes", () => {
    expect(decodeSize(0, 10, 24, 24)).toEqual({ width: 0, height: 0 });
    expect(decodeSize(10, 10, 0, 24)).toEqual({ width: 0, height: 0 });
  });
});

describe("decodeLogo", () => {
  it("asks the decoder for the small size, never the full one", async () => {
    const decode = vi.fn(blank);
    const image = await decodeLogo(logo(500, 500), 24, 24, decode);
    expect(decode).toHaveBeenCalledOnce();
    const [blob, width, height] = decode.mock.calls[0] ?? [];
    expect([width, height]).toEqual([96, 96]);
    expect(blob?.type).toBe("image/png");
    expect(blob?.size).toBe(1024);
    expect(image).toMatchObject({ width: 96, height: 96 });
  });

  it("refuses oversized or non-image logos without decoding them", async () => {
    const decode = vi.fn(blank);
    const refused: LogoFile[] = [
      logo(20_000, 20_000),
      logo(MAX_LOGO_SIDE + 1, 10),
      logo(10, MAX_LOGO_SIDE + 1),
      logo(0, 10),
      logo(10.5, 10),
      logo(Number.NaN, 10),
      logo(64, 64, { bytes: new Uint8Array(MAX_LOGO_BYTES + 1) }),
      logo(64, 64, { type: "image/svg+xml" }),
      logo(64, 64, { type: "text/html" }),
    ];
    for (const file of refused) expect(await decodeLogo(file, 24, 24, decode)).toBeNull();
    expect(decode).not.toHaveBeenCalled();
  });

  it("accepts the largest allowed logo", async () => {
    const big = logo(MAX_LOGO_SIDE, MAX_LOGO_SIDE, { bytes: new Uint8Array(MAX_LOGO_BYTES) });
    expect(await decodeLogo(big, 24, 24, blank)).toMatchObject({ width: 96, height: 96 });
  });

  it("gives null when decoding fails or returns the wrong size", async () => {
    const fails: DecodeImage = () => Promise.reject(new Error("broken PNG"));
    expect(await decodeLogo(logo(500, 500), 24, 24, fails)).toBeNull();
    // The header lied: the decoder must not hand back a bigger image than was asked for.
    const big: DecodeImage = async (): Promise<RgbaImage> => ({
      width: 500,
      height: 500,
      data: new Uint8ClampedArray(500 * 500 * 4),
    });
    expect(await decodeLogo(logo(500, 500), 24, 24, big)).toBeNull();
    const short: DecodeImage = async (_b, width, height) => ({
      width,
      height,
      data: new Uint8ClampedArray(4),
    });
    expect(await decodeLogo(logo(500, 500), 24, 24, short)).toBeNull();
  });
});
