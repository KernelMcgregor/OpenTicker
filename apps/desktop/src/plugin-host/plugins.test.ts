import { describe, expect, it } from "vitest";
import { PLUGINS } from "./plugins";

/** Every plugin.json in the repo, read at test time by Vite. */
const manifests = import.meta.glob<{ id: string }>("../../../../plugins/*/plugin.json", {
  eager: true,
  import: "default",
});

describe("built-in plugins", () => {
  it("are exactly the plugins with a plugin.json, each under its own id", () => {
    const ids = Object.values(manifests)
      .map((manifest) => manifest.id)
      .sort();
    expect(ids.length).toBeGreaterThan(0);
    expect(Object.keys(PLUGINS).sort()).toEqual(ids);
    for (const [id, plugin] of Object.entries(PLUGINS)) expect(plugin.id).toBe(id);
  });
});
