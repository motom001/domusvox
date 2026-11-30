# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: scan-check.spec.ts >> Scan check >> explains when a file is not a room scan, in German
- Location: e2e/scan-check.spec.ts:52:3

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: getByRole('status')
Expected substring: "Die Datei enthält keine Wände."
Received string:    "not-a-room.usdz: 0 Wände, 0 Türen, 0 Fenster, 0 Durchgänge und 0 Möbelstücke.In der Datei findet DomusVox keine Wände. Wände müssen wie „Wall_1“ oder „Wand_1“ heißen (wie in einem Raumscan aus RoomPlan oder Polycam); ein Objektscan hat keine."
Timeout: 5000ms

Call log:
  - Expect "toContainText" getByRole('status') with timeout 5000ms
  - waiting for getByRole('status')
    - locator resolved to <div role="status" class="scan__status">…</div>
    - unexpected value "Scan wird gelesen …"
    13 × locator resolved to <div role="status" class="scan__status">…</div>
       - unexpected value "not-a-room.usdz: 0 Wände, 0 Türen, 0 Fenster, 0 Durchgänge und 0 Möbelstücke.In der Datei findet DomusVox keine Wände. Wände müssen wie „Wall_1“ oder „Wand_1“ heißen (wie in einem Raumscan aus RoomPlan oder Polycam); ein Objektscan hat keine."

```

```yaml
- status:
  - paragraph: "not-a-room.usdz: 0 Wände, 0 Türen, 0 Fenster, 0 Durchgänge und 0 Möbelstücke."
  - paragraph: In der Datei findet DomusVox keine Wände. Wände müssen wie „Wall_1“ oder „Wand_1“ heißen (wie in einem Raumscan aus RoomPlan oder Polycam); ein Objektscan hat keine.
```

# Test source

```ts
  1  | import AxeBuilder from "@axe-core/playwright";
  2  | import { expect, test, type Page } from "@playwright/test";
  3  | 
  4  | // Fictional scans from packages/domusvox-roomplan/fixtures. Never use a real scan here.
  5  | const fixture = (name: string) =>
  6  |   new URL(`../../domusvox-roomplan/fixtures/${name}`, import.meta.url).pathname;
  7  | 
  8  | async function expectNoA11yViolations(page: Page) {
  9  |   const results = await new AxeBuilder({ page })
  10 |     .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
  11 |     .analyze();
  12 |   expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
  13 | }
  14 | 
  15 | test.describe("Scan check", () => {
  16 |   test.use({ locale: "en-GB" });
  17 | 
  18 |   test("reads a RoomPlan scan in the browser and shows what it found (B7)", async ({ page }) => {
  19 |     const uploads: string[] = [];
  20 |     page.on("request", (request) => {
  21 |       if (request.method() !== "GET") uploads.push(request.url());
  22 |     });
  23 |     await page.goto("./scan-check.html");
  24 |     await expect(page.getByRole("heading", { level: 1, name: "Check a room scan" })).toBeVisible();
  25 |     await page
  26 |       .getByLabel("Room scan (USDZ or glTF file)")
  27 |       .setInputFiles(fixture("l-room-usdc.usdz"));
  28 |     const status = page.getByRole("status");
  29 |     await expect(status).toContainText(
  30 |       "6 walls, 1 door, 2 windows, 1 opening, and 2 pieces of furniture",
  31 |     );
  32 |     await expect(
  33 |       page.getByText("Room with 6 corners, 19.5 m² floor area, 2.5 m high."),
  34 |     ).toBeVisible();
  35 |     await page.getByText("Show structure").click();
  36 |     await expect(page.locator("pre")).toContainText("Wall_0_grp");
  37 |     await expectNoA11yViolations(page);
  38 |     expect(uploads).toEqual([]);
  39 |   });
  40 | 
  41 |   test("reads a Polycam glTF scan of an open-plan flat (B7)", async ({ page }) => {
  42 |     await page.goto("./scan-check.html");
  43 |     await page.getByLabel("Room scan (USDZ or glTF file)").setInputFiles(fixture("open-plan.glb"));
  44 |     await expect(page.getByRole("status")).toContainText("4 walls, 1 door, 2 windows");
  45 |     await expect(page.getByText(/^Kitchen: Room with 4 corners, 1[12](\.\d)? m²/)).toBeVisible();
  46 |     await expect(page.getByText(/^Living room: Room with 4 corners, 20 m²/)).toBeVisible();
  47 |     await page.getByText("Show structure").click();
  48 |     await expect(page.locator("pre")).toContainText("Floor_Kitchen");
  49 |     await expectNoA11yViolations(page);
  50 |   });
  51 | 
  52 |   test("explains when a file is not a room scan, in German", async ({ page }) => {
  53 |     await page.goto("./scan-check.html");
  54 |     await page.getByRole("button", { name: "Deutsch" }).click();
  55 |     await page
  56 |       .getByLabel("Raumscan (USDZ- oder glTF-Datei)")
  57 |       .setInputFiles(fixture("not-a-room.usdz"));
> 58 |     await expect(page.getByRole("status")).toContainText("Die Datei enthält keine Wände.");
     |                                            ^ Error: expect(locator).toContainText(expected) failed
  59 |     await expectNoA11yViolations(page);
  60 |   });
  61 | });
  62 | 
```