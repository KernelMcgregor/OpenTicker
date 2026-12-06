// Golden-image tests (renderer-change skill): each playground scene drawn in headless Chromium and
// compared with its committed PNG. Run with `pnpm --filter @openticker/core test:browser`; after a
// deliberate change, update the references with `-u` and say why in the PR.
import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { SCENES, type Scene, sceneRenderer } from "../../playground/scenes";

document.body.style.margin = "0";
// The board is black (design.md), as in the ticker window: on a lighter page the 5% unlit dots
// (ADR 0017) would read darker than the gaps between them.
document.body.style.background = "#000";

describe("renderer goldens", () => {
  it.each(SCENES.map((scene): [string, Scene] => [scene.name, scene]))(
    "%s",
    async (name, scene) => {
      const canvas = document.createElement("canvas");
      canvas.dataset.testid = name;
      canvas.style.display = "block";
      document.body.replaceChildren(canvas);
      sceneRenderer(canvas, scene)(scene.offset ?? 0);
      await expect.element(page.getByTestId(name)).toMatchScreenshot(name);
    },
  );
});
