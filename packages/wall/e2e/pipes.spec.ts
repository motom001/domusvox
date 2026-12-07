import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

// The demo house with its drinking water, and the topics water and gas shown.
test.beforeEach(async ({ page }) => {
  await page.addInitScript((house) => {
    if (localStorage.getItem("domusvox.homes") !== null) return;
    localStorage.setItem(
      "domusvox.setup",
      JSON.stringify({ step: "done", house: { ...house, topics: ["water", "gas"] } }),
    );
  }, demo);
});

test.describe("Water and gas (#557)", () => {
  test.use({ locale: "en-GB" });

  test("says where the main stopcock is and what to close for a tap", async ({ page }) => {
    await page.goto("./pipes.html?water&home");
    await expect(page.getByRole("heading", { name: "Where is the main stopcock?" })).toBeVisible();
    await expect(page.getByText("Main stopcock", { exact: true })).toBeVisible();
    await page.getByLabel("So nothing comes out at").selectOption({ label: "Sink · Guest toilet" });
    const valves = page.locator(".pipes__valves li");
    await expect(valves).toHaveText(["Valve ground floor · Laundry", "Main stopcock · Laundry"]);
    await expect(page.getByRole("button", { name: "Add part" })).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("adds a gas meter, a gas cock and a pipe in the Workbench", async ({ page }) => {
    await page.goto("./pipes.html?gas");
    await expect(page.getByRole("heading", { name: "Gas", level: 1 })).toBeVisible();
    await expect(page.getByText("Not known yet.")).toBeVisible();
    await page.getByLabel("Kind").selectOption({ label: "Meter" });
    await page.getByRole("button", { name: "Add part" }).click();
    await page.getByLabel("Kind").selectOption({ label: "Gas cock" });
    await page.getByLabel("Name").fill("Main gas cock");
    await page.getByLabel("Room").selectOption({ label: "Laundry" });
    await page.getByRole("button", { name: "Add part" }).click();
    await page.getByLabel("From").selectOption({ label: "Meter" });
    await page.getByLabel("To").selectOption({ label: "Main gas cock" });
    await page.getByRole("button", { name: "Add pipe" }).click();
    await expect(page.getByRole("status")).toHaveText("Pipe from Meter to Main gas cock added.");
    await expect(page.locator(".pipes__answer .result")).toHaveText("Main gas cock · Laundry");
    await expectNoA11yViolations(page);
    // The view stands under its topic in the Workbench.
    await expect(page.getByRole("link", { name: "Gas" })).toBeVisible();
  });
});
