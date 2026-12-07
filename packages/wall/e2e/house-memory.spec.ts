import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** Due maintenance in the home's status and the whole house memory (#408). */
const STILL = "./?demo=still#plan";

test.describe("House memory line in English", () => {
  test.use({ locale: "en-GB" });

  test("says calmly what is due and opens the whole house memory", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-06T10:00:00"));
    await page.goto(STILL);
    const line = page.locator(".memory-line");
    await expect(line).toContainText("Due: Check the smoke alarms (Hallway)");
    await page.getByRole("button", { name: /Open house memory/ }).click();
    const panel = page.getByRole("region", { name: "House memory" }).first();
    await expect(panel.getByRole("heading", { name: "House memory", level: 2 })).toBeFocused();
    await expect(panel).toContainText("Service the heating");
    await expect(panel).toContainText("Hallway");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    await panel.getByRole("button", { name: "Done" }).first().click();
    await panel.getByRole("button", { name: "Save as done" }).click();
    await expect(line).toContainText("House memory: nothing due");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  });

  test("shows what is due on the calm screen too", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-06T10:00:00") });
    await page.goto("./?demo=still&wall&idle=2#plan");
    await page.clock.runFor(2500);
    await expect(page.locator(".calm__memory")).toHaveText("Due: Check the smoke alarms (Hallway)");
  });

  test("prints the maintenance proof without notes (#411)", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-06T10:00:00"));
    await page.goto(STILL);
    await page.getByRole("button", { name: /Open house memory/ }).click();
    await page.getByRole("button", { name: "Maintenance proof" }).click();
    const proof = page.getByRole("region", { name: "Maintenance proof" });
    const table = proof.getByRole("list");
    await expect(
      table.getByRole("listitem").filter({ hasText: "Service the heating" }),
    ).toContainText("Done on: January 20, 2026, January 21, 2025");
    await expect(table).toContainText("January 20, 2026");
    await expect(table).not.toContainText("Burner cleaned");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    await proof.getByRole("button", { name: "Back to the house memory" }).click();
    await expect(page.getByRole("button", { name: "Maintenance proof" })).toBeVisible();
  });
});

test("the memory line speaks German", async ({ browser }) => {
  const page = await browser.newPage({ locale: "de-DE" });
  await page.clock.setFixedTime(new Date("2026-12-06T10:00:00"));
  await page.goto(STILL);
  await expect(page.locator(".memory-line")).toContainText("Fällig: Rauchmelder prüfen (Flur)");
  await page.close();
});
