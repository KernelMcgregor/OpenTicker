// The logo playground (docs/logos.md, The pipeline): drop a logo, see `ledLogo` at every logo size
// next to the placeholders. For tuning its thresholds with real logos locally: the file is read in
// the page only, never uploaded or saved, and nothing here is used by the golden-image tests.
import font4x6 from "../../../assets/fonts/4x6.bdf?raw";
import font5x7 from "../../../assets/fonts/5x7.bdf?raw";
import font6x10 from "../../../assets/fonts/6x10.bdf?raw";
import font9x15 from "../../../assets/fonts/9x15.bdf?raw";
import { parseBdf } from "../src/led/bdf";
import { Compositor, DEFAULT_LED_STYLE } from "../src/led/compositor";
import { Framebuffer, type Rgb } from "../src/led/framebuffer";
import { downsample, drawImage, type LedImage, type RgbaImage } from "../src/led/image";
import { LOGO_PIPELINE_VERSION, ledLogo } from "../src/led/logo";
import { decodeLogo, MAX_LOGO_BYTES } from "../src/led/logo-decode";
import { parseHex } from "../src/led/palette";
import { drawBadge, drawTile, type PlaceholderFonts } from "../src/led/placeholder";

/** The logo sizes cards use (docs/design.md): 24 on the board, 22 framed, 14 in a matchup. */
const SIZES = [24, 22, 14] as const;
/** CSS pixels per LED: the same for every size, so they compare at their real proportions. */
const PITCH = 8;
/** LEDs of black around each drawing. */
const PAD = 1;

const FONTS: PlaceholderFonts = {
  "4x6": parseBdf(font4x6),
  "5x7": parseBdf(font5x7),
  "6x10": parseBdf(font6x10),
  "9x15": parseBdf(font9x15),
};

const el = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`logo playground is missing #${id}`);
  return found as T;
};
const drop = el<HTMLDivElement>("drop");
const fileInput = el<HTMLInputElement>("file");
const status = el<HTMLDivElement>("status");
const source = el<HTMLImageElement>("source");
const sizes = el<HTMLDivElement>("sizes");
const outlineInput = el<HTMLInputElement>("outline");
const abbrInput = el<HTMLInputElement>("abbr");
const colorInput = el<HTMLInputElement>("color");
const altInput = el<HTMLInputElement>("alt");
const symbolInput = el<HTMLInputElement>("symbol");
const brandInput = el<HTMLInputElement>("brand");

/** The dropped logo, decoded once per size as the ticker does (`logo-store.ts`). */
let decoded: Map<number, RgbaImage | null> | undefined;

