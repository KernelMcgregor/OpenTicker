// The channels page: TIMES and NEWS played by `ChannelView`, as the ticker window plays them,
// on the 32- and 16-row boards. `?full` fills the window with the 32-row board.
import { Compositor } from "../src/led/compositor";
import { COLORS } from "../src/led/palette";
import type { CardRows } from "../src/render/cards";
import type { Channel } from "../src/render/channel";
import { ChannelView } from "../src/render/channel-view";
import { LADDER, SAMPLE_CLOCKS, SAMPLE_HEADLINES } from "../src/testing/specimens";

/** The mockup's channels (`CHANNELS` in docs/design-refs/board-mockup.html). */
const SAMPLE_CHANNELS: readonly Channel[] = [
  { key: "times", label: "TIMES", short: "TIME", color: [190, 150, 255], items: SAMPLE_CLOCKS },
  { key: "weather", label: "WEATHER", short: "WX", color: COLORS.price, items: [] },
  { key: "news", label: "NEWS", short: "NEWS", color: COLORS.text, items: SAMPLE_HEADLINES },
];

const compositor = () =>
  new Compositor((w, h) => {
    const layer = new OffscreenCanvas(w, h);
    const ctx = layer.getContext("2d");
    if (!ctx) throw new Error("no 2D offscreen canvas");
    return { image: layer, ctx };
  });

const boards = document.getElementById("boards");
if (!boards) throw new Error("channels page is missing elements");
const full = new URLSearchParams(location.search).has("full");
if (full) document.body.classList.add("full");

const sizes: [CardRows, number, number][] = full
  ? [[32, 0, 0]]
  : [
      [32, 1204, 128],
      [16, 1204, 64],
    ];
for (const [rows, width, height] of sizes) {
  const label = document.createElement("div");
  label.className = "label";
  label.textContent = `${rows} rows, ${width}×${height}`;
  const box = document.createElement("div");
  box.className = "board";
  if (!full) Object.assign(box.style, { width: `${width}px`, height: `${height}px` });
  boards.append(label, box);
  const view = new ChannelView(box, rows, LADDER, compositor);
  view.setChannels(SAMPLE_CHANNELS);
  box.addEventListener("mouseenter", () => view.setPaused(true));
  box.addEventListener("mouseleave", () => view.setPaused(false));
  window.addEventListener("resize", () => view.layout());
  setInterval(() => view.tick(), 1000);
}
