import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// A made-up house in 3D Floorplan's format. Never use a real plan here.
const smallHouse = new URL(
  "../../domusvox-floorplan3d/src/fixtures/small-house.json",
  import.meta.url,
).pathname;

// Made-up homes in Sweet Home 3D's format (see their README).
const twoRooms = new URL("../../domusvox-sweethome3d/src/fixtures/two-rooms.sh3d", import.meta.url)
  .pathname;
const oldVersion = new URL(
  "../../domusvox-sweethome3d/src/fixtures/old-version.sh3d",
  import.meta.url,
).pathname;

// A made-up project in Floorplanner's FML format, as "Quick Export" sends it.
const fmlExport = new URL(
  "../../domusvox-floorplanner/src/fixtures/made-up-flat-export.zip",
  import.meta.url,
).pathname;

// A made-up building model in IFC4, with magicplan named as its maker.
const magicplanIfc = new URL(
  "../../domusvox-ifc/src/fixtures/made-up-magicplan.ifc",
  import.meta.url,
).pathname;

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

test.describe("Bring your plan (#742)", () => {
  test.use({ locale: "en-GB" });

  test("says how to get the file out of the program you started in", async ({ page }) => {
    await page.goto("./plan-import.html");
    await expect(page.getByRole("heading", { level: 1, name: "Bring your plan" })).toBeVisible();
    await page.getByRole("button", { name: "Floorplanner" }).click();
    await expect(page.getByRole("button", { name: "Floorplanner" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByText(/choose “Quick Export”/)).toBeVisible();
    await expect(page.getByText("This program charges for this export.")).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("recognises a 3D Floorplan file and reads it right here", async ({ page }) => {
    const uploads: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET") uploads.push(request.url());
    });
    await page.goto("./plan-import.html");
    await page.getByLabel("File or ZIP from your program").setInputFiles(smallHouse);
    const status = page.getByRole("status");
    await expect(status).toContainText("small-house.json: a 3D Floorplan file.");
    await expect(page.getByRole("button", { name: "Take over the plan" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "3D Floorplan for Home Assistant" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expectNoA11yViolations(page);
    expect(uploads).toEqual([]);
  });

  test("sends a picture of the plan to the floor plan to draw over", async ({ page }) => {
    await page.goto("./plan-import.html");
    await page.getByLabel("File or ZIP from your program").setInputFiles({
      name: "plan.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.7\n"),
    });
    await expect(page.getByRole("status")).toContainText("plan.pdf: a PDF.");
    await expect(page.getByRole("link", { name: "Open the floor plan" })).toHaveAttribute(
      "href",
      "./plan-editor.html",
    );
  });

  test("reads a Sweet Home 3D home, in German (#743)", async ({ page }) => {
    await page.goto("./plan-import.html");
    await page.locator("summary", { hasText: "Display" }).click();
    await page.getByRole("button", { name: "Deutsch" }).click();
    await page.keyboard.press("Escape");
    await page.getByLabel("Datei oder ZIP aus deinem Programm").setInputFiles(twoRooms);
    const status = page.getByRole("status");
    await expect(status).toContainText("two-rooms.sh3d: ein Zuhause aus Sweet Home 3D.");
    await expect(status).toContainText("Geschosse 2, Räume 3");
    await expect(page.getByText(/^Ground floor: Räume 2 · Türen 2 · Fenster 1/)).toBeVisible();
    await expect(page.getByText(/^Eine gebogene Wand/)).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Plan übernehmen" }).click();
    await expect(status).toContainText("Der Plan ist übernommen.");
    // The home is kept in this browser, under the key of the open home.
    const saved = await page.evaluate(() =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith("domusvox.setup"))
        .map((key) => localStorage.getItem(key) ?? "")
        .join("\n"),
    );
    expect(saved).toContain("Bedroom & study");
    expect(saved).toContain('"category":"bed"');
  });

  test("reads a Floorplanner export (#744)", async ({ page }) => {
    await page.goto("./plan-import.html");
    await page.getByLabel("File or ZIP from your program").setInputFiles(fmlExport);
    const status = page.getByRole("status");
    await expect(status).toContainText("made-up-flat-export.zip: a Floorplanner project (FML).");
    await expect(page.getByText(/^Ground floor: rooms 2 · doors 2 · windows 1/)).toBeVisible();
    await expect(page.getByText(/^One more design of a floor \(Empty\)/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Floorplanner" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expectNoA11yViolations(page);
  });

  test("explains a Sweet Home 3D file that is too old", async ({ page }) => {
    await page.goto("./plan-import.html");
    await page.getByLabel("File or ZIP from your program").setInputFiles(oldVersion);
    await expect(page.getByRole("status")).toContainText("older than version 5.3");
  });

  test("reads an IFC model from magicplan (#41, #745)", async ({ page }) => {
    await page.goto("./plan-import.html");
    await page.getByLabel("File or ZIP from your program").setInputFiles(magicplanIfc);
    const status = page.getByRole("status");
    await expect(status).toContainText("made-up-magicplan.ifc: a building model (IFC)");
    await expect(page.getByText(/^Ground floor: rooms 2 · doors 1 · windows 1/)).toBeVisible();
    await expect(page.getByRole("button", { name: "magicplan" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Take over the plan" }).click();
    await expect(status).toContainText("The plan is taken over.");
  });

  test("knows a DXF drawing it cannot read yet", async ({ page }) => {
    await page.goto("./plan-import.html");
    await page.getByLabel("File or ZIP from your program").setInputFiles({
      name: "plan.dxf",
      mimeType: "application/octet-stream",
      buffer: Buffer.from("0\nSECTION\n2\nHEADER\n"),
    });
    await expect(page.getByText(/cannot read it yet/)).toBeVisible();
  });

  test("says so when it does not know a file", async ({ page }) => {
    await page.goto("./plan-import.html");
    await page.getByLabel("File or ZIP from your program").setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("just some words"),
    });
    await expect(page.getByRole("status")).toContainText("DomusVox does not know this file.");
  });
});
