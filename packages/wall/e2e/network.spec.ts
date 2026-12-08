import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };

// The sample house: a router and a switch in the laundry (#468).
test.beforeEach(async ({ page }) => {
  const house = Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"));
  await page.addInitScript((h) => {
    if (localStorage.getItem("domusvox.homes") !== null) return;
    localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house: h }));
  }, house);
});

test.describe("Network in the Workbench (#467, #609)", () => {
  test.use({ locale: "en-GB" });

  test("lists the boxes, counts handsets and leads to the floor plan", async ({ page }) => {
    await page.goto("./network.html");
    await expect(page.getByRole("heading", { level: 1, name: "Network" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Show in the floor plan" })).toHaveAttribute(
      "href",
      "./plan-editor.html",
    );
    const router = page.locator(".network__device-row", { hasText: "Router" }).first();
    await expect(router).toBeVisible();

    // DECT (#531): turn it on at the router; the count of handsets follows.
    await router.getByRole("checkbox", { name: "DECT" }).check();
    await expect(router).toContainText("Handsets: 0 of 6");

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
  });
});
