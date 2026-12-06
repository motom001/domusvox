import { expect } from "@playwright/test";
import { expect3d, journey, PHONE } from "./journey.ts";

// Mara (persona M1): no IT knowledge, German only. She must get through without help.

journey(
  {
    id: "mara-first-look",
    persona: "Mara",
    title: "opens DomusVox for the first time and looks around",
  },
  async ({ page, shot }) => {
    await page.goto("./");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await shot("First start: nothing set up yet");

    await page.getByRole("button", { name: "Mit Musterhaus ausprobieren" }).click();
    await expect(page.getByRole("status").first()).toBeVisible();
    await shot("Sample house in the Hallway View");

    await page.getByRole("button", { name: /Wohnzimmer: alles zeigen/ }).click({
      position: { x: 12, y: 40 },
    });
    await expect(page.getByRole("region", { name: "Wohnzimmer" })).toBeVisible();
    await shot("Taps the living room");

    await page.getByRole("link", { name: "Liste", exact: true }).first().click();
    await shot("Everything as a list");

    await page.getByRole("link", { name: /^3D/ }).first().click();
    await expect3d(page);
    await shot("The house in 3D");
  },
);

journey(
  { id: "mara-set-up-home", persona: "Mara", title: "sets up her home from an address" },
  async ({ page, shot }) => {
    await page.goto("./setup.html");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await shot("Workbench: set up the home");

    // The example address works without the internet (fictional town hall).
    await page.getByRole("button", { name: "Mit einer Beispieladresse ausprobieren" }).click();
    // The example lies in Saxony, whose data package asks first (#299).
    const notNow = page.getByRole("button", { name: "Nein, danke" });
    await notNow.click({ timeout: 5_000 }).catch(() => undefined);
    await expect(page.getByRole("heading", { level: 2, name: "Dein Haus finden" })).toBeVisible();
    await shot("Finds the house on the map");

    await page.getByRole("button", { name: "Ja, das ist mein Haus" }).click();
    await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
    await shot("Her own area in the house");

    await page.getByRole("radio", { name: "Das ganze Haus" }).check();
    await shot("Chooses the whole house");

    await page.getByRole("button", { name: "Weiter", exact: true }).click();
    await shot("The floor plan frame");

    await page.getByRole("link", { name: "Weiter zum Grundriss" }).click();
    // Nothing drawn yet: the floor plan asks how to start (#356).
    await expect(page.getByRole("heading", { name: "Wie willst du anfangen?" })).toBeVisible();
    await shot("How do you want to start?");
    await page.getByRole("button", { name: /^Räume zeichnen/ }).click();
    await expect(
      page.locator("iframe").first().contentFrame().locator("canvas, svg").first(),
    ).toBeVisible({
      timeout: 30_000,
    });
    await shot("Draws in the floor plan");

    await page.goto("./");
    await shot("Back in the Hallway View with her own house");
  },
);

journey(
  {
    id: "mara-phone",
    persona: "Mara",
    title: "looks at her home on the phone",
    viewport: PHONE,
  },
  async ({ page, shot }) => {
    await page.goto("./?demo=still#plan");
    await expect(page.getByRole("status").first()).toBeVisible();
    await shot("Hallway View on the phone");

    await page.goto("./setup.html");
    await shot("Workbench on the phone");
  },
);
