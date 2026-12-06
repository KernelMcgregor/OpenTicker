import type { DecodeImage, RgbaImage } from "@openticker/core";
import { describe, expect, it, vi } from "vitest";
import { type FetchLogo, LogoStore, RETRY_MS, readLogo } from "./logo-store";

/** The `logo` command's framing around a body (synthetic: never a real logo). */
function framed(format: number, width: number, height: number, body = [1, 2, 3]): ArrayBuffer {
  const out = new Uint8Array(9 + body.length);
  const view = new DataView(out.buffer);
  view.setUint8(0, format);
  view.setUint32(1, width);
  view.setUint32(5, height);
  out.set(body, 9);
  return out.buffer;
}

/** A decoder that returns a solid red image of the size asked for. */
const red: DecodeImage = async (_blob, width, height) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([220, 30, 40, 255], i * 4);
  return { width, height, data } satisfies RgbaImage;
};

/** Lets pending promises settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("readLogo", () => {
  it("reads the format, size and bytes", () => {
    const logo = readLogo(framed(0, 500, 300));
    expect(logo?.type).toBe("image/png");
    expect([logo?.width, logo?.height]).toEqual([500, 300]);
    expect([...(logo?.bytes ?? [])]).toEqual([1, 2, 3]);
    expect(readLogo(framed(3, 1, 1))?.type).toBe("image/webp");
  });

  it("refuses an unknown format or a short frame", () => {
    expect(readLogo(framed(4, 10, 10))).toBeNull();
    expect(readLogo(new ArrayBuffer(8))).toBeNull();
  });
});

describe("LogoStore", () => {
  it("gives null until the logo is ready, then the LED art", async () => {
    const fetchLogo = vi.fn<FetchLogo>(async () => framed(0, 64, 64));
    const onReady = vi.fn();
    const store = new LogoStore(fetchLogo, onReady, Date.now, red);
    expect(store.get("scores", "https://x/nyg.png", 24)).toBeNull();
    await settle();
    expect(onReady).toHaveBeenCalledOnce();
    const logo = store.get("scores", "https://x/nyg.png", 24);
    expect([logo?.width, logo?.height]).toEqual([24, 24]);
    expect(fetchLogo).toHaveBeenCalledWith("scores", "https://x/nyg.png");
  });

  it("asks the core once per URL and size", async () => {
    const fetchLogo = vi.fn<FetchLogo>(async () => framed(0, 64, 64));
    const store = new LogoStore(fetchLogo, () => {}, Date.now, red);
    store.get("scores", "https://x/nyg.png", 24);
    store.get("scores", "https://x/nyg.png", 24);
    store.get("scores", "https://x/nyg.png", 14);
    await settle();
    // 24 and 14 share one fetch: both asked before it came back.
    expect(fetchLogo).toHaveBeenCalledOnce();
    store.get("scores", "https://x/nyg.png", 24);
    store.get("scores", "https://x/nyg.png", 14);
    expect(fetchLogo).toHaveBeenCalledOnce();
    expect(store.get("scores", "https://x/nyg.png", 14)?.width).toBe(14);
  });

  it("keeps the placeholder after a failure, and retries later", async () => {
    let now = 1_000;
    const fetchLogo = vi.fn<FetchLogo>(async () => {
      throw new Error("no logo");
    });
    const onReady = vi.fn();
    const store = new LogoStore(fetchLogo, onReady, () => now, red);
    store.get("scores", "https://x/missing.png", 24);
    await settle();
    expect(store.get("scores", "https://x/missing.png", 24)).toBeNull();
    expect(fetchLogo).toHaveBeenCalledOnce();
    now += RETRY_MS;
    store.get("scores", "https://x/missing.png", 24);
    expect(fetchLogo).toHaveBeenCalledTimes(2);
    expect(onReady).not.toHaveBeenCalled();
  });

  it("keeps the placeholder when the image can't be decoded or is refused", async () => {
    const broken: DecodeImage = async () => {
      throw new Error("not an image");
    };
    const store = new LogoStore(
      async () => framed(0, 64, 64),
      () => {},
      Date.now,
      broken,
    );
    store.get("scores", "https://x/a.png", 24);
    await settle();
    expect(store.get("scores", "https://x/a.png", 24)).toBeNull();
    // Over the side cap: refused before decoding.
    const decode = vi.fn(red);
    const big = new LogoStore(
      async () => framed(0, 20_000, 20_000),
      () => {},
      Date.now,
      decode,
    );
    big.get("scores", "https://x/b.png", 24);
    await settle();
    expect(big.get("scores", "https://x/b.png", 24)).toBeNull();
    expect(decode).not.toHaveBeenCalled();
  });

  it("makes the outlined version apart from the plain one", async () => {
    const fetchLogo = vi.fn<FetchLogo>(async () => framed(0, 64, 64));
    const store = new LogoStore(fetchLogo, () => {}, Date.now, red);
    store.get("scores", "https://x/nyg.png", 24);
    store.get("scores", "https://x/nyg.png", 24, 24, [255, 184, 28]);
    await settle();
    expect(store.get("scores", "https://x/nyg.png", 24)).not.toBeNull();
    expect(store.get("scores", "https://x/nyg.png", 24, 24, [255, 184, 28])).not.toBeNull();
  });
});