/** A `size`-LED square drawn on whole LEDs by the real compositor, with a caption. */
function cell(size: number, caption: string, paint: (fb: Framebuffer) => void): HTMLElement {
  const leds = size + PAD * 2;
  const css = leds * PITCH;
  const dpr = window.devicePixelRatio || 1;
  const canvas = document.createElement("canvas");
  canvas.style.width = canvas.style.height = `${css}px`;
  canvas.width = canvas.height = Math.round(css * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2D canvas");
  const fb = new Framebuffer(leds, leds);
  paint(fb);
  const compositor = new Compositor((w, h) => {
    const layer = new OffscreenCanvas(w, h);
    const layerCtx = layer.getContext("2d");
    if (!layerCtx) throw new Error("no 2D offscreen canvas");
    return { image: layer, ctx: layerCtx };
  });
  compositor.draw(ctx, fb, DEFAULT_LED_STYLE, canvas.width, canvas.height);
  const wrap = document.createElement("div");
  wrap.className = "cell";
  const label = document.createElement("div");
  label.className = "caption";
  label.textContent = caption;
  wrap.append(canvas, label);
  return wrap;
}

/** `img` centered in a `size` box, as `ledLogo` centers its own output. */
function drawCentered(fb: Framebuffer, size: number, img: LedImage): void {
  const x = PAD + Math.floor((size - img.width) / 2);
  const y = PAD + Math.floor((size - img.height) / 2);
  drawImage(fb, x, y, img);
}

/** Whether the pipeline outlines `image` at `size`: only then does the outline color show. */
function isOutlined(image: RgbaImage, size: number): boolean {
  const red = ledLogo(image, size, size, { outline: [255, 0, 0] });
  const blue = ledLogo(image, size, size, { outline: [0, 0, 255] });
  return !!red && !!blue && red.data.some((v, i) => v !== blue.data[i]);
}

function render(): void {
  const outline: Rgb = parseHex(outlineInput.value) ?? [255, 255, 255];
  const team = {
    abbreviation: abbrInput.value,
    color: colorInput.value,
    alternateColor: altInput.value,
  };
  const quote = { symbol: symbolInput.value, color: brandInput.value };
  const rows = SIZES.map((size) => {
    const row = document.createElement("div");
    row.className = "size";
    const heading = document.createElement("div");
    heading.className = "heading";
    const cells = document.createElement("div");
    cells.className = "cells";
    const image = decoded?.get(size);
    let note = "";
    if (image) {
      const plain = ledLogo(image, size);
      const colored = ledLogo(image, size, size, { outline });
      note = isOutlined(image, size) ? "outlined (dark edge)" : "not outlined";
      cells.append(
        cell(size, "ledLogo, default outline", (fb) => plain && drawCentered(fb, size, plain)),
        cell(
          size,
          "ledLogo, alternate outline",
          (fb) => colored && drawCentered(fb, size, colored),
        ),
        cell(size, "plain fit (downsample only, untrimmed)", (fb) =>
          drawCentered(fb, size, downsample(image, size, size)),
        ),
      );
    } else if (decoded) {
      note = "refused or failed to decode: the card would show its placeholder";
    }
    cells.append(
      cell(size, "drawBadge", (fb) => drawBadge(fb, PAD, PAD, size, team, FONTS)),
      cell(size, "drawTile", (fb) => drawTile(fb, PAD, PAD, size, quote, FONTS)),
    );
    heading.textContent = `${size} × ${size} LEDs${note ? ` · ${note}` : ""}`;
    row.append(heading, cells);
    return row;
  });
  sizes.replaceChildren(...rows);
}

/** Counts loads, so a file dropped while another decodes wins over it. */
let loads = 0;

async function load(file: File): Promise<void> {
  const run = ++loads;
  if (source.src) URL.revokeObjectURL(source.src);
  source.hidden = true;
  decoded = undefined;
  const kb = Math.round(file.size / 1024);
  if (file.size > MAX_LOGO_BYTES) {
    status.textContent = `${file.name}: ${kb} KB, over the ${MAX_LOGO_BYTES / 1024} KB the core accepts.`;
    decoded = new Map();
    render();
    return;
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (run !== loads) return;
  // The core reads the size from the file's header; here the browser's decoder tells us.
  let width = 0;
  let height = 0;
  try {
    const bitmap = await createImageBitmap(file);
    ({ width, height } = bitmap);
    bitmap.close();
  } catch {
    // Not an image the browser can read: decodeLogo refuses it below.
  }
  const logo = { bytes, type: file.type, width, height };
  const images = new Map<number, RgbaImage | null>();
  for (const size of SIZES) images.set(size, await decodeLogo(logo, size, size));
  if (run !== loads) return;
  decoded = images;
  source.src = URL.createObjectURL(file);
  source.hidden = false;
  status.textContent = `${file.name}: ${width} × ${height}, ${file.type || "unknown type"}, ${kb} KB · pipeline v${LOGO_PIPELINE_VERSION}`;
  render();
}

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (file) void load(file);
});
drop.addEventListener("dragover", (event) => {
  event.preventDefault();
  drop.classList.add("over");
});
drop.addEventListener("dragleave", (event) => {
  // Moving over the file input inside the drop zone isn't leaving it.
  if (!drop.contains(event.relatedTarget as Node | null)) drop.classList.remove("over");
});
drop.addEventListener("drop", (event) => {
  event.preventDefault();
  drop.classList.remove("over");
  const file = event.dataTransfer?.files[0];
  if (file) void load(file);
});
// A file dropped anywhere else would make the browser open it and leave the page.
window.addEventListener("dragover", (event) => event.preventDefault());
window.addEventListener("drop", (event) => event.preventDefault());
for (const input of [outlineInput, abbrInput, colorInput, altInput, symbolInput, brandInput]) {
  input.addEventListener("input", render);
}

render();
