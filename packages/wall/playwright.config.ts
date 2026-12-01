import { defineConfig, devices } from "@playwright/test";

/**
 * Browser checks for the Hallway View: accessibility (axe-core, WCAG 2.2 AA)
 * and the main use cases, on a landscape tablet as in the hallway.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    trace: "off",
    // An action that cannot happen fails with its reason instead of running into the test timeout.
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
    ...devices["Galaxy Tab S4 landscape"],
    defaultBrowserType: "chromium",
    // Optional: use a browser that is already installed (e.g. in a dev container).
    ...(process.env.PW_CHROMIUM_PATH
      ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } }
      : {}),
  },
  projects: [{ name: "tablet" }],
  webServer: {
    command: "npm run preview",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
  },
});
