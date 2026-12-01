import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// Synthetic answers around a fictional town hall (packages/domusvox-osm/src/fixtures).
// Never use a real home address here.
const fixture = (name: string) =>
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed fixture paths in the repo
  readFileSync(new URL(`../../domusvox-osm/src/fixtures/${name}`, import.meta.url), "utf8");

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

/** Records every request that leaves the local preview server (blob: URLs stay in the page). */
function external(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith("http://localhost") && !url.startsWith("blob:")) urls.push(url);
  });
  return urls;
}

test.describe("Setup assistant", () => {
  test.use({ locale: "en-GB" });

  test("finds the example house and marks an apartment, without sending anything (R1, Z6)", async ({
    page,
  }) => {
    const sent = external(page);
    await page.goto("./setup.html");
    await expect(page.getByRole("heading", { level: 1, name: "Set up your home" })).toBeVisible();
    await expect(page.getByText("Step 1 of 5")).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByRole("button", { name: "Try with an example address" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Find your house" })).toBeFocused();
    // The choice is a list that folds away and shows what is chosen.
    const houseList = page.locator("summary", { hasText: "Is this your house?" });
    const houseRadios = page.locator("details", { has: houseList }).getByRole("radio");
    await expect(houseList).toContainText("1. House number 1 · at the address");
    await expect(houseRadios).toHaveCount(0);
    await houseList.click();
    const mine = page.getByRole("radio", { name: /House number 1 · at the address/ });
    await expect(mine).toBeChecked();
    await expect(houseRadios).toHaveCount(3);
    // Choosing folds the list away again, like a drop-down list.
    await houseRadios.nth(1).check();
    await expect(houseRadios).toHaveCount(0);
    await expect(houseList).toContainText(/^.*2\. /);
    await houseList.click();
    await mine.check();
    await expect(houseRadios).toHaveCount(0);
    await expect(houseList).toContainText("1. House number 1 · at the address");
    await expect(page.getByRole("img", { name: /Map of the buildings/ })).toBeVisible();
    await expect(page.getByLabel("Floors above ground")).toHaveValue("4");
    await expect(
      page.getByText(/The long sides face (north|south) and (north|south)\./),
    ).toBeVisible();
    await expect(page.getByText("Data: © OpenStreetMap contributors")).toBeVisible();
    // The sides of the house (#61): the road in the example runs north of the town hall.
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: /^Side facing north, 8\d(\.\d)? m · street side$/ }),
    ).toHaveCount(1);
    await expect(page.getByRole("listitem").filter({ hasText: /^Side facing south/ })).toHaveCount(
      1,
    );
    await expectNoA11yViolations(page);

    // Roof and floors (#101): a suggestion to confirm or correct.
    const roofList = page.locator("summary", { hasText: "What shape is the roof?" });
    // The example's map data say "hipped"; a hipped roof has no gables to ask about.
    await expect(roofList).toContainText("Hipped roof");
    const gables = page.getByRole("group", { name: "Which way do the gables face?" });
    await expect(gables).toHaveCount(0);
    await expect(page.locator("summary", { hasText: "Level 4 (3rd floor)" })).toContainText(
      "Attic, lived in",
    );
    await page.locator("summary", { hasText: "Level 4 (3rd floor)" }).click();
    await page.getByRole("radio", { name: "Top loft (low, not for living)" }).check();
    await expect(page.locator("summary", { hasText: "Level 4 (3rd floor)" })).toContainText(
      "Top loft",
    );
    await roofList.click();
    await page.getByRole("radio", { name: "Gabled roof", exact: true }).check();
    await expect(gables.getByRole("radio")).toHaveCount(2);
    await expect(gables.getByRole("radio").first()).toBeChecked();
    await gables.getByRole("radio").nth(1).check();
    await roofList.click();
    await page.getByRole("radio", { name: "Flat roof", exact: true }).check();
    await expect(gables).toHaveCount(0);
    await roofList.click();
    await page.getByRole("radio", { name: "Hipped roof", exact: true }).check();
    await expectNoA11yViolations(page);

    // A second building on the same plot (#77), named by the person.
    const plotList = page.locator("summary", {
      hasText: "Do other buildings belong to your plot?",
    });
    await expect(plotList).toContainText("No other buildings");
    await plotList.click();
    await page
      .getByRole("group", { name: "Do other buildings belong to your plot?" })
      .getByRole("checkbox")
      .first()
      .check();
    await expect(plotList).toContainText(/Building \d/);
    const plotName = page.getByRole("textbox", { name: /^Name of building \d$/ });
    await plotName.fill(" ");
    await expect(page.getByText("Please give every ticked building a name.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Yes, this is my house" })).toBeDisabled();
    await plotName.fill("Garage");

    // Every assumption can be corrected.
    await page.getByLabel("Floors above ground").fill("3");
    await page.getByRole("button", { name: "Yes, this is my house" }).click();

    await expect(page.getByRole("heading", { level: 2, name: "Your own area" })).toBeFocused();
    await page.getByRole("radio", { name: "An apartment in the house" }).check();
    await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
    // The top floor under the hipped roof is suggested as the attic.
    await expect(page.getByRole("checkbox")).toHaveCount(3);
    await page.getByRole("checkbox", { name: "Attic" }).check();

    // Roughly where on the floor (#54): the house runs west to east.
    await expect(
      page.getByText(/The house is about 8\d(\.\d)? m long from west to east\./),
    ).toBeVisible();
    await page.getByRole("radio", { name: "The half towards the west" }).check();
    await expect(page.getByText(/That is about 2[78]\d\d m² per floor/)).toBeVisible();
    await page.getByRole("radio", { name: "A part that I set in metres" }).check();
    await page.getByLabel("From (metres from the west side)").fill("12");
    await page.getByLabel("To (metres)").fill("10");
    await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
    await page.getByLabel("To (metres)").fill("30");
    await expect(page.getByText(/That is about 1[23]\d\d m² per floor/)).toBeVisible();
    await page.getByRole("radio", { name: "Yes, we share it with others" }).check();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // Windows and doors per side (#67): counted, drawn, removed.
    await expect(page.getByRole("heading", { level: 2, name: "Windows and doors" })).toBeFocused();
    await expect(page.getByRole("heading", { level: 3, name: /^Side 1 of 4:/ })).toBeVisible();
    await page.getByRole("spinbutton", { name: "Windows, Ground floor" }).fill("4");
    await expect(page.getByText("On this side: windows 4, doors 0, balconies 0.")).toBeVisible();
    await page.getByRole("button", { name: "Door", exact: true }).click();
    const front = page.getByRole("img", { name: /Front view of the side/ });
    const frame = await front.boundingBox();
    if (!frame) throw new Error("no front view");
    // Bottom middle of the drawing: the ground floor.
    await page.mouse.click(frame.x + frame.width * 0.53, frame.y + frame.height * 0.9);
    await expect(
      page.getByText(/On this side: windows 4, doors 1, balconies 0\. Chosen: Door/),
    ).toBeVisible();
    // A mis-tap is fixed in place: move, resize, undo, delete, by button as well as by finger.
    const chosen = page.getByText(/Chosen: Door/);
    const before = await chosen.textContent();
    await page.getByRole("button", { name: "Move right" }).click();
    await page.getByRole("button", { name: "Wider" }).click();
    await expect(chosen).not.toHaveText(before ?? "");
    await page.getByRole("button", { name: "Undo" }).click();
    await page.getByRole("button", { name: "Undo" }).click();
    await page.mouse.click(frame.x + frame.width * 0.53, frame.y + frame.height * 0.9);
    await expect(chosen).toHaveText(before ?? "");
    await page.mouse.move(frame.x + frame.width * 0.53, frame.y + frame.height * 0.9);
    await page.mouse.down();
    await page.mouse.move(frame.x + frame.width * 0.3, frame.y + frame.height * 0.9, { steps: 5 });
    await page.mouse.up();
    await expect(chosen).not.toHaveText(before ?? "");
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText("On this side: windows 4, doors 0, balconies 0.")).toBeVisible();
    await page.getByRole("button", { name: "1st floor: same as below" }).click();
    await expect(page.getByRole("spinbutton", { name: "Windows, 1st floor" })).toHaveValue("4");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Next side" }).click();
    await expect(page.getByRole("heading", { level: 3, name: /^Side 2 of 4:/ })).toBeVisible();

    // Suggestions from an own photo (#66): a drawn photo with three narrow dark openings
    // (about 1.7 m on this long side).
    await page.getByText("Suggest from a photo").click();
    const photo = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 400;
      const context = canvas.getContext("2d");
      if (!context) return "";
      context.fillStyle = "#c8c8c8";
      context.fillRect(0, 0, 800, 400);
      context.fillStyle = "#303030";
      for (const x of [120, 370, 620]) context.fillRect(x, 0, 20, 400);
      return canvas.toDataURL("image/png").split(",")[1] ?? "";
    });
    await page.getByLabel("Photo of this side").setInputFiles({
      name: "side.png",
      mimeType: "image/png",
      buffer: Buffer.from(photo, "base64"),
    });
    const view = page.locator(".setup__photo-view image");
    await view.scrollIntoViewIfNeeded();
    const picture = await view.boundingBox();
    if (!picture) throw new Error("no photo");
    for (const [fx, fy] of [
      [0.01, 0.01],
      [0.99, 0.01],
      [0.99, 0.99],
      [0.01, 0.99],
    ] as const) {
      await page.mouse.click(picture.x + picture.width * fx, picture.y + picture.height * fy);
    }
    await expect(page.getByText("All four corners are set.")).toBeVisible();
    await page.getByRole("button", { name: "Find windows and doors" }).click();
    await expect(page.getByText(/^Suggested: windows [1-9]\d*, doors 3\./)).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByText("On this side: windows 0, doors 0, balconies 0.")).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(page.getByText("Your house is in DomusVox")).toBeVisible();
    await expect(page.getByText("An apartment: Attic.")).toBeVisible();
    // The sides in words, for screen readers (#61).
    const sides = page
      .getByRole("region", { name: "The sides of your house" })
      .getByRole("listitem");
    await expect(sides).toHaveCount(4);
    await expect(
      sides.filter({ hasText: /^Street side, facing north, [\d.]+ m: 8 windows$/ }),
    ).toHaveCount(1);
    await expect(sides.filter({ hasText: /no windows or doors entered yet$/ })).toHaveCount(3);
    await expect(page.getByRole("heading", { level: 3, name: "Rooms" })).toBeVisible();
    await expectNoA11yViolations(page);

    // The house is kept in this browser, with a rounded position and no address.
    // Kept for the open home (#214), under its own key.
    const stored = await page.evaluate(() => {
      const index = JSON.parse(localStorage.getItem("domusvox.homes") ?? "{}") as {
        active?: string;
      };
      return localStorage.getItem(`domusvox.setup.${index.active ?? ""}`) ?? "";
    });
    expect(stored).not.toContain("Example Square");
    expect(stored).toContain('"kind":"street"');
    expect(stored).toMatch(/"plot":\[\{"id":"garage","name":"Garage","outline":/);
    expect(stored).toContain('"roads":[]');
    const facades = (
      JSON.parse(stored) as {
        house: { building: { site: { facades: { openings?: unknown[] }[] } } };
      }
    ).house.building.site.facades;
    expect(facades.flatMap((f) => f.openings ?? [])).toHaveLength(8);
    const saved = JSON.parse(stored) as {
      house: { building: { site: { location: { lat: number } } }; apartment: unknown };
    };
    expect(saved.house.apartment).toEqual({
      floorIds: ["floor-2"],
      extent: { start: "W", from: 12, to: 30 },
      rooms: [],
    });
    expect(
      String(saved.house.building.site.location.lat).split(".")[1]?.length ?? 0,
    ).toBeLessThanOrEqual(3);

    expect(sent).toEqual([]);
  });

  test("starts from scratch without an address and sends nothing (#78)", async ({ page }) => {
    const sent = external(page);
    await page.goto("./setup.html");
    await page.getByRole("button", { name: "Start from scratch" }).click();
    await expect(
      page.getByRole("heading", { level: 2, name: "Describe your house" }),
    ).toBeFocused();
    await page.getByLabel("Length of the street side in metres").fill("9");
    await page.getByLabel("Depth from the street side to the back in metres").fill("12");
    await expect(page.getByText(/That is about 108 m² of ground\./)).toBeVisible();
    await page.getByRole("radio", { name: "Facing east", exact: true }).check();
    await page.getByLabel("Floors above ground").fill("2");
    // A basement under part of the house (#107).
    await page.getByRole("checkbox", { name: "The house has a basement" }).check();
    const share = page.locator("summary", { hasText: "How much of the house has a basement?" });
    await expect(share).toContainText("I don't know");
    await share.click();
    await page.getByRole("radio", { name: "About half" }).check();
    await expect(share).toContainText("About half");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Continue with this house" }).click();

    await expect(page.getByRole("heading", { level: 2, name: "Your own area" })).toBeFocused();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Windows and doors" })).toBeFocused();
    // The east side is 9 m long and is the street side.
    for (let i = 0; i < 4; i++) {
      const heading = page.getByRole("heading", { level: 3 });
      if (((await heading.textContent()) ?? "").includes("facing east")) break;
      await page.getByRole("button", { name: "Next side" }).click();
    }
    await expect(page.getByRole("heading", { level: 3 })).toHaveText(
      /Side facing east, 9 m · street side$/,
    );
    // A small map shows which side is meant and where to stand.
    await expect(
      page.getByRole("img", { name: /The side facing east is drawn thick/ }),
    ).toBeVisible();
    await expect(
      page.getByText("Stand in front of the side facing east and look at the house.", {
        exact: false,
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText("Your house is in DomusVox")).toBeVisible();

    // Afterwards the assistant is where the house is changed: every step opens again (#110).
    await expect(page.getByRole("heading", { level: 1, name: "Your home" })).toBeVisible();
    await expect(page.getByText("All steps done.", { exact: false })).toBeVisible();
    // On a wide screen the steps stand in the views tree, under "Set up the home".
    const steps = page.getByRole("navigation", { name: "Views" });
    await steps.getByRole("link", { name: "Your own area" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Your own area" })).toBeFocused();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    // A change further up asks to look at the later steps again.
    await steps.getByRole("link", { name: "Your rooms · please check" }).click();
    await expect(page.getByText("Your house is in DomusVox")).toBeVisible();
    await expect(steps.getByText("please check")).toHaveCount(0);
    await expectNoA11yViolations(page);

    // The address can be looked up later and compared with the answers (#78).
    await steps.getByRole("link", { name: "Your address" }).click();
    await expect(page.getByText(/You described your house yourself\./)).toBeVisible();
    await page.getByRole("button", { name: "Try with an example address" }).click();
    const compare = page.getByRole("region", { name: "Your answers and the map" });
    await expect(compare.getByRole("row", { name: /^Size 9 × 12 m, about 108 m²/ })).toBeVisible();
    await expect(compare.getByRole("row", { name: /^Floors above ground 2 / })).toBeVisible();
    await expectNoA11yViolations(page);
    await compare.getByRole("button", { name: "Keep my answers" }).click();
    await expect(
      page.getByRole("heading", { level: 2, name: "Describe your house" }),
    ).toBeVisible();
    await expect(page.getByLabel("Length of the street side in metres")).toHaveValue("9");
    await expect(page.getByLabel("Floors above ground")).toHaveValue("2");
    await steps.getByRole("link", { name: /^Your rooms/ }).click();
    await expect(page.getByText("Your house is in DomusVox")).toBeVisible();

    // Start over really starts over, and can be undone instead of asking first.
    await page.getByRole("button", { name: "Start over" }).click();
    await expect(page.getByText("Step 1 of 5")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Started over" })).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Your house is in DomusVox")).toBeVisible();
    await page.getByRole("button", { name: "Start over" }).click();
    await page.reload();
    await expect(page.getByText("Step 1 of 5")).toBeVisible();
    await page.getByRole("button", { name: "Start from scratch" }).click();
    await expect(page.getByLabel("Length of the street side in metres")).toHaveValue("10");
    await expect(page.getByLabel("Floors above ground")).toHaveValue("2");
    await expect(page.getByRole("radio", { name: "Facing east", exact: true })).not.toBeChecked();
    expect(sent).toEqual([]);
  });

  test("asks the map services, works when the state service is down, and continues later", async ({
    page,
  }) => {
    const asked: string[] = [];
    await page.route("https://nominatim.openstreetmap.org/**", (route) => {
      asked.push("nominatim");
      return route.fulfill({
        contentType: "application/json",
        body: fixture("nominatim-town-hall.json"),
      });
    });
    await page.route("https://overpass-api.de/**", (route) => {
      asked.push("overpass");
      return route.fulfill({
        contentType: "application/json",
        body: fixture("overpass-town-hall.json"),
      });
    });
    await page.route("https://geodienste.sachsen.de/**", (route) => {
      asked.push("geosn");
      return route.fulfill({ status: 503, body: "" });
    });

    await page.goto("./setup.html");
    await page.locator("summary", { hasText: "Display" }).click();
    await page.getByRole("button", { name: "Deutsch" }).click();
    // Close the Display menu, as a person would, so it covers nothing below.
    await page.keyboard.press("Escape");
    await page.getByLabel("Straße, Hausnummer und Ort").fill("Example Square 1, Example Town");
    await page.getByRole("button", { name: "Mein Haus finden" }).click();
    await expect(
      page.getByText("GeoSN war nicht erreichbar; die übrigen Daten werden verwendet."),
    ).toBeVisible();
    await expect(page.getByText("(Details: unavailable, sachsen: HTTP 503)")).toBeVisible();
    await expect(page.locator("summary", { hasText: "Ist das dein Haus?" })).toContainText(
      "1. Hausnummer 1 · an der Adresse",
    );
    expect([...new Set(asked)].sort()).toEqual(["geosn", "nominatim", "overpass"]);
    // The parcel could not be had either: said plainly, with a way to ask again.
    await expect(
      page.getByText(
        "Dein Flurstück konnte gerade nicht aus dem Liegenschaftskataster geladen werden.",
      ),
    ).toBeVisible();
    const before = asked.length;
    await page.getByRole("button", { name: "Nochmal versuchen" }).click();
    await expect.poll(() => asked.length).toBeGreaterThan(before);
    await expect(page.getByRole("button", { name: "Nochmal versuchen" })).toBeVisible();

    // Continue later: the step survives a reload.
    await page.getByRole("button", { name: "Später weitermachen" }).click();
    await expect(page.getByText(/In diesem Browser gespeichert/)).toBeVisible();
    // The step and the language picked by hand both survive a reload.
    await page.reload();
    await expect(page.getByText("Schritt 2 von 5")).toBeVisible();

    await page.getByRole("button", { name: "Zurück" }).click();
    await expect(page.getByText("Schritt 1 von 5")).toBeVisible();
  });

  test("uses my position, shows the state's buildings first and OpenStreetMap later", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 51.0466, longitude: 13.7424 }); // pii-check: ignore (synthetic)
    const asked: string[] = [];
    let answerOverpass: () => void = () => undefined;
    const overpassAnswered = new Promise<void>((resolve) => {
      answerOverpass = resolve;
    });
    await page.route("https://nominatim.openstreetmap.org/**", (route) => {
      asked.push(new URL(route.request().url()).pathname);
      const [place] = JSON.parse(fixture("nominatim-town-hall.json")) as unknown[];
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(place) });
    });
    await page.route("https://geodienste.sachsen.de/**", (route) =>
      route.fulfill({
        contentType: "application/xml",
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed fixture path in the repo
        body: readFileSync(
          new URL("../../domusvox-sachsen/src/fixtures/alkis-town-hall.xml", import.meta.url),
          "utf8",
        ),
      }),
    );
    await page.route(/overpass/, async (route) => {
      await overpassAnswered;
      return route.fulfill({
        contentType: "application/json",
        body: fixture("overpass-town-hall.json"),
      });
    });

    await page.goto("./setup.html");
    await page.getByRole("button", { name: "Use my current position" }).click();
    // The state's data comes first; OpenStreetMap is still on its way.
    await expect(page.getByRole("heading", { level: 2, name: "Find your house" })).toBeVisible();
    await expect(page.getByText(/further map data is still on its way/)).toBeVisible();
    await expect(page.locator("summary", { hasText: "Is this your house?" })).toBeVisible();
    // The parcels do not wait for the slower map service.
    await expect(page.locator(".setup__parcel.is-chosen")).toHaveCount(1);
    answerOverpass();
    await expect(page.getByText(/further map data is still on its way/)).toHaveCount(0);
    await expect(page.getByRole("listitem").filter({ hasText: /· street side$/ })).toHaveCount(1);
    // The parcel from the land register is drawn dashed around the house (#77).
    await expect(page.locator(".setup__parcel.is-chosen")).toHaveCount(1);
    await expect(page.getByText(/The dashed line is your plot/)).toBeVisible();
    // A second parcel next door can be added, in the list or on the map.
    await expect(page.locator(".setup__parcel")).toHaveCount(2);
    await page.locator("summary", { hasText: "Which parcels belong to your plot?" }).click();
    await page.getByRole("checkbox", { name: /^Parcel B · next door to the east/ }).check();
    await expect(page.locator(".setup__parcel.is-chosen")).toHaveCount(2);
    await expectNoA11yViolations(page);
    await page.locator(".setup__parcel", { hasText: "B" }).click();
    await expect(page.locator(".setup__parcel.is-chosen")).toHaveCount(1);
    expect(asked).toEqual(["/reverse"]);
    await expectNoA11yViolations(page);
  });

  test("shows what it is doing right at the button", async ({ page }) => {
    await page.route("https://nominatim.openstreetmap.org/**", () => new Promise(() => undefined));
    await page.goto("./setup.html");
    await page.getByLabel("Street, house number and town").fill("Example Square 1");
    await page.getByRole("button", { name: "Find my house" }).click();
    const form = page.locator("form.setup__form");
    await expect(form.getByRole("status")).toHaveText("Looking for the address …");
    await expect(form.getByRole("button", { name: "Working …" })).toBeDisabled();
  });

  test("lets tinkerers switch sources off and use their own Overpass server (#91)", async ({
    page,
  }) => {
    const asked: string[] = [];
    await page.route("https://overpass.example/**", (route) => {
      asked.push("own");
      return route.fulfill({
        contentType: "application/json",
        body: route.request().postData()?.includes("out%20count")
          ? JSON.stringify({ elements: [] })
          : fixture("overpass-town-hall.json"),
      });
    });
    await page.route("https://overpass-api.de/**", (route) => {
      asked.push("public");
      return route.abort();
    });
    await page.route("https://nominatim.openstreetmap.org/**", (route) =>
      route.fulfill({ contentType: "application/json", body: fixture("nominatim-town-hall.json") }),
    );
    await page.route("https://geodienste.sachsen.de/**", (route) => {
      asked.push("geosn");
      return route.abort();
    });

    await page.goto("./setup.html");
    await page.getByText("Advanced: data sources").click();
    await page.getByRole("checkbox", { name: /^Saxony \(GeoSN\)/ }).uncheck();
    await page.getByLabel("Own Overpass server (optional)").fill("not a server");
    await page.getByRole("button", { name: "Check and use" }).click();
    await expect(page.getByText(/starting with https:\/\/ or http:\/\//)).toBeVisible();
    await page
      .getByLabel("Own Overpass server (optional)")
      .fill("https://overpass.example/api/interpreter");
    await page.getByRole("button", { name: "Check and use" }).click();
    await expect(page.getByText("The server answers and is used from now on.")).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByLabel("Street, house number and town").fill("Example Square 1");
    await page.getByRole("button", { name: "Find my house" }).click();
    await expect(page.locator("summary", { hasText: "Is this your house?" })).toBeVisible();
    expect(asked).toEqual(["own", "own"]);

    // The choice stays in this browser and can be reset.
    const stored = await page.evaluate(() => localStorage.getItem("domusvox.sources") ?? "");
    expect(stored).toContain("overpass.example");
    expect(stored).toContain("sachsen");
  });

  test("says plainly when the map service is busy", async ({ page }) => {
    await page.route("https://nominatim.openstreetmap.org/**", (route) =>
      route.fulfill({ status: 429, body: "" }),
    );
    await page.goto("./setup.html");
    await page.getByLabel("Street, house number and town").fill("Example Square 1");
    await page.getByRole("button", { name: "Find my house" }).click();
    await expect(page.getByRole("status")).toContainText("The map service is busy right now.");
  });
});
