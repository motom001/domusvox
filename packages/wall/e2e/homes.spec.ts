import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

// A made-up house with one empty floor, saved the way it was before there were several homes.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("domusvox.homes") !== null) return;
    const house = {
      schema: "domusvox.house/0.1",
      building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
      apartment: { rooms: [], walls: [] },
      household: { devices: [] },
    };
    localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
  });
});

test.describe("Homes (#214, #215)", () => {
  test.use({ locale: "en-GB" });

  test("takes the earlier house over as Home, adds, renames, switches and deletes with undo", async ({
    page,
  }) => {
    await page.goto("./homes.html");
    await expect(page.getByRole("heading", { level: 1, name: "Homes" })).toBeVisible();
    const homeRow = page.getByRole("row", { name: /^Home open/ });
    await expect(homeRow).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Areas" })
        .getByRole("link", { name: "Home", exact: true }),
    ).toBeVisible();
    await expectNoA11yViolations(page);

    // A new home starts with the setup assistant, empty, and its name is in the header.
    await page.getByLabel("Name of the new home").fill("Haus 48");
    await page.getByRole("button", { name: "Add and set up" }).click();
    await expect(page).toHaveURL(/setup\.html/);
    await expect(page.locator(".appbar__homes > summary")).toHaveText("Haus 48");
    await expect(page.getByText("Step 1 of")).toBeVisible();

    // Back to the list: rename, then open the first home again.
    await page.goto("./homes.html");
    await page.getByRole("button", { name: "Change Haus 48" }).click();
    await page.getByLabel("Name", { exact: true }).fill("Office building");
    await page.getByRole("button", { name: "Rename" }).click();
    await expect(page.locator(".homes__status")).toHaveText("Renamed to Office building.");
    await expect(page.locator(".appbar__homes > summary")).toHaveText("Office building");
    await expectNoA11yViolations(page);

    await page.getByRole("button", { name: "Delete Office building" }).click();
    await expect(page.locator(".homes__status")).toContainText("Office building is deleted.");
    await expect(page.getByRole("row", { name: /Office building/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("row", { name: /^Office building open/ })).toBeVisible();

    // Opening stays on the list and says so, with the ways on.
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await expect(page.locator(".homes__status")).toContainText("Home is open now.");
    await expect(page).toHaveTitle("Home · Homes · DomusVox");
    await page.getByRole("link", { name: "Show Home" }).click();
    await page.waitForURL((url) => url.pathname.endsWith("/"));
    await expect(page).toHaveTitle(/^Home · /);
    await expect(
      page
        .getByRole("navigation", { name: "Areas" })
        .getByRole("link", { name: "Home", exact: true }),
    ).toBeVisible();

    // The home's name in the header is a menu: switch homes there, or manage them (#356).
    const homes = page.locator(".appbar__homes");
    await expect(homes.locator("summary")).toHaveText("Home");
    await homes.locator("summary").click();
    await expect(homes.getByRole("button", { name: "Home", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(homes.getByRole("link", { name: "Manage homes" })).toHaveAttribute(
      "href",
      "./homes.html",
    );
    await expectNoA11yViolations(page);
    await homes.getByRole("button", { name: "Office building" }).click();
    await expect(homes.locator("summary")).toHaveText("Office building");
    await homes.locator("summary").click();
    await homes.getByRole("button", { name: "Home", exact: true }).click();
    await expect(homes.locator("summary")).toHaveText("Home");

    // Deleted for good: gone after the next visit as well.
    await page.goto("./homes.html");
    await page.getByRole("button", { name: "Change Office building" }).click();
    await page.getByRole("button", { name: "Delete Office building" }).click();
    await page.reload();
    await expect(page.getByRole("row", { name: /Office building/ })).toHaveCount(0);
    const keys = await page.evaluate(() => Object.keys(localStorage).sort());
    expect(keys.filter((k) => k.startsWith("domusvox.setup"))).toEqual(["domusvox.setup.home"]);
  });

  test("keeps a version per save and goes back to an earlier one", async ({ page }) => {
    // Version 1: the house as it was. Version 2: a room added in the floor plan editor.
    await page.goto("./plan-editor.html");
    const plan = page.getByRole("img", { name: /Floor plan of/ });
    const box = await plan.boundingBox();
    if (!box) throw new Error("No plan");
    await page.mouse.click(box.x + box.width / 3, box.y + box.height / 3);
    await expect(page.getByText(/added with a typical size/)).toBeVisible();

    await page.goto("./homes.html");
    await page.getByRole("button", { name: "Change Home" }).click();
    const versions = page.locator("summary", { hasText: "versions" });
    await expect(versions).toHaveText("2 versions");
    await versions.click();
    await expect(page.getByText(/floor plan edited/)).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByRole("button", { name: /^Go back to this/ }).click();
    await expect(page.locator(".homes__versions [role=status]")).toContainText(
      "Home is back at the state of",
    );
    await expect(versions).toHaveText("3 versions");
    await expect(page.getByText(/brought back/)).toBeVisible();
    const rooms = await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem("domusvox.setup.home") ?? "{}") as {
        house?: { apartment: { rooms: unknown[] } };
      };
      return state.house?.apartment.rooms.length;
    });
    expect(rooms).toBe(0);
  });
});
