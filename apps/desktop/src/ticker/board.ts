// The ticker's board. On the 16- and 32-row boards it plays channels of cards (`ChannelView`,
// #63); at 8 and 64 rows it keeps the plain strip (`TapeView`) until those looks are built
// (build plan, phase 8). Both draw once and move by compositor animations, never per frame.
import {
  type Channel,
  ChannelView,
  Compositor,
  type LedRows,
  LedStrip,
  type LedStyle,
  type LogoLookup,
  parseBdf,
  TapeView,
  type TickerItem,
  typeLadder,
} from "@openticker/core";
import font4x6 from "../../../../assets/fonts/4x6.bdf?raw";
import font5x7 from "../../../../assets/fonts/5x7.bdf?raw";
import font6x10 from "../../../../assets/fonts/6x10.bdf?raw";
import font7x13B from "../../../../assets/fonts/7x13B.bdf?raw";
import font9x15 from "../../../../assets/fonts/9x15.bdf?raw";
import font9x15B from "../../../../assets/fonts/9x15B.bdf?raw";
import font10x20 from "../../../../assets/fonts/10x20.bdf?raw";
import { fontFor } from "./display";

/** What the board shows: the strip takes the items, the channel board the channels. */
export interface BoardContent {
  readonly items: readonly TickerItem[];
  readonly channels: readonly Channel[];
  readonly stale: ReadonlySet<TickerItem>;
}

/** A board in the window, whichever kind it is. */
export interface Board {
  /** LEDs per second. */
  speed: number;
  /** How often to call `tick`. */
  readonly tickMs: number;
  show(content: BoardContent, now: Date): void;
  /** The window's size or pixel ratio changed. */
  resize(): void;
  tick(now: Date): void;
  itemAt(clientX: number, clientY: number): TickerItem | null;
  setPaused(paused: boolean): void;
  setStyle(style: LedStyle): void;
  /** Logos became ready: lay the cards out again, in place. */
  redraw(): void;
  dispose(): void;
}

const FONTS = { "5x7": font5x7, "9x15": font9x15 } as const;

/** The type ladder, parsed once (packages/core `typeLadder`). */
let ladder: ReturnType<typeof typeLadder> | undefined;
function theLadder() {
  ladder ??= typeLadder({
    "4x6": parseBdf(font4x6),
    "5x7": parseBdf(font5x7),
    "6x10": parseBdf(font6x10),
    "9x15": parseBdf(font9x15),
    "10x20": parseBdf(font10x20),
    "9x15B": parseBdf(font9x15B),
    "7x13B": parseBdf(font7x13B),
  });
  return ladder;
}

function compositor(): Compositor {
  return new Compositor((width, height) => {
    const layer = new OffscreenCanvas(width, height);
    const ctx = layer.getContext("2d");
    if (!ctx) throw new Error("no 2D offscreen canvas");
    return { image: layer, ctx };
  });
}

/** A board `rows` LEDs tall in `container`; cards get their logos from `logo`. */
export function makeBoard(
  container: HTMLElement,
  rows: LedRows,
  style: LedStyle,
  logo?: LogoLookup,
): Board {
  if (rows === 16 || rows === 32) {
    const view = new ChannelView(container, rows, theLadder(), compositor, style);
    view.logo = logo;
    return {
      get speed() {
        return view.speed;
      },
      set speed(speed: number) {
        view.speed = speed;
      },
      get tickMs() {
        return view.tickMs;
      },
      show: (content, now) => view.setChannels(content.channels, now),
      resize: () => view.layout(),
      tick: (now) => view.tick(now),
      itemAt: (x, y) => view.itemAt(x, y),
      setPaused: (paused) => view.setPaused(paused),
      setStyle: (s) => view.setStyle(s),
      redraw: () => view.redraw(),
      dispose: () => view.dispose(),
    };
  }
  const view = new TapeView(
    container,
    new LedStrip(parseBdf(FONTS[fontFor(rows)]), rows),
    compositor,
    style,
  );
  return {
    get speed() {
      return view.speed;
    },
    set speed(speed: number) {
      view.speed = speed;
    },
    get tickMs() {
      return view.tickMs;
    },
    show: (content, now) => view.layout(content.items, now, content.stale),
    resize: () => view.layout(),
    tick: (now) => view.tick(now),
    itemAt: (x, y) => view.itemAt(x, y),
    setPaused: (paused) => view.setPaused(paused),
    setStyle: (s) => view.setStyle(s),
    // The strip draws no logos.
    redraw: () => {},
    dispose: () => view.dispose(),
  };
}

/**
 * Puts a display's height and style on the board: a new board from `make` (built with the style,
 * so painted once) if the height changed, else the style in place. Returns the board to use.
 */
export function restyleBoard(
  board: Board,
  rows: LedRows,
  wanted: LedRows,
  style: LedStyle,
  make: (rows: LedRows) => Board,
): Board {
  if (wanted === rows) {
    board.setStyle(style);
    return board;
  }
  board.dispose();
  return make(wanted);
}
