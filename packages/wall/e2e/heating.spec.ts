import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import demoHouse from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations.map(
      (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`,
    ),
  ).toEqual([]);
}

// The demo house: gas boiler, wood stove, underfloor heating downstairs, radiators upstairs.
const demo = JSON.stringify(demoHouse);

test.beforeEach(async ({ page }) => {
  await page.addInitScript((text) => {
    if (localStorage.getItem("domusvox.homes") !== null) return;
    const house = JSON.parse(text) as Record<string, unknown>;
    delete house.$comment;
    localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
  }, demo);
});

test("shows in Home how each room gets warm, and the loops of the manifold", async ({ page }) => {
  await page.goto("./heating.html?home");
  await expect(page.getByRole("heading", { level: 1, name: "Heating" })).toBeVisible();
  const rooms = page.getByRole("table").first();
  await expect(rooms.getByRole("row", { name: /Kitchen/u })).toContainText(
    "Underfloor heating (Manifold ground floor, loop 3)",
  );
  await expect(page.getByRole("button", { name: "Add heat source" })).toHaveCount(0);
  await expectNoA11yViolations(page);
});

test("assigns a loop in the Workbench and adds a heat source", async ({ page }) => {
  await page.goto("./heating.html");
  await page
    .getByRole("group", { name: "Loops of the manifold" })
    .getByRole("button")
    .nth(2)
    .click();
  const heats = page.getByRole("combobox", { name: /^Heats/u });
  await expect(heats).toHaveValue("surface-kitchen");
  await page.getByRole("button", { name: "Add loop" }).click();
  await expect(page.getByRole("status")).toContainText("Loop 6 added.");
  await expect(
    page.getByText("Loop 6 of Manifold ground floor does not say yet what it heats."),
  ).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "Add heat source" }).click();
  await page.getByRole("combobox", { name: /^Kind/u }).selectOption("heat_pump_air");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Heat source" })).toBeVisible();
});

test("estimates the balancing and writes the loop flows to the manifold", async ({ page }) => {
  await page.goto("./heating.html");
  const balance = page.getByRole("region", { name: "Hydraulic balancing (rough estimate)" });
  await expect(balance).toContainText("rough estimate");
  await balance
    .getByRole("combobox", { name: /^Built or last insulated/u })
    .selectOption("2002_2015");
  await expect(page.getByRole("status")).toContainText("Assumptions for the balancing saved.");
  const loops = balance.getByRole("table", { name: /Manifold ground floor: flow per loop/u });
  await expect(loops.getByRole("row")).toHaveCount(6);
  await expect(loops.getByRole("columnheader", { name: "Pressure loss" })).toBeVisible();
  await expect(balance).toContainText("needs the most pressure");
  await balance.getByRole("combobox", { name: /^Pipe of the loops/u }).selectOption("17x2");
  await expect(page.getByRole("status")).toContainText("Pipe saved.");
  await balance.getByRole("button", { name: "Write the flows to the manifold" }).click();
  await expect(page.getByRole("status")).toContainText("Flows written to the manifold.");
  await expect(loops.getByRole("row").nth(1)).toContainText(/l\/min.*l\/min/u);
  await expect(
    balance.getByRole("button", { name: "Write the flows to the manifold" }),
  ).toBeDisabled();
  await expectNoA11yViolations(page);
});

test("checks a wall build-up for condensation", async ({ page }) => {
  await page.goto("./heating.html");
  const walls = page.getByRole("region", { name: /^Outside walls: build-up/u });
  await walls.getByRole("button", { name: "Start with plaster, brick, plaster" }).click();
  await expect(walls).toContainText("No condensation inside the wall");
  // Insulation on the inside, without a vapour retarder.
  await walls.getByRole("button", { name: "Add layer outside" }).click();
  await walls.getByRole("combobox", { name: "Material of layer 4" }).selectOption("mineral_wool");
  for (let i = 0; i < 3; i++)
    await walls.getByRole("button", { name: `Move layer ${String(4 - i)} inwards` }).click();
  await expect(walls).toContainText("water would condense inside the wall");
  await walls.getByRole("button", { name: "Save build-up" }).click();
  await expect(page.getByRole("status")).toContainText("Wall build-up saved.");
  await expectNoA11yViolations(page);
});

test("adds a chimney and connects the wood stove to it", async ({ page }) => {
  await page.goto("./heating.html");
  const chimneys = page.getByRole("region", { name: "Chimneys" });
  await chimneys.getByRole("button", { name: "Add chimney" }).click();
  const form = chimneys.getByRole("form", { name: "Add chimney" });
  await form.getByRole("textbox", { name: "Name" }).fill("Chimney living room");
  await form.getByRole("combobox", { name: "Stands in" }).selectOption("living-room");
  await form.getByRole("spinbutton", { name: "Effective height in metres" }).fill("9");
  await form.getByRole("checkbox", { name: "Wood stove" }).check();
  await form.getByRole("checkbox", { name: "Gas boiler" }).check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toContainText("Chimney living room");
  await expect(chimneys).toContainText("connected: Gas boiler, Wood stove");
  await expect(page.getByRole("region", { name: "Worth a look" })).toContainText(
    "only the chimney sweep can confirm",
  );
  await expectNoA11yViolations(page);
});

test("says whether the radiators are ready for a heat pump", async ({ page }) => {
  await page.goto("./heating.html");
  const ready = page.getByRole("region", { name: "Ready for a heat pump? (rough estimate)" });
  await expect(ready).toContainText("Study: warm enough down to 45 °C flow.");
  await expect(ready).toContainText("Swap Radiator");
  await ready
    .getByRole("combobox", { name: /^Type of/u })
    .first()
    .selectOption("33");
  await expect(page.getByRole("status")).toContainText("saved.");
  await expect(ready.getByRole("combobox", { name: /^Type of/u }).first()).toHaveValue("33");
  await expectNoA11yViolations(page);
});
