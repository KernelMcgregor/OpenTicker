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
                // Up to 1% of pixels may differ: anti-aliasing noise between macOS versions on CI.
                comparatorOptions: { allowedMismatchedPixelRatio: 0.01 },
              },
            },
          },
        },
      },
    ],
  },
});
