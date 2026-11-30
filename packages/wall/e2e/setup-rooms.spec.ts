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

// The room table and one room's row in it.
const roomTable = (page: Page) => page.getByRole("table", { name: "Rooms on this floor" });
const roomRow = (page: Page, name: string) =>
  roomTable(page)
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader").filter({ hasText: name }) });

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
      .getByLabel("Choose a room scan (USDZ or glTF)")
      .setInputFiles(fixture("flat-multi-room.usdz"));
    await expect(page.getByText("flat-multi-room.usdz: 5 rooms found.")).toBeVisible();
    await page.getByRole("button", { name: "Add to the floor plan" }).click();
    await expect(page.getByText(/^Added to the floor plan: .*Kitchen/)).toBeVisible();
    const rows = roomTable(page).getByRole("rowheader");
    await expect(rows).toHaveCount(5);
    await expect(page.getByRole("link", { name: "Check a scan first" })).toHaveCount(0);

    // One more room, placed by naming its neighbour and side.
    await page
      .getByLabel("Choose a room scan (USDZ or glTF)")
      .setInputFiles(fixture("l-room-usdc.usdz"));
    await expect(page.getByText("l-room-usdc.usdz: one room found.")).toBeVisible();
    await page.getByLabel("Name of the room").fill("Studio");
    await page.getByLabel("Next to which room?").selectOption({ label: "Kitchen" });
    await page.getByRole("radio", { name: "Below" }).check();
    await page.getByRole("button", { name: "Turn a quarter" }).click();
    await expect(page.getByText("Turned by 90°")).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Add the room", exact: true }).click();
    await expect(page.getByText("Added to the floor plan: Studio")).toBeVisible();
    await expect(rows).toHaveCount(6);
    await expect(roomRow(page, "Studio").getByRole("cell")).toHaveText([
      "19.5 m²",
      "1",
      /^\d$/,
      /Change/,
    ]);

    // Rescan, below the room: the changes are a list to confirm.
    await page.getByRole("button", { name: "Change Studio" }).click();
    await page
      .getByLabel("Choose the new scan of Studio")
      .setInputFiles(fixture("l-room-usda.usdz"));
    await expect(page.getByText("What changes in Studio:")).toBeVisible();
    await expect(page.getByText("Floor area unchanged at 19.5 m²")).toBeVisible();
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(roomRow(page, "Studio")).toContainText("Studio updated from the new scan.");

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Undone.")).toBeVisible();
    await expectNoA11yViolations(page);

    // Kept in this browser, so the person can continue later.
    await page.reload();
    await expect(rows).toHaveCount(6);
    expect(sent).toEqual([]);
  });

  test("fits a flat into the house outline and lets the person correct it", async ({ page }) => {
    // A fictional building, 11 m x 8.5 m, turned by 30 degrees.
    const turn = ([x, y]: [number, number]) => ({
      x: Math.round((x * Math.cos(Math.PI / 6) - y * Math.sin(Math.PI / 6) + 20) * 100) / 100,
      y: Math.round((x * Math.sin(Math.PI / 6) + y * Math.cos(Math.PI / 6) + 10) * 100) / 100,
    });
    const outline = (
      [
        [0, 0],
        [11, 0],
        [11, 8.5],
        [0, 8.5],
      ] as [number, number][]
    ).map(turn);
    const withSite = {
      ...finished,
      house: {
        ...finished.house,
        building: { ...finished.house.building, site: { outline, sources: [] } },
      },
    };
    await page.addInitScript((state) => {
      if (!sessionStorage.getItem("seeded")) {
        localStorage.setItem("domusvox.setup", state);
        sessionStorage.setItem("seeded", "1");
      }
    }, JSON.stringify(withSite));
    await page.goto("./setup.html");
    await page
      .getByLabel("Choose a room scan (USDZ or glTF)")
      .setInputFiles(fixture("flat-multi-room.usdz"));
    await page.getByRole("button", { name: "Add to the floor plan" }).click();
    await expect(page.getByText(/Fitted into the house outline\.$/)).toBeVisible();

    const position = page.getByRole("group", { name: "Position in the house" });
    await position.getByRole("button", { name: "Try another direction" }).click();
    await expect(position.getByRole("status")).toHaveText("Fitted into the house outline.");
    await position.getByRole("button", { name: "25 cm north" }).click();
    await expect(position.getByRole("status")).toHaveText("Moved.");

    // The outline counts for the outside: a proposal first, applied on yes.
    await position.getByRole("button", { name: "Align outside walls with the outline" }).click();
    await expect(position.getByRole("listitem").first()).toContainText("onto the house outline");
    await expectNoA11yViolations(page);
    await position.getByRole("button", { name: "Apply" }).click();
    await expect(position.getByRole("status")).toHaveText(
      "Outside walls aligned with the house outline.",
    );

    // The scan app's report (fictional) is compared with the plan, on the device.
    const report = page.getByRole("group", { name: "Compare with the scan app" });
    await report.getByLabel("Report of the scan app").setInputFiles({
      name: "report.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        [
          "Room,Key,Value",
          'Entire Roomplan,Address,"1 Example Road"',
          "Entire Roomplan,Compass direction [deg],10",
          "Entire Roomplan,Compass direction uncertainty (1-sigma) [deg],45",
          "Entire Roomplan,Total livable floor area [m^2],40",
          "Storage Room,Floor area [m^2],99",
        ].join("\n"),
      ),
    });
    await expect(report.getByRole("listitem").first()).toHaveText(
      "The scan app's compass was unsure (±45°), so DomusVox does not use it.",
    );
    await expect(report.getByRole("listitem").nth(1)).toContainText("Storage Room (99 m²)");
    await expectNoA11yViolations(page);
    await report.getByLabel("Report of the scan app").setInputFiles({
      name: "notes.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("just,some,text"),
    });
    await expect(report.getByRole("status")).toContainText("found no room areas");

    // Undo goes back step by step.
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Undone.")).toBeVisible();
  });

  test("says plainly when a file is not a room scan", async ({ page }) => {
    await page.addInitScript((state) => {
      localStorage.setItem("domusvox.setup", state);
    }, JSON.stringify(finished));
    await page.goto("./setup.html");
    await page
      .getByLabel("Choose a room scan (USDZ or glTF)")
      .setInputFiles(fixture("not-a-room.usdz"));
    await expect(page.getByText(/contains no walls/)).toBeVisible();
  });

  test("draws rooms on a floor plan image or adds them by size, without the image leaving the device (#11)", async ({
    page,
  }) => {
    const sent: string[] = [];
    page.on("request", (request) => {
      if (!request.url().startsWith("http://localhost") && !request.url().startsWith("blob:")) {
        sent.push(request.url());
      }
    });
    await page.addInitScript((state) => {
      if (!sessionStorage.getItem("seeded")) {
        localStorage.setItem("domusvox.setup", state);
        sessionStorage.setItem("seeded", "1");
      }
    }, JSON.stringify(finished));
    await page.goto("./setup.html");
    const rows = roomTable(page).getByRole("rowheader");

    // By name and size, without drawing.
    await page.getByLabel("Name of the new room").fill("Hall");
    await page.getByLabel("Width in metres").fill("4");
    await page.getByLabel("Depth in metres").fill("2,5");
    await page.getByRole("button", { name: "Add the room by size" }).click();
    await expect(page.getByText("Added to the floor plan: Hall")).toBeVisible();
    await expect(roomRow(page, "Hall").getByRole("cell")).toHaveText(["10 m²", "0", "0", /Change/]);

    // The note appears in the room's row, where the person acted.
    await page.getByRole("button", { name: "Change Hall" }).click();
    await page.getByLabel("New name for Hall").fill("Entrance");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(roomRow(page, "Entrance")).toContainText("Renamed to Entrance.");

    // A window by side and width, without drawing; too wide a door is refused in words.
    if (
      !(await page.getByRole("group", { name: "Add a window or door to Entrance" }).isVisible())
    ) {
      await page.getByRole("button", { name: "Change Entrance" }).click();
    }
    const openings = page.getByRole("group", { name: "Add a window or door to Entrance" });
    await openings.getByLabel("Side of the room").selectOption("south");
    await openings.getByRole("button", { name: "Add" }).click();
    await expect(page.getByText("Window added to Entrance.")).toBeVisible();
    await expect(roomRow(page, "Entrance").getByRole("cell")).toHaveText([
      "10 m²",
      "0",
      "1",
      /Change/,
    ]);
    await openings.getByLabel("What").selectOption("door");
    await openings.getByLabel("Side of the room").selectOption("east");
    await openings.getByLabel("Width of the window or door in metres").fill("3");
    await openings.getByRole("button", { name: "Add" }).click();
    await expect(page.getByText("That is wider than this side of the room.")).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Close" }).click();

    // A fictional floor plan image, 800 x 400 pixels, made in the page.
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 400;
      const context = canvas.getContext("2d");
      if (context) {
        context.fillStyle = "#fff";
        context.fillRect(0, 0, 800, 400);
        context.strokeRect(50, 50, 700, 300);
      }
      return canvas.toDataURL("image/png").split(",")[1] ?? "";
    });
    await page.getByLabel("Choose a floor plan image (PNG, JPG or PDF)").setInputFiles({
      name: "plan.png",
      mimeType: "image/png",
      buffer: Buffer.from(png, "base64"),
    });
    await expect(page.getByRole("img", { name: "Your floor plan image" })).toBeVisible();

    // Scale from a known length: 400 pixels are 5 metres, so the image is 10 m wide.
    await page.getByRole("button", { name: "Mark a known length on the image" }).click();
    const drawing = page.locator(".setup__image svg");
    await drawing.scrollIntoViewIfNeeded();
    const box = (await drawing.boundingBox())!;
    const at = (fx: number, fy: number) =>
      [box.x + box.width * fx, box.y + box.height * fy] as const;
    await page.mouse.click(...at(0.25, 0.5));
    await page.mouse.click(...at(0.75, 0.5));
    await page.getByLabel("Length of the marked line in metres").fill("5");
    await expect(page.getByText("Scale set: the image is 10 m wide.")).toBeVisible();

    // Draw a room 4 m x 2.5 m (40 % of the width, half the height).
    await page.mouse.move(...at(0.1, 0.25));
    await page.mouse.down();
    await page.mouse.move(...at(0.3, 0.5), { steps: 4 });
    await page.mouse.move(...at(0.5, 0.75), { steps: 4 });
    await page.mouse.up();
    await expect(page.getByText(/^Drawn: 4(\.0\d)? m × 2\.5\d? m$/)).toBeVisible();
    await page.getByLabel("Name of the drawn room").fill("Study");
    await page.getByRole("button", { name: "Add the room", exact: true }).click();
    await expect(page.getByText("Added to the floor plan: Study")).toBeVisible();
    await expect(rows).toHaveCount(2);
    await expectNoA11yViolations(page);

    await page.getByRole("button", { name: "Change Study" }).click();
    await page.getByRole("button", { name: "Remove Study" }).click();
    await expect(page.getByText("Study removed.")).toBeVisible();
    await expect(rows).toHaveCount(1);
    expect(sent).toEqual([]);
  });

  test("shows the first page of a PDF floor plan to draw on (#11)", async ({ page }) => {
    await page.addInitScript((state) => {
      if (!sessionStorage.getItem("seeded")) {
        localStorage.setItem("domusvox.setup", state);
        sessionStorage.setItem("seeded", "1");
      }
    }, JSON.stringify(finished));
    await page.goto("./setup.html");
    await page.getByLabel("Choose a floor plan image (PNG, JPG or PDF)").setInputFiles({
      name: "plan.pdf",
      mimeType: "application/pdf",
      buffer: fictionalPdf(),
    });
    const image = page.getByRole("img", { name: "Your floor plan image" });
    await expect(image).toBeVisible();
    // A4 landscape at the image size: wider than high.
    const size = await image.evaluate((img: HTMLImageElement) => [
      img.naturalWidth,
      img.naturalHeight,
    ]);
    expect(size[0]).toBeGreaterThan(size[1] ?? 0);

    await page.getByLabel("Choose a floor plan image (PNG, JPG or PDF)").setInputFiles({
      name: "broken.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 nothing here"),
    });
    await expect(page.getByText("This file cannot be shown as a floor plan.")).toBeVisible();
  });
});

/** A one-page PDF (A4 landscape) with a fictional floor plan: two rectangles. */
function fictionalPdf(): Buffer {
  const content = "2 w 60 60 500 300 re S 60 60 300 300 re S";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents 4 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}
