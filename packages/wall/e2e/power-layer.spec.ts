import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** The demo house without its simulated day. */
const STILL = "./?demo=still#plan";

test.describe("electrical layer on the floor plan", () => {
  test.use({ locale: "en-GB" });

  test("shows the points with their breaker and simulates switching off", async ({ page }) => {
    await page.goto(STILL);
    // Off by default: the plan shows the devices, not the electrical layer.
    await expect(page.locator(".power-panel")).toHaveCount(0);
    await expect(page.locator(".power")).toHaveCount(0);
    await page.locator("summary", { hasText: "Layers" }).click();
    await page.getByRole("button", { name: "Electrical" }).click();
    await page.keyboard.press("Escape");
    const panel = page.getByRole("region", { name: "Electrical: what is fed by which breaker" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("list", { name: "Legend" })).toContainText("Lights");
    await expect(page.getByRole("img", { name: /Light 1 · Kitchen.*breaker F6/ })).toBeVisible();

    await panel.getByRole("button", { name: "Simulation: off" }).click();
    await expect(panel.getByRole("status")).toContainText("Everything has power");
    await page.getByRole("button", { name: /Light 1 · Kitchen.*breaker F6$/ }).click();
    await expect(panel.getByRole("status")).toContainText("Switched off: F6");
    await expect(
      page.getByRole("button", { name: /Light 1 · Kitchen.*without power/ }),
    ).toHaveAttribute("aria-pressed", "true");

    // The RCD in front takes the kitchen sockets with it.
    await panel.getByRole("button", { name: /^F3 on\b.*switch off/ }).click();
    await expect(panel.getByRole("status")).toContainText("Switched off: F3, F6");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);

    await panel.getByRole("button", { name: "Switch everything on" }).click();
    await expect(panel.getByRole("status")).toContainText("Everything has power");
  });
});
