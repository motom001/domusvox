import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

// A made-up house on two floors with a stairwell, without flats yet.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("domusvox.homes") !== null) return;
    const room = (id: string, floorId: string, name: string, x: number) => ({
      id,
      floorId,
      name,
      area: { x, y: 0, width: 3, depth: 4 },
    });
    const house = {
      schema: "domusvox.house/0.1",
      building: {
        name: "Test",
        floors: [
          { id: "ground", level: 0, name: "Ground floor" },
          { id: "upper", level: 1, name: "Upper floor" },
        ],
      },
      apartment: {
        rooms: [
          room("stairs-0", "ground", "Stairwell", 0),
          room("living-0", "ground", "Living room", 3),
          room("kitchen-0", "ground", "Kitchen", 6),
          room("stairs-1", "upper", "Landing", 0),
          room("living-1", "upper", "Living room upstairs", 3),
        ],
      },
      household: { devices: [] },
    };
    localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
  });
});

test.describe("Flats in the Workbench (#499)", () => {
  test.use({ locale: "en-GB" });

  test("groups rooms into a flat and a shared zone and says which are in none", async ({
    page,
  }) => {
    await page.goto("./flats.html");
    await expect(page.getByRole("heading", { level: 1, name: "Flats" })).toBeVisible();
    await expect(page.getByText("The whole house is one home.")).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByLabel("Name").fill("Ground floor flat");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("status")).toHaveText(
      "“Ground floor flat” added. Now tick its rooms.",
    );
    const flat = page.getByRole("region", { name: /Ground floor flat/ });
    await flat.getByRole("checkbox", { name: "Living room", exact: true }).check();
    await flat.getByRole("checkbox", { name: "Kitchen" }).check();
    await expect(page.getByRole("status")).toHaveText("Kitchen is now in “Ground floor flat”.");

    await page.getByLabel("Name").fill("Shared");
    await page.getByLabel("Kind").selectOption("shared");
    await page.getByRole("button", { name: "Add" }).click();
    const shared = page.getByRole("region", { name: /^Shared/ });
    await shared.getByRole("checkbox", { name: "Stairwell" }).check();
    await shared.getByRole("checkbox", { name: "Landing" }).check();

    // Not yet in a flat: the upstairs living room, which tablets with flats do not see.
    const loose = page.getByRole("region", { name: "In no flat yet" });
    await expect(loose.getByRole("listitem")).toHaveText(["Living room upstairs"]);
    await expectNoA11yViolations(page);

    // Ticking a room of another flat moves it.
    await shared.getByRole("checkbox", { name: /^Kitchen/ }).check();
    await expect(flat.getByRole("checkbox", { name: /^Kitchen/ })).not.toBeChecked();
    await page.screenshot({ path: "test-results/flats.png", fullPage: true });

    // Kept: the page reads the same after a reload.
    await page.reload();
    await expect(
      page.getByRole("region", { name: /^Shared/ }).getByRole("checkbox", { name: /^Kitchen/ }),
    ).toBeChecked();
  });
});
