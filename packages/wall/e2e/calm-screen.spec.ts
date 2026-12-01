import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** The calm screen on the wall (#191); ?idle=2 makes it come after two seconds. */
const WALL = "./?demo=still&wall&idle=2#plan";

test.use({ locale: "en-GB", timezoneId: "Europe/Berlin", viewport: { width: 1280, height: 800 } });

test("comes after a while without a touch and keeps what needs attention", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-01T12:05:00+01:00") });
  await page.goto(WALL);
  const calm = page.getByRole("button", { name: "Show the home" });
  await expect(calm).toHaveCount(0);
  await page.clock.runFor(2500);
  await expect(calm).toBeVisible();
  await expect(calm).toContainText("12:05");
  await expect(calm).toContainText("Tuesday");
  await expect(calm).toContainText("1 window open: Kitchen");
  await expect(calm).toHaveClass(/calm--attention/);
  await expect(calm).not.toHaveClass(/calm--night/);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});

test("is dark and dim at night", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-01T23:05:00+01:00") });
  await page.goto(WALL);
  await page.clock.runFor(2500);
  await expect(page.getByRole("button", { name: "Show the home" })).toHaveClass(/calm--night/);
});

test("a touch brings the home back and does nothing else", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-01T12:05:00+01:00") });
  await page.goto(WALL);
  const light = page.getByRole("button", { name: /Ceiling light, Kitchen/ });
  await page.clock.runFor(2500);
  const calm = page.getByRole("button", { name: "Show the home" });
  // A tap right where the kitchen light is: it only wakes the tablet.
  const box = await light.boundingBox();
  await page.mouse.click((box?.x ?? 0) + 5, (box?.y ?? 0) + 5);
  await expect(calm).toHaveCount(0);
  await expect(light).toHaveAttribute("aria-pressed", "false");
});

test("closes an open room panel when it comes", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-01T12:05:00+01:00") });
  await page.goto(WALL);
  await page
    .getByRole("button", { name: "Kitchen: show everything", exact: true })
    .click({ position: { x: 12, y: 40 } });
  await expect(page.getByRole("region", { name: "Kitchen" })).toBeVisible();
  await page.clock.runFor(2500);
  await page.getByRole("button", { name: "Show the home" }).click();
  await expect(page.getByRole("region", { name: "Kitchen" })).toHaveCount(0);
});

test("never comes outside wall mode", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-01T12:05:00+01:00") });
  await page.goto("./?demo=still&wall=0&idle=2#plan");
  await page.clock.runFor(5000);
  await expect(page.getByRole("button", { name: "Show the home" })).toHaveCount(0);
});
