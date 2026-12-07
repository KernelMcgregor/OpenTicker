// Golden-image tests (renderer-change skill): each playground scene drawn in headless Chromium and
// compared with its committed PNG. Run with `pnpm --filter @openticker/core test:browser`; after a
// deliberate change, update the references with `-u` and say why in the PR.
import { describe, expect, it } from "vitest";
import { page, server } from "vitest/browser";
import { SCENES, type Scene, sceneRenderer } from "../../playground/scenes";
import { NFL_PRE, SAMPLE_GAMES } from "../testing/games";
import { gamesSpecimen } from "../testing/specimens";

document.body.style.margin = "0";
// The board is black (design.md), as in the ticker window: on a lighter page the 5% unlit dots
// (ADR 0017) would read darker than the gaps between them.
document.body.style.background = "#000";

/** Draws `scene` on a fresh canvas with test id `name`. */
function draw(name: string, scene: Scene) {
  const canvas = document.createElement("canvas");
  canvas.dataset.testid = name;
  canvas.style.display = "block";
  document.body.replaceChildren(canvas);
  sceneRenderer(canvas, scene)(scene.offset ?? 0);
  return page.getByTestId(name);
}

describe("renderer goldens", () => {
  it.each(SCENES.map((scene): [string, Scene] => [scene.name, scene]))(
    "%s",
    async (name, scene) => {
      await expect.element(draw(name, scene)).toMatchScreenshot(name);
    },
  );
});

describe("the golden tolerance (#260)", () => {
  // `-u` would save the wrong picture over the golden, so this only runs when comparing.
  const updating = server.config.snapshotOptions.updateSnapshot === "all";

  it.skipIf(updating)("fails a golden missing one short line of Small text", async () => {
    const name = "card-games-32";
    const scene = SCENES.find((s) => s.name === name);
    if (!scene) throw new Error(`no scene ${name}`);
    expect(SAMPLE_GAMES[0]).toBe(NFL_PRE);
    // KC's record (`9-3`, Small muted) left out; BUF's is wider, so nothing else moves.
    const { record: _, ...away } = NFL_PRE.away;
    const games = [{ ...NFL_PRE, away }, ...SAMPLE_GAMES.slice(1, 3)];
    const missing: Scene = { ...scene, specimen: (fb) => gamesSpecimen(fb, 32, games) };
    await expect(
      expect.element(draw(name, missing), { timeout: 2_000 }).toMatchScreenshot(name),
    ).rejects.toThrow(/differ/);
  });
});
