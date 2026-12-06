import { defineConfig } from "@playwright/test";

/**
 * Persona journeys with screenshots (journeys/journey.ts, docs/guides/journeys.md).
 * They run against a DomusVox server that is already running, normally the
 * container image of the change, so openPlan3D under /plan/ is included:
 *   docker run --rm -p 8080:8080 ghcr.io/motom001/domusvox:next
 *   npm run journeys
 * JOURNEYS_URL names another address.
 */
export default defineConfig({
  testDir: "./journeys",
  testMatch: "*.journey.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  timeout: 90_000,
  use: {
    baseURL: process.env.JOURNEYS_URL ?? "http://localhost:8080",
    trace: "off",
    actionTimeout: 15_000,
    navigationTimeout: 20_000,
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: false,
    defaultBrowserType: "chromium",
    ...(process.env.PW_CHROMIUM_PATH
      ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } }
      : {}),
  },
  projects: [{ name: "journeys" }],
});
