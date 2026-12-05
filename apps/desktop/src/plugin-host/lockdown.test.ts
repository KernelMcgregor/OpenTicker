import { describe, expect, it } from "vitest";
import { BLOCKED } from "./lockdown";

describe("worker lockdown", () => {
  it("removes every way to reach the network or load code", () => {
    for (const name of BLOCKED) {
      expect((globalThis as Record<string, unknown>)[name], name).toBeUndefined();
    }
  });

  it("can't be undone by a plugin", () => {
    expect(() => {
      (globalThis as Record<string, unknown>).fetch = () => {};
    }).toThrow();
    expect(globalThis.fetch).toBeUndefined();
  });
});
