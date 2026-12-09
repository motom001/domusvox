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
    if (location.search.includes("drawn")) {
      Object.assign(house.apartment, {
        furniture: [
          ["socket-1", "electrical:socket"],
          ["switch-1", "electrical:light_switch"],
          ["lamp-1", "electrical:pendant_light"],
        ].map(([id, element]) => ({
          id,
          roomId: "kitchen",
          category: "other",
          element,
          footprint: [
            { x: 3, y: 1 },
            { x: 3.1, y: 1 },
            { x: 3.1, y: 1.1 },
            { x: 3, y: 1.1 },
          ],
          height: 0.1,
        })),
      });
      // The fuse box drawn and named in the floor plan (#456).
      (house.apartment as unknown as { furniture: unknown[] }).furniture.push({
        id: "op-box",
        roomId: "hallway",
        category: "fuseBox",
        element: "building_services:fuse_box",
        name: "Verteiler Flur",
        footprint: [
          { x: 0, y: 1 },
          { x: 0.4, y: 1 },
          { x: 0.4, y: 1.15 },
          { x: 0, y: 1.15 },
        ],
        height: 0.6,
      });
    }
    localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
  });
});

/** The middle of a free place on a rail, to drop onto. */
async function freePlace(page: Page, row: number, slot: number) {
  const place = page.getByRole("button", { name: `Row ${row}, place ${slot}, free` });
  await place.scrollIntoViewIfNeeded();
  const box = await place.boundingBox();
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
    // How the parts are labelled is one list, not a group of dots.
    await expect(page.getByRole("combobox", { name: "How are the parts labelled?" })).toHaveValue(
      "continuous",
    );
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Create fuse box" }).click();
    await expect(page.getByRole("group", { name: "Row 2, 12 places" })).toBeVisible();

    // Drag a residual current device from the parts to the start of row 1.
    const pick = page.getByRole("button", { name: "Residual current device" });
    const to = await freePlace(page, 1, 1);
    const from = await pick.boundingBox();
    if (!from) throw new Error("no part");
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
    await page
      .getByRole("combobox", { name: /^Hangs on/ })
      .selectOption({ label: "F1, Residual current device" });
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

  test("gives a breaker its circuit, cable and sockets, and a switch its light", async ({
    page,
  }) => {
    await page.goto("./fuse-box.html?drawn");
    await page.getByRole("button", { name: "Create fuse box" }).click();
    await page.getByRole("button", { name: "Circuit breaker", exact: true }).click();
    await page.getByRole("button", { name: "Row 1, place 1, free" }).click();

    await page.getByRole("button", { name: "Add a circuit" }).click();
    await page.getByLabel("Circuit", { exact: true }).fill("Kitchen sockets");
    await page.getByLabel("Circuit", { exact: true }).press("Tab");
    // As in Ablago: type to search, Enter takes the first match; or tap a suggestion.
    const feeds = page.getByRole("combobox", { name: "Feeds" });
    await feeds.fill("socket");
    await expect(page.getByRole("group", { name: "Kitchen" })).toBeVisible();
    await feeds.press("Enter");
    await feeds.click();
    await page.getByRole("option", { name: "Hallway (whole room)" }).click();
    await expect(page.getByRole("button", { name: "Remove Socket 1 · Kitchen" })).toBeVisible();
    await expect(page.getByRole("option", { name: "Socket 1 · Kitchen" })).toHaveCount(0);
    await feeds.press("Escape");
    await expect(page.getByRole("listbox", { name: "Feeds" })).toHaveCount(0);
    await page.getByLabel("Cores").selectOption("3");
    await page.getByLabel("Cross-section").selectOption("2.5");
    await page.getByLabel("Type").fill("NYM-J");
    await page.getByLabel("Type").press("Tab");
    const legend = page.getByRole("region", { name: "Labels" });
    await expect(legend.getByRole("cell", { name: "NYM-J 3 × 2.5 mm²" })).toBeVisible();

    const switches = page.getByRole("region", { name: "Switches and lights" });
    await switches.getByRole("combobox", { name: "Switches" }).click();
    await switches.getByRole("option", { name: "Light 1 · Kitchen (pendant light)" }).click();
    await expect(
      switches.getByRole("button", { name: "Remove Light 1 · Kitchen (pendant light)" }),
    ).toBeVisible();
    await page.reload();
    await expect(legend.getByRole("cell", { name: "NYM-J 3 × 2.5 mm²" })).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("shows the box at Home: tap a part to see what it switches off", async ({ page }) => {
    await page.goto("./fuse-box.html?drawn");
    await page.getByRole("button", { name: "Create fuse box" }).click();
    await page.getByRole("button", { name: "Circuit breaker", exact: true }).click();
    await page.getByRole("button", { name: "Row 1, place 1, free" }).click();
    await page.getByRole("button", { name: "Add a circuit" }).click();
    await page.getByRole("combobox", { name: "Feeds" }).click();
    await page.getByRole("option", { name: "Socket 1 · Kitchen" }).click();

    await page.goto("./fuse-box.html?home");
    await expect(page.getByRole("link", { name: "Fuse box", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("group", { name: "Parts to drag in" })).toHaveCount(0);
    await page.getByRole("button", { name: /^F1 Circuit breaker/ }).click();
    const info = page.getByRole("region", { name: /^F1, Circuit breaker/ });
    await expect(info.getByText("Socket 1 · Kitchen")).toBeVisible();
    await expect(page.getByRole("button", { name: "Print labels" })).toBeVisible();
    // The single-line diagram (#658) and the documents for the electrician follow from the box (#568).
    await expect(
      page.getByRole("region", { name: "Single-line diagram with power flow" }),
    ).toBeVisible();
    // At Home the diagram is only shown; grid, solar and battery are entered in the Workbench.
    await expect(page.getByText("Enter grid, solar and battery")).toHaveCount(0);
    const docs = page.getByRole("region", { name: "Documents for the electrician" });
    await expect(
      docs
        .getByRole("table", { name: "Cable list" })
        .getByRole("cell", { name: "Socket 1 · Kitchen" }),
    ).toBeVisible();
    await expect(docs.getByRole("table", { name: "Parts list" })).toContainText("Circuit breaker");
    // The sticker for the box door opens this box at Home (#462).
    await expect(
      page.getByRole("img", { name: /^QR code that opens the fuse box .+ at Home$/ }),
    ).toBeVisible();
    await expect(page.getByText(/open on this computer itself/)).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("names who to call for the home, and the sticker shows them first", async ({ page }) => {
    await page.goto("./fuse-box.html");
    await page.getByRole("button", { name: "Create fuse box" }).click();
    const who = page.getByRole("region", { name: "Who to call" });
    await expect(who.getByText(/No one is set for this home yet/)).toBeVisible();

    // A new contact goes into the directory for all homes and gets a role here.
    // Made-up numbers that reach no one.
    await who.getByRole("combobox", { name: "As" }).selectOption("grid_operator");
    await who.getByRole("textbox", { name: "Name" }).fill("Netz Muster AG");
    await who.getByRole("textbox", { name: "Phone" }).fill("0000 000");
    await who.getByRole("button", { name: "Add" }).click();
    await expect(who.getByRole("status")).toHaveText(
      "Netz Muster AG is named as Grid operator, power fault.",
    );
    // The same contact again, now from the directory, in a second role.
    await who.getByRole("combobox", { name: "As" }).selectOption("electrician");
    await who
      .getByRole("combobox", { name: "Who" })
      .selectOption({ label: "Netz Muster AG · 0000 000" });
    await who.getByRole("button", { name: "Add" }).click();
    await expect(who.getByRole("link", { name: "Call Netz Muster AG on 0000 000" })).toHaveCount(2);
    await expectNoA11yViolations(page);

    // A changed number reaches every role that uses the contact.
    await who.getByText(/Your contacts for all homes/).click();
    await who.getByRole("button", { name: "Change" }).click();
    await who.getByRole("textbox", { name: "Phone" }).fill("0000 111");
    await who.getByRole("button", { name: "Save" }).click();
    await expect(who.getByRole("link", { name: "Call Netz Muster AG on 0000 111" })).toHaveCount(2);

    // Scanned at the box: who to call comes first, to look at and dial only.
    await page.goto("./fuse-box.html?home");
    const atHome = page.getByRole("region", { name: "Who to call" });
    await expect(
      atHome.getByRole("link", { name: "Call Netz Muster AG on 0000 111" }).first(),
    ).toHaveAttribute("href", "tel:0000111");
    await expect(atHome.getByText("Grid operator, power fault")).toBeVisible();
    await expect(atHome.getByRole("button", { name: "Add" })).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("helps step by step when a breaker has tripped, in Home only (#461)", async ({ page }) => {
    await page.goto("./fuse-box.html");
    await page.getByRole("button", { name: "Create fuse box" }).click();
    await expect(page.getByText("No power in a room?")).toHaveCount(0);
    await page.goto("./fuse-box.html?home");
    await page.getByText("No power in a room?").click();
    const help = page.locator(".fuse-box__tripped");
    await expect(help.getByRole("listitem")).toHaveCount(9);
    await expect(help.getByText(/the RCD first, then the breaker/)).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("explains how to tell the parts apart, with a drawing of each", async ({ page }) => {
    await page.goto("./fuse-box.html");
    await page.getByRole("button", { name: "Create fuse box" }).click();
    await page.getByText("How do I tell the parts apart?").click();
    const help = page.locator(".fuse-box__recognize");
    await expect(help.getByText(/test button marked T/)).toBeVisible();
    await expect(help.locator("svg.face")).toHaveCount(28);
    // Photos of real parts frame where the rating is printed, each with its source.
    await expect(help.locator(".fuse-box__photo img")).toHaveCount(13);
    await expect(
      help.getByRole("img", { name: /Residual current device, the print is framed/ }),
    ).toBeVisible();
    await expect(help.getByRole("link", { name: "Photo: Wikimedia Commons" })).toHaveCount(13);
    await expect(help.getByRole("link", { name: "CC BY 3.0" })).toHaveCount(1);
    await expectNoA11yViolations(page);
  });

  test("sets up two fields side by side and counts per RCD, as on the sticker (#455)", async ({
    page,
  }) => {
    await page.goto("./fuse-box.html");
    await page.getByRole("spinbutton", { name: "Fields side by side" }).fill("2");
    await page.getByRole("spinbutton", { name: "Rows per field" }).fill("1");
    await page.getByRole("combobox", { name: "How are the parts labelled?" }).selectOption("rcd");
    await page.getByRole("button", { name: "Create fuse box" }).click();
    const right = page.getByRole("group", { name: "Field 2" });
    await expect(right.getByRole("group", { name: "Row 1, 12 places" })).toBeVisible();

    // An RCD at the right end of field 2, a breaker left of it, behind it.
    await page.getByRole("button", { name: "Residual current device" }).click();
    await right.getByRole("button", { name: "Row 1, place 9, free" }).click();
    await page.getByRole("button", { name: "Circuit breaker", exact: true }).click();
    await right.getByRole("button", { name: "Row 1, place 8, free" }).click();
    // Not behind anything yet, the breaker comes first; once behind the RCD it counts from it.
    await page
      .getByRole("combobox", { name: /^Hangs on/ })
      .selectOption({ label: "F2, Residual current device" });
    await expect(right.getByRole("button", { name: /^F1 Residual current device/ })).toBeVisible();
    await expect(right.getByRole("button", { name: /^F1\.1 Circuit breaker/ })).toBeVisible();

    // Terminal blocks count on their own.
    await page.getByRole("button", { name: "Terminal blocks" }).click();
    await page
      .getByRole("group", { name: "Field 1" })
      .getByRole("button", { name: "Row 1, place 1, free" })
      .click();
    await expect(page.getByRole("button", { name: /^X1 Terminal blocks/ })).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("works out roughly what a long wallbox cable loses (#496)", async ({ page }) => {
    await page.goto("./fuse-box.html");
    await page.getByRole("button", { name: "Create fuse box" }).click();
    await page.getByRole("button", { name: "Circuit breaker", exact: true }).click();
    await page.getByRole("button", { name: "Row 1, place 1, free" }).click();
    await page.getByRole("button", { name: "Add a circuit" }).click();
    await page.getByLabel("Load at the end (W)").fill("22000");
    await page.getByLabel("Load at the end (W)").press("Tab");
    await expect(page.getByText(/works out roughly how much is lost/)).toBeVisible();
    await page.getByLabel("Cores").selectOption("5");
    await page.getByLabel("Cross-section").selectOption("6");
    await page.getByLabel("Length (m)").fill("90");
    await page.getByLabel("Length (m)").press("Tab");
    const check = page.getByRole("status").filter({ hasText: "voltage drop" });
    await expect(check).toContainText("3.7 % voltage drop");
    await expect(check).toContainText("more than the usual 3 %");
    await expect(check).toContainText("With 5 × 10 mm² it would be about 2.2 %");
    await expect(check).toContainText("qualified electrician");
    await expectNoA11yViolations(page);
    await page.getByLabel("Load at the end (W)").fill("11000");
    await page.getByLabel("Load at the end (W)").press("Tab");
    await expect(check).toContainText("1.8 % voltage drop");
    await expect(check).not.toContainText("more than the usual");
  });

  test("takes the fuse box drawn and named in the floor plan (#456)", async ({ page }) => {
    await page.goto("./fuse-box.html?drawn");
    await page
      .getByLabel("Fuse box in the floor plan")
      .selectOption({ label: "Verteiler Flur · Hallway" });
    // Name and room come from the plan, so the form does not ask for them again.
    await expect(page.getByText("Name and room come from the floor plan.")).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Room", exact: true })).toHaveCount(0);
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Create fuse box" }).click();
    await expect(page.getByRole("heading", { name: "Verteiler Flur" })).toBeVisible();
    await page.getByRole("button", { name: "Change box" }).click();
    await expect(page.getByLabel("Fuse box in the floor plan")).toHaveValue("op-box");
  });

  test("tells where to draw the box when the plan has none (#456)", async ({ page }) => {
    await page.goto("./fuse-box.html");
    await expect(page.getByText(/draw the fuse box in the floor plan/)).toBeVisible();
  });

  test("draws the single-line diagram and lets the power flow from solar and battery (#658)", async ({
    page,
  }) => {
    await page.goto("./fuse-box.html");
    await page.getByRole("button", { name: "Create fuse box" }).click();
    const parts = page.getByRole("group", { name: "Parts to drag in" });
    await parts.getByRole("button", { name: "Main switch" }).click();
    await page.getByRole("button", { name: "Row 1, place 1, free" }).click();
    await parts.getByRole("button", { name: "Residual current device" }).click();
    await page.getByRole("button", { name: "Row 1, place 5, free" }).click();

    const diagram = page.getByRole("region", { name: "Single-line diagram with power flow" });
    await expect(diagram).toBeVisible();
    // Without solar, battery or meter the house draws from the grid, simulated and said so.
    await expect(diagram.getByText(/^From the grid/)).toBeVisible();
    await expect(diagram.getByText(/^Simulated:/)).toBeVisible();

    await diagram.getByText("Enter grid, solar and battery").click();
    await diagram.getByRole("button", { name: "Add solar system" }).click();
    await diagram.getByLabel("Peak power (kWp)").fill("8");
    await diagram.getByLabel("Peak power (kWp)").press("Tab");
    await diagram.getByRole("button", { name: "Add battery" }).click();
    await diagram.getByLabel("Capacity (kWh)").fill("10");
    await diagram.getByLabel("Capacity (kWh)").press("Tab");
    // At night the battery or the grid feeds the house, at noon the sun does.
    await diagram.getByRole("slider", { name: "Time" }).fill("120");
    await expect(diagram.getByText("Solar 0 W")).toBeVisible();
    await diagram.getByRole("slider", { name: "Time" }).fill("765");
    await expect(diagram.getByText(/^Solar \d/)).toBeVisible();
    await expect(diagram.getByText(/^Battery (charging|discharging|idle)/)).toBeVisible();
    await expectNoA11yViolations(page);

    // It stays after a reload.
    await page.reload();
    await expect(diagram.getByText(/^Battery (charging|discharging|idle)/)).toBeVisible();
  });
});
