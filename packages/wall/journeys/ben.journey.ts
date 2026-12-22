import { expect } from "@playwright/test";
import { expect3d, journey } from "./journey.ts";

// Ben (technical): draws the floor plan, connects Homey, installs packages.

/** A made-up Homey behind the DomusVox server, answered in the browser. */
const homey = {
  sources: [{ id: "homey", name: "Homey", connected: true }],
  devices: [
    {
      id: "homey-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeee00102",
      name: "Küchenfenster",
      kind: "window",
      zones: ["Küche", "Zuhause"],
      state: { kind: "contact", open: true },
      source: "homey",
    },
    {
      id: "homey-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeee00101",
      name: "Stehlampe",
      kind: "light",
      zones: ["Wohnzimmer"],
      state: { kind: "light", on: true },
      source: "homey",
    },
  ],
};

journey(
  { id: "ben-floor-plan", persona: "Ben", title: "draws the floor plan in openPlan3D" },
  async ({ page, shot }) => {
    await page.goto("./?demo=still");
    await page.goto("./plan-editor.html");
    // The floor plan is one editor (#356): openPlan3D opens at once, no button to press.
    const editor = page.locator("iframe").first().contentFrame();
    await expect(editor.locator("canvas, svg").first()).toBeVisible({ timeout: 30_000 });
    await shot("openPlan3D inside DomusVox");

    await page.goto("./house-3d.html");
    await expect3d(page);
    await shot("The drawn floor in 3D");
  },
);

journey(
  { id: "ben-smart-home", persona: "Ben", title: "connects Homey and places the devices" },
  async ({ page, shot }) => {
    await page.route(/\/api\/devices(?:$|\?)/, (route) => route.fulfill({ json: homey }));
    await page.route(/\/api\/devices\/events(?:$|\?)/, (route) =>
      route.fulfill({
        contentType: "text/event-stream",
        body: `event: status\ndata: ${JSON.stringify(homey)}\n\n`,
      }),
    );
    await page.goto("./?demo=still");
    await page.goto("./smart-home.html");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await shot("Smart Home in the Workbench");

    await page.goto("./");
    await shot("Hallway View with the Homey devices");
  },
);

journey(
  { id: "ben-packages", persona: "Ben", title: "looks for a package" },
  async ({ page, shot }) => {
    await page.goto("./packages.html");
    await expect(page.getByRole("heading", { name: "Versionen und Pakete" })).toBeVisible();
    await shot("Packages");
  },
);

journey(
  { id: "ben-fuse-box", persona: "Ben", title: "enters the fuse box (#440)" },
  async ({ page, shot }) => {
    // A home with a hallway and a kitchen, no fuse box yet.
    await page.addInitScript(() => {
      if (localStorage.getItem("domusvox.homes") !== null) return;
      const house = {
        schema: "domusvox.house/0.1",
        building: { name: "Haus", floors: [{ id: "eg", level: 0, name: "Erdgeschoss" }] },
        apartment: {
          rooms: [
            { id: "flur", floorId: "eg", name: "Flur", area: { x: 0, y: 0, width: 2, depth: 4 } },
            {
              id: "kueche",
              floorId: "eg",
              name: "Küche",
              area: { x: 2, y: 0, width: 4, depth: 4 },
            },
          ],
        },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.goto("./fuse-box.html");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByLabel("Raum").selectOption("flur");
    await shot("How does the fuse box look?");

    await page.getByRole("button", { name: "Sicherungskasten anlegen" }).click();
    await page.getByRole("button", { name: "FI-Schutzschalter" }).click();
    await page.getByRole("button", { name: "Reihe 1, Platz 1, frei" }).click();
    await page.getByRole("button", { name: "LS-Schalter", exact: true }).click();
    await page.getByRole("button", { name: "Reihe 1, Platz 5, frei" }).click();
    await page.getByLabel("Wofür").fill("Küche Steckdosen");
    await page.getByLabel("Wofür").press("Tab");
    await page.getByLabel("Nennstrom (A)").fill("16");
    await page.getByLabel("Nennstrom (A)").press("Tab");
    await page.getByLabel("Charakteristik").selectOption("B");
    await expect(page.getByRole("button", { name: /^F2 LS-Schalter B16/ })).toBeVisible();
    await shot("An RCD and a breaker in the box");
  },
);
