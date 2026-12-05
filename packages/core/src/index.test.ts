import { describe, expect, it } from "vitest";
import { CORE_PACKAGE } from "./index";

describe("@openticker/core", () => {
  it("loads", () => {
    expect(CORE_PACKAGE).toBe("@openticker/core");
  });
});
