import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// Synthetic answers around a fictional town hall (packages/domusvox-osm/src/fixtures).
// Never use a real home address here.
const fixture = (name: string) =>
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed fixture paths in the repo
  readFileSync(new URL(`../../domusvox-osm/src/fixtures/${name}`, import.meta.url), "utf8");

const fixtureBytes = (name: string) =>
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed fixture paths in the repo
  readFileSync(new URL(`../../domusvox-osm/src/fixtures/${name}`, import.meta.url));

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

/** The Saxony data package was said yes to before (#299). */
async function withSaxony(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("domusvox.sources", JSON.stringify({ off: [], accepted: ["sachsen"] }));
  });
}

test.describe("Setup assistant", () => {
  test.use({ locale: "en-GB" });

  test("connects a Home Assistant found in the home network right here and offers its address (#366)", async ({
    page,
  }) => {
    const homey = {
      id: "homey",
      name: "Homey",
      fields: ["address", "apiKey"],
      set: false,
      locked: false,
      values: {},
      kept: "disk",
    };
    const assistant = {
      id: "homeassistant",
      name: "Home Assistant",
      fields: ["address", "token"],
      set: false,
      locked: false,
      values: {},
      kept: "disk",
    };
    // After connecting: connected, with the location of its core config (a made-up spot).
    const connected = {
      ...assistant,
      set: true,
      values: { address: "192.168.1.30:8123" },
      status: { id: "homeassistant", name: "Home Assistant", connected: true },
      location: { lat: 51.0466, lon: 13.7424 },
    };
    let saved: unknown;
    await page.route("**/api/discover", (route) =>
      route.fulfill({
        json: {
          found: [
            { system: "homey", name: "Made-up Homey", host: "192.168.1.20", port: 4859 },
            {
              system: "home-assistant",
              name: "Somewhere",
              host: "192.168.1.30",
              port: 8123,
              url: "http://192.168.1.30:8123",
            },
          ],
        },
      }),
    );
    await page.route(/\/api\/sources(?:$|\?)/, (route) =>
      route.fulfill({ json: saved ? [homey, connected] : [homey, assistant] }),
    );
    await page.route(/\/api\/sources\/homeassistant/, (route) => {
      saved = route.request().postDataJSON();
      return route.fulfill({ json: connected });
    });
    const asked: string[] = [];
    await page.route("https://nominatim.openstreetmap.org/**", (route) => {
      asked.push(new URL(route.request().url()).pathname);
      const [place] = JSON.parse(fixture("nominatim-town-hall.json")) as unknown[];
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(place) });
    });

    await page.goto("./setup.html");
    const found = page.getByRole("region", { name: "Do you already have a smart home?" });
    await expect(found).toContainText(
      "I found a Homey called “Made-up Homey” (192.168.1.20:4859).",
    );
    await expect(found).toContainText(
      "I found a Home Assistant called “Somewhere” (http://192.168.1.30:8123).",
    );
    await expectNoA11yViolations(page);
    await found.getByRole("button", { name: "Connect Home Assistant" }).click();
    await expect(found).toContainText("DomusVox asks OpenStreetMap (Nominatim)");
    await expect(found.getByLabel("Address on the home network")).toHaveValue("192.168.1.30:8123");
    await expect(found.getByText("Found in your home network.")).toBeVisible();
    expect(asked).toEqual([]);
    await expectNoA11yViolations(page);
    await found.getByLabel("Access token").fill("made-up-token");
    await found.getByRole("button", { name: "Connect", exact: true }).click();

    expect(saved).toEqual({ values: { address: "192.168.1.30:8123", token: "made-up-token" } });
    const place = page.getByRole("region", { name: "Address from Home Assistant" });
    await expect(place).toContainText(
      "From the location in Home Assistant: Town hall, Example Square 1, 01000 Example Town",
    );
    expect(asked).toEqual(["/reverse"]);
    await place.getByRole("button", { name: "Yes, use this address" }).click();
    await expect(page.getByLabel("Street, house number and town")).toHaveValue(
      "Town hall, Example Square 1, 01000 Example Town, Saxony, Germany",
    );
  });

  test("asks about the smart home first, and the address can come first (#366)", async ({
    page,
  }) => {
    await page.route("**/api/discover", (route) =>
      route.fulfill({
        json: {
          // A made-up Homey and id, never a real one.
          found: [
            {
              system: "homey",
              name: "Made-up Homey",
              host: "192.168.1.20",
              port: 4859,
              id: "0123456789abcdef01234567",
            },
          ],
        },
      }),
    );
    await page.route(/\/api\/sources(?:$|\?)/, (route) =>
      route.fulfill({
        json: [
          {
            id: "homey",
            name: "Homey",
            fields: ["address", "apiKey"],
            set: false,
            locked: false,
            values: {},
            kept: "disk",
          },
        ],
      }),
    );
    await page.goto("./setup.html");
    const first = page.getByRole("region", { name: "Do you already have a smart home?" });
    await first.getByRole("button", { name: "Connect Homey" }).click();
    await expect(first.getByLabel("API key")).toBeVisible();
    await expect(
      first.getByRole("link", { name: "Make an API key in your Homey" }),
    ).toHaveAttribute(
      "href",
      "http://192.168.1.20:4859/web/homeys/0123456789abcdef01234567/settings/system/api-keys",
    );
    await expect(
      first.getByRole("link", { name: "the same page on my.homey.app" }),
    ).toHaveAttribute(
      "href",
      "https://my.homey.app/homeys/0123456789abcdef01234567/settings/system/api-keys",
    );
    await first.getByRole("button", { name: "No, start with the address" }).click();
    await expect(first).toHaveCount(0);
    await expect(page.getByLabel("Street, house number and town")).toBeVisible();
  });

  test("suggests the address from where the smart home is, only after asking (#366)", async ({
    page,
  }) => {
    const sent = external(page);
    await page.route("**/api/discover", (route) => route.fulfill({ json: { found: [] } }));
    await page.route(/\/api\/sources(?:$|\?)/, (route) =>
      route.fulfill({
        json: [
          {
            id: "homeassistant",
            name: "Home Assistant",
            fields: [],
            set: true,
            locked: false,
            values: {},
            kept: "disk",
            status: { id: "homeassistant", name: "Home Assistant", connected: true },
            // The fictional town hall of the OSM fixtures, never a real home.
            location: { lat: 51.0466, lon: 13.7424 },
          },
        ],
      }),
    );
    const asked: string[] = [];
    await page.route("https://nominatim.openstreetmap.org/**", (route) => {
      asked.push(new URL(route.request().url()).pathname);
      const [place] = JSON.parse(fixture("nominatim-town-hall.json")) as unknown[];
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(place) });
    });
    await page.route(/overpass/, (route) =>
      route.fulfill({ contentType: "application/json", body: fixture("overpass-town-hall.json") }),
    );

    await page.goto("./setup.html");
    const place = page.getByRole("region", { name: "Address from Home Assistant" });
    await expect(place).toContainText("only the position goes there");
    await expectNoA11yViolations(page);
    expect(sent).toEqual([]);

    await place.getByRole("button", { name: "Suggest the address" }).click();
    await expect(place).toContainText(
      "From the location in Home Assistant: Town hall, Example Square 1, 01000 Example Town",
    );
    expect(asked).toEqual(["/reverse"]);
    await place.getByRole("button", { name: "Yes, use this address" }).click();
    // The address goes on as if typed: into the field, and on to the data for its area.
    await expect(place).toHaveCount(0);
    await expect(page.getByLabel("Street, house number and town")).toHaveValue(
      "Town hall, Example Square 1, 01000 Example Town, Saxony, Germany",
    );
    await expect(
      page.getByRole("region", { name: "More data for this area: Saxony (GeoSN)" }),
    ).toBeVisible();
  });

  test("goes on with the address when there is no DomusVox server (#366)", async ({ page }) => {
    await page.route("**/api/discover", (route) => route.fulfill({ json: { found: [] } }));
    await page.goto("./setup.html");
    await expect(page.getByLabel("Street, house number and town")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Do you already have a smart home?" }),
    ).toHaveCount(0);
  });

  test("finds the example house and marks an apartment, without sending anything (R1, Z6)", async ({
    page,
  }) => {
    const sent = external(page);
    await page.goto("./setup.html");
    await expect(page.getByRole("heading", { level: 1, name: "Set up your home" })).toBeVisible();
    await expect(page.getByText("Step 1 of 4")).toBeVisible();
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
    // The side opposite the street is the back of the house.
    await expect(
      page.getByRole("listitem").filter({ hasText: /^Side facing south.* · back of the house$/ }),
    ).toHaveCount(1);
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
    // Each further building has its own floors (#77).
    await page.getByRole("spinbutton", { name: /^Floors of building \d above ground$/ }).fill("1");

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
    // Or one of the halves across the long side (#322), e.g. one wing of an L-shaped house.
    await page.getByRole("radio", { name: "The half towards the north" }).check();
    await expect(page.locator(".setup__extent-band")).toHaveCount(1);
    await page.getByRole("radio", { name: "The half towards the west" }).check();
    await page.getByRole("radio", { name: "A part that I set in metres" }).check();
    await page.getByLabel("From (metres from the west side)").fill("12");
    await page.getByLabel("To (metres)").fill("10");
    await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
    await page.getByLabel("To (metres)").fill("30");
    await expect(page.getByText(/That is about 1[23]\d\d m² per floor/)).toBeVisible();
    await page.getByRole("radio", { name: "Yes, we share it with others" }).check();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // The floor plan frame (#206): no windows, doors or rooms here; openPlan3D draws those (#207).
    await expect(
      page.getByRole("heading", { level: 2, name: "Your floor plan frame" }),
    ).toBeFocused();
    await expect(page.getByText("Your house is in DomusVox")).toBeVisible();
    await expect(page.getByText("An apartment: Attic.")).toBeVisible();
    await expect(page.getByRole("img", { name: /^Floor plan frame:/ })).toBeVisible();
    await expect(page.getByText("Outer walls on: Attic")).toBeVisible();
    await expect(page.getByText("Further buildings with their own walls: Garage")).toBeVisible();
    await expect(page.getByRole("link", { name: "Go on to the floor plan" })).toHaveAttribute(
      "href",
      "./plan-editor.html?openplan3d",
    );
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
    expect(stored).toMatch(
      /"plot":\[\{"id":"garage","name":"Garage","outline":[^\]]*\],"levels":1,/,
    );
    expect(stored).toContain('"roads":[]');
    const saved = JSON.parse(stored) as {
      house: {
        building: { site: { location: { lat: number } } };
        apartment: {
          floorIds: string[];
          extent: unknown;
          rooms: unknown[];
          walls: { floorId: string }[];
        };
      };
    };
    expect(saved.house.apartment.floorIds).toEqual(["floor-2"]);
    expect(saved.house.apartment.extent).toEqual({ start: "W", from: 12, to: 30 });
    expect(saved.house.apartment.rooms).toEqual([]);
    // The outer walls of the apartment's part on its floor; the other full floors
    // get the whole outline as a shell (#298).
    expect(
      saved.house.apartment.walls.filter((w) => w.floorId === "floor-2").length,
    ).toBeGreaterThanOrEqual(4);
    expect(new Set(saved.house.apartment.walls.map((w) => w.floorId)).size).toBeGreaterThan(1);
    expect(
      String(saved.house.building.site.location.lat).split(".")[1]?.length ?? 0,
    ).toBeLessThanOrEqual(3);

    // The 3D view shows the garage next to the house and names it in its text (#77).
    await page.goto("./house-3d.html");
    await page.locator("summary", { hasText: "Description as text" }).click();
    await expect(
      page.getByText("Also on the plot, as plain blocks: Garage (1 floor)."),
    ).toBeVisible();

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
    // The frame (#206): outer walls on all floors, the basement included.
    await expect(page.getByText("Outer walls on: Basement, Ground floor, and Attic")).toBeVisible();
    await expect(page.getByText("Your house is in DomusVox")).toBeVisible();

    // Afterwards the assistant is where the house is changed: every step opens again (#110).
    await expect(page.getByRole("heading", { level: 1, name: "Your home" })).toBeVisible();
    await expect(page.getByText("All steps done.", { exact: false })).toBeVisible();
    // The steps stand in the page on every screen; the views keep only the Workbench steps (#356).
    const steps = page.getByRole("navigation", { name: "Steps" });
    await steps.getByRole("button", { name: "Your own area" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Your own area" })).toBeFocused();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    // Continuing from there leads straight back to the frame.
    await expect(
      page.getByRole("heading", { level: 2, name: "Your floor plan frame" }),
    ).toBeFocused();
    await expect(steps.getByText("please check")).toHaveCount(0);
    await expectNoA11yViolations(page);

    // The address can be looked up later and compared with the answers (#78).
    await steps.getByRole("button", { name: "Your address" }).click();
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
    await steps.getByRole("button", { name: /^Your floor plan frame/ }).click();
    await expect(page.getByText("Your house is in DomusVox")).toBeVisible();

    // Start over really starts over, and can be undone instead of asking first.
    await page.getByRole("button", { name: "Start over" }).click();
    await expect(page.getByText("Step 1 of 4")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Started over" })).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Your house is in DomusVox")).toBeVisible();
    await page.getByRole("button", { name: "Start over" }).click();
    await page.reload();
    await expect(page.getByText("Step 1 of 4")).toBeVisible();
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
    await withSaxony(page);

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
    await expect(page.getByText("Schritt 2 von 4")).toBeVisible();

    await page.getByRole("button", { name: "Zurück" }).click();
    await expect(page.getByText("Schritt 1 von 4")).toBeVisible();
  });

  test("uses my position, shows the state's buildings first and OpenStreetMap later", async ({
    page,
    context,
  }) => {
    await withSaxony(page);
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
    // The state's answer waits until the found address has been seen in the field.
    let answerState: () => void = () => undefined;
    const stateAnswered = new Promise<void>((resolve) => {
      answerState = resolve;
    });
    await page.route("https://geodienste.sachsen.de/**", async (route) => {
      await stateAnswered;
      return route.fulfill({
        contentType: "application/xml",
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed fixture path in the repo
        body: readFileSync(
          new URL("../../domusvox-sachsen/src/fixtures/alkis-town-hall.xml", import.meta.url),
          "utf8",
        ),
      });
    });
    // The aerial photo (#265): a small green picture instead of the real one.
    const photos: string[] = [];
    await page.route("https://geodienste.sachsen.de/wms_geosn_dop-rgb/**", (route) => {
      photos.push(route.request().url());
      return route.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
          "base64",
        ),
      });
    });
    await page.route(/overpass/, async (route) => {
      await overpassAnswered;
      return route.fulfill({
        contentType: "application/json",
        body: fixture("overpass-town-hall.json"),
      });
    });

    await page.goto("./setup.html");
    await page.getByRole("button", { name: "Use my current position" }).click();
    // The address found for the position stands in the field.
    await expect(
      page.getByRole("textbox", { name: "Street, house number and town" }),
    ).not.toHaveValue("");
    answerState();
    // The state's data comes first; OpenStreetMap is still on its way.
    await expect(page.getByRole("heading", { level: 2, name: "Find your house" })).toBeVisible();
    await expect(page.getByText(/further map data is still on its way/)).toBeVisible();
    await expect(page.locator("summary", { hasText: "Is this your house?" })).toBeVisible();
    // The parcels do not wait for the slower map service.
    await expect(page.locator(".setup__parcel.is-chosen")).toHaveCount(1);
    // An aerial photo of the area lies behind the drawing, named and switchable (#265).
    await expect(page.locator("image.setup__aerial")).toHaveCount(1);
    expect(photos[0]).toContain("LAYERS=sn_dop_020");
    await expect(page.getByText(/Geodaten Sachsen/)).toBeVisible();
    const aerialButton = page.getByRole("button", { name: "Aerial photo" });
    await expect(aerialButton).toHaveAttribute("aria-pressed", "true");
    await aerialButton.click();
    await expect(page.locator("image.setup__aerial")).toHaveCount(0);
    await aerialButton.click();
    await expect(page.locator("image.setup__aerial")).toHaveCount(1);
    answerOverpass();
    await expect(page.getByText(/further map data is still on its way/)).toHaveCount(0);
    await expect(page.getByRole("listitem").filter({ hasText: /· street side$/ })).toHaveCount(1);
    // Both sources know the house: they are compared side by side, and either outline can be used (#59).
    const sourcesTable = page
      .getByRole("region", { name: "The house in each data source" })
      .getByRole("table");
    await expect(sourcesTable.getByRole("columnheader")).toHaveText(["GeoSN", "OpenStreetMap"]);
    await expect(sourcesTable.getByRole("rowheader")).toContainText([
      "Size",
      "Floors above ground",
    ]);
    const outlineFrom = page.getByRole("group", { name: "Take the outline from" });
    await expect(outlineFrom.getByRole("radio", { name: "GeoSN" })).toBeChecked();
    await outlineFrom.getByRole("radio", { name: "OpenStreetMap" }).check();
    await expect(page.getByText(/^Data: © OpenStreetMap contributors/)).toBeVisible();
    await outlineFrom.getByRole("radio", { name: "GeoSN" }).check();
    // The parcel from the land register is drawn dashed around the house (#77).
    await expect(page.locator(".setup__parcel.is-chosen")).toHaveCount(1);
    await expect(page.getByText(/The dashed line is your plot/)).toBeVisible();
    // A second parcel next door can be added, in the list or on the map.
    await expect(page.locator(".setup__parcel")).toHaveCount(2);
    await page.locator("summary", { hasText: "Which parcels belong to your plot?" }).click();
    // Parcels go by their number in the land register (123/4 has the house, 125 is next door).
    await page.getByRole("checkbox", { name: /^Parcel 125 · next door to the east/ }).check();
    await expect(page.locator(".setup__parcel.is-chosen")).toHaveCount(2);
    await expectNoA11yViolations(page);
    // Each parcel carries its number on a label of its own, apart from the building numbers (#550).
    await expect(page.locator(".setup__parcel-label")).toHaveText(["123/4", "125"]);
    await page.locator(".setup__parcel-label", { hasText: "125" }).click();
    await expect(page.locator(".setup__parcel.is-chosen")).toHaveCount(1);
    // The small map zooms and moves, so close neighbours can be told apart.
    const map = page.locator("svg.setup__map");
    const whole = await map.getAttribute("viewBox");
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect(map).not.toHaveAttribute("viewBox", whole ?? "");
    const box = await map.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 20, { steps: 4 });
      await page.mouse.up();
    }
    // Dragging the map is no tap: the parcels stay as they were.
    await expect(page.locator(".setup__parcel.is-chosen")).toHaveCount(1);
    await page.getByRole("button", { name: "Whole map" }).click();
    await expect(map).toHaveAttribute("viewBox", whole ?? "");
    expect(asked).toEqual(["/reverse"]);
    await expectNoA11yViolations(page);
  });

  test("explains why no question came and how to allow the position (#399)", async ({ page }) => {
    // Like an iPhone with Chrome where location is off for the app: refused at once.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "userAgent", {
        get: () =>
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0 Mobile/15E148 Safari/604.1",
      });
      Object.defineProperty(navigator, "geolocation", {
        value: {
          getCurrentPosition: (_ok: unknown, fail: (error: { code: number }) => void) => {
            fail({ code: 1 });
          },
        },
      });
    });
    await page.goto("./setup.html");
    await page.getByRole("button", { name: "Use my current position" }).click();
    await expect(page.getByText(/so it did not ask/)).toBeVisible();
    const help = page.getByRole("region", { name: "How to allow your position" });
    await expect(help).toContainText("For your iPhone or iPad with Chrome:");
    await expect(help.getByRole("listitem").nth(1)).toContainText("tap “Chrome”");
    await help.getByText("Another device or browser").click();
    await expect(help.getByRole("heading", { level: 4 })).toHaveCount(3);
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
    await page.getByRole("checkbox", { name: /^Saxony \(GeoSN\)/ }).check();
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

  test("offers the regional data package for the place and loads it after a yes (#299)", async ({
    page,
  }) => {
    const asked: string[] = [];
    await page.route("https://nominatim.openstreetmap.org/**", (route) =>
      route.fulfill({ contentType: "application/json", body: fixture("nominatim-town-hall.json") }),
    );
    await page.route("https://overpass-api.de/**", (route) =>
      route.fulfill({ contentType: "application/json", body: fixture("overpass-town-hall.json") }),
    );
    await page.route("https://geodienste.sachsen.de/**", (route) => {
      asked.push(new URL(route.request().url()).pathname);
      return route.fulfill({
        contentType: "application/xml",
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed fixture path in the repo
        body: readFileSync(
          new URL("../../domusvox-sachsen/src/fixtures/alkis-town-hall.xml", import.meta.url),
          "utf8",
        ),
      });
    });

    await page.goto("./setup.html");
    await page.getByLabel("Street, house number and town").fill("Example Square 1");
    await page.getByRole("button", { name: "Find my house" }).click();
    // The address is in Saxony: its package is offered before any map is asked (#317).
    const offer = page.getByRole("region", { name: "More data for this area: Saxony (GeoSN)" });
    await expect(offer).toContainText("Before the maps are asked");
    await expect(offer).toContainText("parcels with their numbers");
    await expect(offer).toContainText("dl-de/by-2.0");
    expect(asked).toEqual([]);
    await expectNoA11yViolations(page);

    await expect(page.locator("summary", { hasText: "Is this your house?" })).toHaveCount(0);
    await offer.getByRole("button", { name: "Yes, load it" }).click();
    await expect(offer).toHaveCount(0);
    // The house is looked up with the state's data: parcels from the land register.
    await expect(page.locator(".setup__parcel.is-chosen")).toHaveCount(1);
    expect(asked.length).toBeGreaterThan(0);
    const stored = await page.evaluate(() => localStorage.getItem("domusvox.sources") ?? "");
    expect(JSON.parse(stored)).toMatchObject({ accepted: ["sachsen"] });

    // A no is remembered: switched off under "Advanced", it is not offered again.
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByText("Advanced: data sources").click();
    await page.getByRole("checkbox", { name: /^Saxony \(GeoSN\)/ }).uncheck();
    const before = asked.length;
    await page.getByRole("button", { name: "Find my house" }).click();
    await expect(page.locator("summary", { hasText: "Is this your house?" })).toBeVisible();
    await expect(offer).toHaveCount(0);
    expect(asked.length).toBe(before);
  });

  test("lets me say no to the regional data package (#299)", async ({ page }) => {
    await page.route("https://nominatim.openstreetmap.org/**", (route) =>
      route.fulfill({ contentType: "application/json", body: fixture("nominatim-town-hall.json") }),
    );
    await page.route("https://overpass-api.de/**", (route) =>
      route.fulfill({ contentType: "application/json", body: fixture("overpass-town-hall.json") }),
    );
    const geosn: string[] = [];
    await page.route("https://geodienste.sachsen.de/**", (route) => {
      geosn.push(route.request().url());
      return route.abort();
    });
    await page.goto("./setup.html");
    await page.getByLabel("Street, house number and town").fill("Example Square 1");
    await page.getByRole("button", { name: "Find my house" }).click();
    const offer = page.getByRole("region", { name: /^More data for this area/ });
    await offer.getByRole("button", { name: "No, only OpenStreetMap" }).click();
    await expect(offer).toHaveCount(0);
    // The search goes on by itself, with OpenStreetMap only.
    await expect(page.locator("summary", { hasText: "Is this your house?" })).toBeVisible();
    await page.reload();
    await expect(page.locator("summary", { hasText: "Is this your house?" })).toBeVisible();
    await expect(offer).toHaveCount(0);
    expect(geosn).toEqual([]);
  });

  test("offers the New York City package and the ground heights in the US (#300, #302)", async ({
    page,
  }) => {
    // The fictional town hall, moved to a fictional block in New York City.
    const [townHall] = JSON.parse(fixture("nominatim-town-hall.json")) as {
      address: Record<string, string>;
    }[];
    const inCity = {
      ...townHall,
      lat: "40.70000", // pii-check: ignore (synthetic)
      lon: "-73.95000", // pii-check: ignore (synthetic)
      address: { ...townHall?.address, "ISO3166-2-lvl4": "US-NY", country_code: "us" },
    };
    await page.route("https://nominatim.openstreetmap.org/**", (route) =>
      route.fulfill({ contentType: "application/json", body: JSON.stringify([inCity]) }),
    );
    await page.route("https://overpass-api.de/**", (route) =>
      route.fulfill({ contentType: "application/json", body: fixture("overpass-town-hall.json") }),
    );
    const city: string[] = [];
    await page.route("https://services6.arcgis.com/**", (route) => {
      city.push(route.request().url());
      return route.fulfill({
        contentType: "application/geo+json",
        body: JSON.stringify({ type: "FeatureCollection", features: [] }),
      });
    });
    await page.route("https://orthos.its.ny.gov/**", (route) => route.abort());

    await page.goto("./setup.html");
    await page.getByLabel("Street, house number and town").fill("Example Square 1");
    await page.getByRole("button", { name: "Find my house" }).click();
    const offer = page.getByRole("region", {
      name: "More data for this area: New York City (NYC Open Data)",
    });
    await expect(offer).toContainText("roof height");
    await expect(offer).toContainText("NYS ITS Geospatial Services");
    expect(city).toEqual([]);
    await offer.getByRole("button", { name: "Yes, load it" }).click();
    await expect(offer).toHaveCount(0);

    // Then the ground heights for the whole country (#302): five points, then a sentence.
    const heights: string[] = [];
    await page.route("https://epqs.nationalmap.gov/**", (route) => {
      heights.push(route.request().url());
      const y = Number(new URL(route.request().url()).searchParams.get("y"));
      return route.fulfill({
        contentType: "application/json",
        // A synthetic slope, lower towards the south.
        body: JSON.stringify({ value: String(10 + (y - 51.0466) * 11_132) }), // pii-check: ignore (synthetic)
      });
    });
    const ground = page.getByRole("region", {
      name: "More data for this area: Ground heights USA (USGS)",
    });
    await ground.getByRole("button", { name: "Yes, load it" }).click();
    await expect.poll(() => city.length).toBeGreaterThan(0);
    expect(new URL(city[0] ?? "").searchParams.get("f")).toBe("geojson");
    await expect(page.getByText(/falls about 3 m over 30 m towards the south/)).toBeVisible();
    expect(heights).toHaveLength(5);
    await expectNoA11yViolations(page);
  });

  test("shows what the house search waits for, and lets me stop it (#312)", async ({ page }) => {
    await page.clock.install();
    // The Saxony package was said no to, so only OpenStreetMap is asked.
    await page.addInitScript(() => {
      localStorage.setItem("domusvox.sources", JSON.stringify({ off: [], declined: ["sachsen"] }));
    });
    await page.route("https://nominatim.openstreetmap.org/**", (route) =>
      route.fulfill({ contentType: "application/json", body: fixture("nominatim-town-hall.json") }),
    );
    // Every Overpass server is at capacity.
    let overpass = 0;
    let silent = false;
    await page.route(/overpass/, (route) => {
      overpass += 1;
      // Later the servers do not answer at all.
      if (silent) return new Promise<void>(() => undefined);
      return route.fulfill({ status: 502, body: "server at capacity" });
    });
    // The map tiles are not reachable either (#324).
    await page.route(/openfreemap/, (route) => route.fulfill({ status: 503, body: "" }));

    await page.goto("./setup.html");
    await page.getByLabel("Street, house number and town").fill("Example Square 1");
    await page.getByRole("button", { name: "Find my house" }).click();
    const progress = page.getByRole("region", { name: "Looking for your house" });
    await expect(progress).toContainText("Address found");
    // The busy service is named, with the seconds until it is asked again.
    await expect(progress).toContainText("OpenStreetMap: busy, asking again shortly");
    await expect(progress).toContainText(/next try in \d+ s/);
    // The map tiles failed as well (#324), so no note says the buildings come from them.
    await expect(progress).not.toContainText("map tiles");
    expect(overpass).toBeGreaterThan(0);
    await page.clock.runFor(16_000);
    await expect(progress).toContainText("The public map servers are often busy");
    await expectNoA11yViolations(page);

    await progress.getByRole("button", { name: "Stop" }).click();
    await expect(progress).toHaveCount(0);
    await expect(page.getByText(/^Stopped\./)).toBeVisible();
    await expect(page.getByRole("button", { name: "Find my house" })).toBeEnabled();

    // Searched again and no answer at all: after 45 seconds it stops and says why.
    silent = true;
    await page.getByRole("button", { name: "Find my house" }).click();
    await expect(progress).toBeVisible();
    await page.clock.runFor(46_000);
    await expect(progress).toHaveCount(0);
    await expect(page.getByText(/did not answer within 45 seconds/)).toBeVisible();
  });

  test("takes the buildings from map tiles when Overpass is busy (#324)", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("domusvox.sources", JSON.stringify({ off: [], declined: ["sachsen"] }));
    });
    await page.route("https://nominatim.openstreetmap.org/**", (route) =>
      route.fulfill({ contentType: "application/json", body: fixture("nominatim-town-hall.json") }),
    );
    await page.route(/overpass/, (route) =>
      route.fulfill({ status: 502, body: "server at capacity" }),
    );
    await page.route("https://tiles.openfreemap.org/styles/**", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          sources: {
            openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
          },
        }),
      }),
    );
    await page.route("https://tiles.openfreemap.org/planet", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          tiles: ["https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf"],
        }),
      }),
    );
    // The tile waits until the status has been read.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    const tiles: string[] = [];
    await page.route("https://tiles.openfreemap.org/planet/test/**", async (route) => {
      tiles.push(route.request().url());
      await held;
      return route.fulfill({
        contentType: "application/x-protobuf",
        body: fixtureBytes("tile-town-hall.pbf"),
      });
    });

    await page.goto("./setup.html");
    await page.getByLabel("Street, house number and town").fill("Example Square 1");
    await page.getByRole("button", { name: "Find my house" }).click();
    const progress = page.getByRole("region", { name: "Looking for your house" });
    await expect(progress).toContainText(
      "All Overpass servers are busy, so the buildings now come from the map tiles of tiles.openfreemap.org",
    );
    release();
    await expect(page.locator("summary", { hasText: "Is this your house?" })).toBeVisible();
    // Only the one tile around the address was fetched.
    expect(tiles).toEqual(["https://tiles.openfreemap.org/planet/test/14/8817/5481.pbf"]);
  });

  test("lets the house map grow on a large screen (#321)", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("./setup.html");
    await page.getByRole("button", { name: "Try with an example address" }).click();
    const map = page.locator("svg.setup__map");
    await expect(map).toBeVisible();
    const box = await map.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(700);
    // Never taller than the window, so the choices stay reachable.
    expect(box?.height ?? 0).toBeLessThan(1080);
    // The choices stay beside the map.
    const choices = await page.locator("summary", { hasText: "Is this your house?" }).boundingBox();
    expect(choices?.x ?? 0).toBeGreaterThan((box?.x ?? 0) + (box?.width ?? 0) - 1);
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
