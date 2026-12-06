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
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await shot("Workbench: edit the floor plan");

    await page.getByRole("button", { name: "Hier in openPlan3D bearbeiten" }).click();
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
    await page.route("**/api/devices", (route) => route.fulfill({ json: homey }));
    await page.route("**/api/devices/events", (route) =>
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
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await shot("Packages");
  },
);
