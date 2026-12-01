import AxeBuilder from "@axe-core/playwright";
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

test.describe("Scan check", () => {
  test.use({ locale: "en-GB" });

  test("reads a RoomPlan scan in the browser and shows what it found (B7)", async ({ page }) => {
    const uploads: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET") uploads.push(request.url());
    });
    await page.goto("./scan-check.html");
    await expect(page.getByRole("heading", { level: 1, name: "Check a room scan" })).toBeVisible();
    await page
      .getByLabel("Room scan (USDZ or glTF file)")
      .setInputFiles(fixture("l-room-usdc.usdz"));
    const status = page.getByRole("status");
    await expect(status).toContainText(
      "6 walls, 1 door, 2 windows, 1 opening, and 2 pieces of furniture",
    );
    await expect(
      page.getByText("Room with 6 corners, 19.5 m² floor area, 2.5 m high."),
    ).toBeVisible();
    await page.getByText("Show structure").click();
    await expect(page.locator("pre")).toContainText("Wall_0_grp");
    await expectNoA11yViolations(page);
    expect(uploads).toEqual([]);
  });

  test("reads a Polycam glTF scan of an open-plan flat (B7)", async ({ page }) => {
    await page.goto("./scan-check.html");
    await page.getByLabel("Room scan (USDZ or glTF file)").setInputFiles(fixture("open-plan.glb"));
    await expect(page.getByRole("status")).toContainText("4 walls, 1 door, 2 windows");
    await expect(page.getByText(/^Kitchen: Room with 4 corners, 1[12](\.\d)? m²/)).toBeVisible();
    await expect(page.getByText(/^Living room: Room with 4 corners, 20 m²/)).toBeVisible();
    await page.getByText("Show structure").click();
    await expect(page.locator("pre")).toContainText("Floor_Kitchen");
    await expectNoA11yViolations(page);
  });

  test("explains when a file is not a room scan, in German", async ({ page }) => {
    await page.goto("./scan-check.html");
    await page.locator("summary", { hasText: "Display" }).click();
    await page.getByRole("button", { name: "Deutsch" }).click();
    // Close the Display menu, as a person would, so it covers nothing below.
    await page.keyboard.press("Escape");
    await page
      .getByLabel("Raumscan (USDZ- oder glTF-Datei)")
      .setInputFiles(fixture("not-a-room.usdz"));
    await expect(page.getByRole("status")).toContainText(
      "In der Datei findet DomusVox keine Wände.",
    );
    await expectNoA11yViolations(page);
  });
});
