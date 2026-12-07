import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

// A made-up house with a hallway and a kitchen, without a fuse box yet.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("domusvox.homes") !== null) return;
    const house = {
      schema: "domusvox.house/0.1",
      building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
      apartment: {
        rooms: [
          {
            id: "hallway",
            floorId: "ground",
            name: "Hallway",
            area: { x: 0, y: 0, width: 2, depth: 4 },
          },
          {
            id: "kitchen",
            floorId: "ground",
            name: "Kitchen",
            area: { x: 2, y: 0, width: 4, depth: 4 },
          },
        ],
      },
      household: { devices: [] },
    };
    localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
  });
});

/** The middle of a free place on a rail, to drop onto. */
async function freePlace(page: Page, row: number, slot: number) {
  const box = await page
    .getByRole("button", { name: `Row ${row}, place ${slot}, free` })
    .boundingBox();
  if (!box) throw new Error("no place");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.describe("Fuse box in the Workbench (#440)", () => {
  test.use({ locale: "en-GB" });

  test("sets up the box, takes parts in by dragging and by tapping, and lists the labels", async ({
    page,
  }) => {
    await page.goto("./fuse-box.html");
    await expect(page.getByRole("heading", { level: 1, name: "Fuse box" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "What does your fuse box look like?" }),
    ).toBeVisible();
    await page.getByLabel("Room").selectOption("hallway");
    await page.getByRole("spinbutton", { name: "Rows" }).fill("2");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Create fuse box" }).click();
    await expect(page.getByRole("group", { name: "Row 2, 12 places" })).toBeVisible();

    // Drag a residual current device from the parts to the start of row 1.
    const pick = page.getByRole("button", { name: "Residual current device" });
    const from = await pick.boundingBox();
    if (!from) throw new Error("no part");
    const to = await freePlace(page, 1, 1);
    await page.mouse.move(from.x + 10, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByRole("button", { name: /^F1 Residual current device/ })).toBeVisible();

    // Tap a circuit breaker, then tap a free place behind the RCD.
    await page.getByRole("button", { name: "Circuit breaker", exact: true }).click();
    await page.getByRole("button", { name: "Row 1, place 5, free" }).click();
    const breaker = page.getByRole("button", { name: /^F2 Circuit breaker/ });
    await expect(breaker).toBeVisible();

    // Name it and give its values; the legend shows them.
    await page.getByLabel("What for").fill("Kitchen sockets");
    await page.getByLabel("What for").press("Tab");
    await page.getByLabel("Rated current (A)").fill("16");
    await page.getByLabel("Rated current (A)").press("Tab");
    await page.getByLabel("Curve").selectOption("B");
    await page.getByLabel("Behind").selectOption({ label: "F1, Residual current device" });
    const legend = page.getByRole("region", { name: "Labels" });
    await expect(
      legend.getByRole("row", { name: /F2 Circuit breaker B16 Kitchen sockets/ }),
    ).toBeVisible();

    // Arrow keys move the chosen part; it stays in the box after a reload.
    await page.getByRole("button", { name: /^F2 Circuit breaker/ }).focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("button", { name: "Row 1, place 5, free" })).toBeAttached();
    await page.reload();
    await expect(
      page.getByRole("button", { name: /^F2 Circuit breaker B16 Kitchen sockets/ }),
    ).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("says calmly when a part does not fit", async ({ page }) => {
    await page.goto("./fuse-box.html");
    await page.getByRole("button", { name: "Create fuse box" }).click();
    await page.getByRole("button", { name: "Residual current device" }).click();
    await page.getByRole("button", { name: "Row 1, place 10, free" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "It does not fit there" }),
    ).toBeVisible();
  });
});
