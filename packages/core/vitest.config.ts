import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// Two projects: fast node unit tests (`pnpm test`), and golden-image tests in headless Chromium
// (`pnpm --filter @openticker/core test:browser`, the macOS CI golden job).
export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          exclude: ["src/**/*.browser.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "browser",
          include: ["src/**/*.browser.test.ts"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: "chromium" }],
            // A desktop-sized page; the default (414 px wide) clips strips.
            viewport: { width: 1280, height: 720 },
            expect: {
              toMatchScreenshot: {
                // At most 32 pixels may differ (#260). LEDs are whole blocks of pixels, so a real
                // change is never that small: a missing `9-3` in Small is 171 pixels, and
                // `golden.browser.test.ts` checks that such a scene fails. pixelmatch already
                // skips anti-aliased pixels (`includeAA: false`), the noise between macOS versions.
                // (A 1% ratio let a whole missing line pass.)
                comparatorOptions: { allowedMismatchedPixels: 32 },
              },
            },
          },
        },
      },
    ],
  },
});
