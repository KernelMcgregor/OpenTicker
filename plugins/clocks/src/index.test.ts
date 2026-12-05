import { describe, expect, it } from "vitest";
import { apiVersion, id } from "./index";

describe("clocks plugin", () => {
  it("targets the current plugin API through the SDK", () => {
    expect(id).toBe("clocks");
    expect(apiVersion).toBe(1);
  });
});
