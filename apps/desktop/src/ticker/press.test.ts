import { describe, expect, it } from "vitest";
import { DRAG_THRESHOLD, PressTracker } from "./press";

const press = (overrides: Partial<Parameters<PressTracker["down"]>[0]> = {}) => ({
  x: 100,
  y: 20,
  button: 0,
  alt: false,
  edge: null,
  ...overrides,
});

describe("PressTracker", () => {
  it("resizes at once from an edge", () => {
    const t = new PressTracker();
    expect(t.down(press({ edge: "East" }))).toBe("resize");
    expect(t.up()).toBe("none");
  });

  it("drags at once with Alt held, so a click never reaches an item", () => {
    const t = new PressTracker();
    expect(t.down(press({ alt: true }))).toBe("drag");
    expect(t.up()).toBe("none");
  });

  it("is a click when released without moving more than the threshold", () => {
    const t = new PressTracker();
    expect(t.down(press())).toBe("wait");
    expect(t.move(100 + DRAG_THRESHOLD, 20, 1)).toBe("none");
    expect(t.up()).toBe("click");
    expect(t.up()).toBe("none");
  });

  it("starts a drag once the pointer moves past the threshold, and only once", () => {
    const t = new PressTracker();
    t.down(press());
    expect(t.move(100, 20 + DRAG_THRESHOLD + 1, 1)).toBe("drag");
    expect(t.move(150, 40, 1)).toBe("none");
    expect(t.up()).toBe("none");
  });

  it("forgets a press whose button was released elsewhere", () => {
    const t = new PressTracker();
    t.down(press());
    // Moving with no button down: the release happened outside the window.
    expect(t.move(200, 20, 0)).toBe("none");
    expect(t.up()).toBe("none");
  });

  it("ignores other buttons", () => {
    const t = new PressTracker();
    expect(t.down(press({ button: 2 }))).toBe("ignore");
    expect(t.move(300, 20, 2)).toBe("none");
    expect(t.up()).toBe("none");
  });
});
