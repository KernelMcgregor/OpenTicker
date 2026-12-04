import { describe, expect, it } from "vitest";
import { PLUGIN_API_VERSION } from "./index";

describe("@openticker/plugin-sdk", () => {
  it("exposes the plugin API version", () => {
    expect(PLUGIN_API_VERSION).toBe(1);
  });
});
