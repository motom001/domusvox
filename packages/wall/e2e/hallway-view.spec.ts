import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** The demo house without its simulated day, so states only change when a test acts. */
const STILL = "./?demo=still";

/** WCAG 2.2 AA, the minimum from docs/concept/07-guidelines.md. */
async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

test.describe("Hallway View in English", () => {
  test.use({ locale: "en-GB" });

  test("shows the state of the home and passes the accessibility check", async ({ page }) => {
    await page.goto(STILL);
    await expect(page.getByRole("heading", { level: 1, name: "Hallway View" })).toBeVisible();
    const status = page.getByRole("status");
    await expect(status).toContainText("1 window open: Kitchen");
    await expect(status).toContainText("2 lights on: Living room and Hallway");
    await expectNoA11yViolations(page);
  });

  test("switches a light on the floor plan (A2) and updates the status line (A1)", async ({
    page,
  }) => {
    await page.goto(STILL);
    const light = page.getByRole("button", { name: /Ceiling light, Kitchen/ });
    await expect(light).toHaveAttribute("aria-pressed", "false");
    await light.click();
    await expect(light).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("status")).toContainText(
      /3 lights on: Living room, Kitchen,? and Hallway/,
    );
  });

  test("raises and lowers a shutter with visible feedback within a second (A2)", async ({
    page,
  }) => {
    await page.goto(STILL);
    await page.getByRole("button", { name: "Upper floor" }).click();
    const shutter = page.getByRole("button", { name: /Shutter, Bedroom/ });
    await expect(shutter).toContainText("Down");
    await shutter.click();
    await expect(shutter).toContainText("Going up", { timeout: 1000 });
    await expect(shutter).toContainText("Up", { timeout: 10_000 });
    await expect(shutter).toHaveAccessibleName(/Tap to lower/);
  });

  test("works with the keyboard alone (Z2)", async ({ page }) => {
    await page.goto(STILL);
    await page.getByRole("button", { name: "List" }).focus();
    await page.keyboard.press("Enter");
    const hallway = page.getByRole("region", { name: "Hallway" });
    const light = hallway.getByRole("button", { name: /Ceiling light/ });
    await light.focus();
    await page.keyboard.press("Space");
    await expect(light).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("status")).toContainText("1 light on: Living room");
  });

  test("offers every room as a list (Z1) and passes the accessibility check", async ({ page }) => {
    await page.goto(STILL);
    await page.getByRole("button", { name: "List" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Ground floor" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 3 })).toHaveCount(10);
    await expectNoA11yViolations(page);
  });

  test("large text and high contrast are one tap away (R3)", async ({ page }) => {
    await page.goto(STILL);
    await page.getByRole("button", { name: "Larger text" }).click();
    await page.getByRole("button", { name: "High contrast" }).click();
    await expect(page.locator("html")).toHaveClass(/large-text/);
    await expect(page.locator("html")).toHaveClass(/high-contrast/);
    await expectNoA11yViolations(page);
  });

  test("every control is at least 48 px tall", async ({ page }) => {
    await page.goto(STILL);
    for (const button of await page.getByRole("button").all()) {
      const box = await button.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
    }
  });
});

test.describe("Hallway View in German", () => {
  test.use({ locale: "de-DE" });

  test("speaks German and passes the accessibility check", async ({ page }) => {
    await page.goto(STILL);
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(page.getByRole("heading", { level: 1, name: "Flurblick" })).toBeVisible();
    await expect(page.getByRole("status")).toContainText("1 Fenster offen: Küche");
    await expectNoA11yViolations(page);
  });

  test("switches to English and remembers it", async ({ page }) => {
    await page.goto(STILL);
    await page.getByRole("button", { name: "English" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Hallway View" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Hallway View" })).toBeVisible();
  });
});

test.describe("Demo house", () => {
  test.use({ locale: "en-GB" });

  test("changes by itself, like a real home (#4)", async ({ page }) => {
    await page.clock.install();
    await page.goto("./");
    const status = page.getByRole("status");
    await expect(status).not.toContainText("Bathroom");
    await page.clock.runFor(16_000);
    await expect(status).toContainText(/windows open: .*Bathroom/);
  });
});

test.describe("Wall tablet", () => {
  // A current 11-inch Android tablet in landscape, e.g. Galaxy Tab A11+.
  test.use({ locale: "de-DE", viewport: { width: 1280, height: 800 } });

  test("shows status and the whole floor plan without scrolling (A1)", async ({ page }) => {
    await page.goto(STILL);
    for (const part of [page.getByRole("status"), page.locator(".plan__canvas")]) {
      const box = await part.boundingBox();
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(800);
    }
  });

  test("can be installed as a full screen app", async ({ page, request }) => {
    await page.goto(STILL);
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    const manifest = (await (await request.get(href ?? "")).json()) as Record<string, unknown>;
    expect(manifest).toMatchObject({ display: "fullscreen", orientation: "landscape" });
  });
});
