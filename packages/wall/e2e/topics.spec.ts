import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// A made-up house without any topic, as every new home starts (#502).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("domusvox.setup") !== null) return;
    const house = {
      schema: "domusvox.house/0.1",
      building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
      apartment: {
        rooms: [
          { id: "hall", floorId: "ground", name: "Hall", area: { x: 0, y: 0, width: 3, depth: 4 } },
        ],
      },
      household: { devices: [] },
    };
    localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
  });
});

test.describe("Topics (#502)", () => {
  test.use({ locale: "en-GB" });

  test("a new home shows no topic; switched on, its views stand under its name", async ({
    page,
  }) => {
    await page.goto("./");
    const views = page.getByRole("navigation", { name: "Views" });
    await expect(views.getByRole("link", { name: "Fuse box" })).toHaveCount(0);

    await page.goto("./customise.html");
    await expect(
      page.getByRole("heading", { level: 1, name: "Customise the Workbench" }),
    ).toBeVisible();
    const save = page.getByRole("button", { name: "Save" });
    await expect(save).toBeDisabled();
    await page
      .getByRole("checkbox", { name: "Show Electrical only for me, on this device" })
      .check();
    await save.click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    const workbench = page.getByRole("navigation", { name: "Views" });
    await expect(workbench.getByText("Electrical", { exact: true })).toBeVisible();
    await expect(workbench.getByRole("link", { name: "Fuse box" })).toBeVisible();

    await page.getByRole("checkbox", { name: "Show Water for everyone" }).check();
    await save.click();
    await expect(
      page.getByRole("checkbox", { name: "Show Water only for me, on this device" }),
    ).toBeChecked();

    await page.goto("./");
    await expect(
      page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Fuse box" }),
    ).toBeVisible();
  });

  test("the page passes the accessibility check", async ({ page }) => {
    await page.goto("./customise.html");
    await expect(page.getByRole("checkbox").first()).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
