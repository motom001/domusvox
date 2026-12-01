import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Wall mode (#190) on the hallway tablet: Galaxy Tab A11+ in landscape. */
const WALL = "./?demo=still&wall#plan";

test.use({ locale: "en-GB", viewport: { width: 1280, height: 800 } });

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

/** The whole floor plan and the status line are on screen, nothing scrolls. */
async function expectHomeFillsScreen(page: Page) {
  const status = page.getByRole("status");
  await expect(status).toContainText("1 window open: Kitchen");
  await expect(status).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".plan__canvas")).toBeInViewport({ ratio: 1 });
  const [scrollWidth, scrollHeight] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.scrollHeight,
  ]);
  expect(scrollWidth).toBeLessThanOrEqual(1280);
  expect(scrollHeight).toBeLessThanOrEqual(800);
}

test("the home fills the screen, the views column is folded and the footer gone", async ({
  page,
}) => {
  await page.goto(WALL);
  await expectHomeFillsScreen(page);
  const plan = await page.locator(".plan__canvas").boundingBox();
  // At least two thirds of the screen width, or nearly its full height.
  expect(Math.max((plan?.width ?? 0) / 1280, (plan?.height ?? 0) / 800)).toBeGreaterThan(0.66);
  await expect(page.getByRole("navigation", { name: /views/i })).toBeHidden();
  await expect(page.locator("footer")).toHaveCount(0);
  await expectNoA11yViolations(page);
});

test("floors are large buttons while the views column is folded", async ({ page }) => {
  await page.goto(WALL);
  const floors = page.getByRole("group", { name: "Floor" });
  await expect(floors).toBeVisible();
  await floors.getByRole("button", { name: "Upper floor" }).click();
  await expect(page.getByRole("region", { name: /Upper floor/ })).toBeVisible();
  // One tap on the divider brings the views back; the floors are then in its tree.
  await page.getByRole("separator").click();
  await expect(page.getByRole("navigation", { name: /views/i })).toBeVisible();
  await expect(floors).toBeHidden();
});

test("the demo notice and the source code link are in the Display menu", async ({ page }) => {
  await page.goto(WALL);
  await page.locator("summary", { hasText: "Display" }).click();
  await expect(page.getByText(/Demo house with simulated devices/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Source code" })).toBeVisible();
});

for (const [name, settings, scheme] of [
  ["larger text", { largeText: true, highContrast: false }, "light"],
  ["high contrast", { largeText: false, highContrast: true }, "light"],
  ["the dark look", { largeText: false, highContrast: false }, "dark"],
] as const) {
  test(`fits the screen with ${name}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.addInitScript((s) => {
      localStorage.setItem("domusvox.wall.settings", JSON.stringify(s));
    }, settings);
    await page.goto(WALL);
    await expectHomeFillsScreen(page);
    await expectNoA11yViolations(page);
  });
}

test("stays on for later visits and turns off with ?wall=0", async ({ page }) => {
  await page.goto(WALL);
  await page.goto("./?demo=still#plan");
  await expect(page.locator("html")).toHaveClass(/\bwall\b/);
  await page.goto("./?demo=still&wall=0#plan");
  await expect(page.locator("html")).not.toHaveClass(/\bwall\b/);
  await expect(page.locator("footer")).toBeVisible();
});

test("the floor plan looks like a home: floors, furniture and the glow of lights (#192)", async ({
  page,
}) => {
  await page.goto(WALL);
  const living = page.getByRole("group", { name: "Living room" });
  await expect(living).toHaveClass(/room--wood/);
  await expect(living).toHaveClass(/room--lit/);
  await expect(page.getByRole("group", { name: "Kitchen" })).toHaveClass(/room--tiles/);
  // Furniture is only a picture: drawn, but hidden from screen readers.
  await expect(living.locator(".room__furniture polygon")).not.toHaveCount(0);
  await expect(living.locator(".room__furniture")).toHaveAttribute("aria-hidden", "true");
  // The glow follows the light, and the state stays in words.
  const light = page.getByRole("button", { name: /Ceiling light, Living room/ });
  await light.click();
  await expect(living).not.toHaveClass(/room--lit/);
  await expect(light).toContainText("Off");
});
