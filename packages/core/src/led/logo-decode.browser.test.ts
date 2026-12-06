// decodeLogo with the real browser decoder, on synthetic images only (never real logos).
import { describe, expect, it } from "vitest";
import { downsample } from "./image";
import { decodeLogo } from "./logo-decode";

/** A synthetic PNG: red on the left half, transparent on the right. */
async function halfRed(width: number, height: number): Promise<Uint8Array<ArrayBuffer>> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2D offscreen canvas");
  ctx.fillStyle = "#ff0000";
  ctx.fillRect(0, 0, width / 2, height);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return new Uint8Array(await blob.arrayBuffer());
}

const pixel = (img: { width: number; data: ArrayLike<number> }, x: number, y: number) =>
  Array.from({ length: 4 }, (_, c) => img.data[(y * img.width + x) * 4 + c]);

describe("decodeLogo in the browser", () => {
  it("decodes a large logo straight to 4 pixels per LED", async () => {
    const bytes = await halfRed(800, 400);
    const image = await decodeLogo({ bytes, type: "image/png", width: 800, height: 400 }, 24, 24);
    expect(image).toMatchObject({ width: 96, height: 48 });
    if (!image) return;
    expect(pixel(image, 10, 24)).toEqual([255, 0, 0, 255]);
    expect(pixel(image, 85, 24)?.[3]).toBe(0);
    // And downsample takes it from there.
    const led = downsample(image, 24, 24);
    expect([led.width, led.height]).toEqual([24, 12]);
    expect(pixel(led, 2, 6)).toEqual([255, 0, 0, 255]);
  });

  it("gives null for bytes that aren't an image", async () => {
    const bytes = new TextEncoder().encode("<html>Not found</html>");
    const image = await decodeLogo({ bytes, type: "image/png", width: 64, height: 64 }, 24, 24);
    expect(image).toBeNull();
  });
});
