import { DEFAULT_LED_STYLE } from "@openticker/core";
import { describe, expect, it, vi } from "vitest";
import { type Board, restyleBoard } from "./board";

/** A board that only counts what's done to it. */
function fakeBoard(): Board {
  return {
    speed: 32,
    tickMs: 60_000,
    show: vi.fn(),
    resize: vi.fn(),
    tick: vi.fn(),
    itemAt: () => null,
    setPaused: vi.fn(),
    setStyle: vi.fn(),
    redraw: vi.fn(),
    dispose: vi.fn(),
  };
}

describe("restyleBoard", () => {
  it("builds a new board for a new height, with the style, and paints it once (#234)", () => {
    const old = fakeBoard();
    const built = fakeBoard();
    const make = vi.fn(() => built);
    expect(restyleBoard(old, 32, 16, DEFAULT_LED_STYLE, make)).toBe(built);
    expect(make).toHaveBeenCalledExactlyOnceWith(16);
    expect(old.dispose).toHaveBeenCalledOnce();
    // It was built with the style: restyling it would paint it a second time.
    expect(built.setStyle).not.toHaveBeenCalled();
  });

  it("restyles the board in place when the height is the same", () => {
    const board = fakeBoard();
    const make = vi.fn(fakeBoard);
    expect(restyleBoard(board, 32, 32, DEFAULT_LED_STYLE, make)).toBe(board);
    expect(make).not.toHaveBeenCalled();
    expect(board.dispose).not.toHaveBeenCalled();
    expect(board.setStyle).toHaveBeenCalledExactlyOnceWith(DEFAULT_LED_STYLE);
  });
});
