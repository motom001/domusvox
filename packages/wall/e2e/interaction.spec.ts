import { expect, test, type Locator } from "@playwright/test";

/**
 * Rules from docs/concept/10-interaction.md that hold on every page, whatever the page shows.
 */

/** The rotation of the arrow drawn before a fold-out line, in degrees. */
async function arrowAngle(summary: Locator): Promise<number | null> {
  return summary.evaluate((el) => {
    const style = getComputedStyle(el, "::before");
    if (style.content === "none" || style.borderRightWidth === "0px") return null;
    const m = new DOMMatrixReadOnly(style.transform);
    return Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI);
  });
}

test.describe("Interaction elements", () => {
  test.use({ locale: "en-GB" });

  test("every fold-out section shows an arrow that turns when it opens", async ({ page }) => {
    await page.goto("./setup.html");
    const summaries = page.locator("details:not(.choice-list__box) > summary");
    await expect(summaries.first()).toBeVisible();
    const count = await summaries.count();
    expect(count).toBeGreaterThan(1);
    for (let i = 0; i < count; i++) {
      const summary = summaries.nth(i);
      if (!(await summary.isVisible())) continue;
      expect(await arrowAngle(summary), await summary.innerText()).toBe(-45);
      await summary.click();
      expect(await arrowAngle(summary), await summary.innerText()).toBe(45);
      await summary.click();
    }
  });
});
