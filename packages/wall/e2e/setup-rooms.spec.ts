import AxeBuilder from "@axe-core/playwright";
import { createDemoHouse } from "@domusvox/demo-house";
import { expect, test, type Page } from "@playwright/test";

// Fictional scans from packages/domusvox-roomplan/fixtures. Never use a real scan here.
const fixture = (name: string) =>
  new URL(`../../domusvox-roomplan/fixtures/${name}`, import.meta.url).pathname;

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

// The setup assistant at its last step, with a house that has no rooms yet.
const demo = createDemoHouse();
const finished = {
  step: "done",
  example: true,
  house: {
    ...demo,
    apartment: { ...demo.apartment, rooms: [], walls: [], openings: [] },
    household: { devices: [] },
  },
};

test.describe("Setup assistant, rooms", () => {
  test.use({ locale: "en-GB" });

  test("imports a flat, adds a room next to it, rescans and undoes, all on the device (B7, U3)", async ({
    page,
  }) => {
    const sent: string[] = [];
    page.on("request", (request) => {
      if (!request.url().startsWith("http://localhost")) sent.push(request.url());
    });
    await page.addInitScript((state) => {
      if (!sessionStorage.getItem("seeded")) {
        localStorage.setItem("domusvox.setup", state);
        sessionStorage.setItem("seeded", "1");
      }
    }, JSON.stringify(finished));
    await page.goto("./setup.html");
    await expect(page.getByRole("heading", { level: 3, name: "Rooms" })).toBeVisible();
    await expect(page.getByText("There are no rooms on this floor yet.")).toBeVisible();
    await expectNoA11yViolations(page);

    // A whole flat at once.
    await page
      .getByLabel("Choose a room scan (USDZ)")
      .setInputFiles(fixture("flat-multi-room.usdz"));
    await expect(page.getByText("flat-multi-room.usdz: 5 rooms found.")).toBeVisible();
    await page.getByRole("button", { name: "Add to the floor plan" }).click();
    await expect(page.getByText(/^Added to the floor plan: .*Kitchen/)).toBeVisible();
    const list = page.getByRole("list").filter({ hasText: "Kitchen:" });
    await expect(list.getByRole("listitem")).toHaveCount(5);

    // One more room, placed by naming its neighbour and side.
    await page.getByLabel("Choose a room scan (USDZ)").setInputFiles(fixture("l-room-usdc.usdz"));
    await expect(page.getByText("l-room-usdc.usdz: one room found.")).toBeVisible();
    await page.getByLabel("Name of the room").fill("Studio");
    await page.getByLabel("Next to which room?").selectOption({ label: "Kitchen" });
    await page.getByRole("radio", { name: "Below" }).check();
    await page.getByRole("button", { name: "Turn a quarter" }).click();
    await expect(page.getByText("Turned by 90°")).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Add the room" }).click();
    await expect(page.getByText("Added to the floor plan: Studio")).toBeVisible();
    await expect(list.getByRole("listitem")).toHaveCount(6);
    await expect(list.getByText(/^Studio: 19\.5 m², 1 door, \d windows?$/)).toBeVisible();

    // Rescan: the changes are a list to confirm.
    await page.getByRole("button", { name: "Scan Studio again" }).click();
    await page
      .getByLabel("Choose the new scan of Studio")
      .setInputFiles(fixture("l-room-usda.usdz"));
    await expect(page.getByText("What changes in Studio:")).toBeVisible();
    await expect(page.getByText("Floor area unchanged at 19.5 m²")).toBeVisible();
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText("Studio updated from the new scan.")).toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Undone.")).toBeVisible();
    await expectNoA11yViolations(page);

    // Kept in this browser, so the person can continue later.
    await page.reload();
    await expect(list.getByRole("listitem")).toHaveCount(6);
    expect(sent).toEqual([]);
  });

  test("says plainly when a file is not a room scan", async ({ page }) => {
    await page.addInitScript((state) => {
      localStorage.setItem("domusvox.setup", state);
    }, JSON.stringify(finished));
    await page.goto("./setup.html");
    await page.getByLabel("Choose a room scan (USDZ)").setInputFiles(fixture("not-a-room.usdz"));
    await expect(page.getByText(/contains no walls/)).toBeVisible();
  });
});
