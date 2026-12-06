import { expect } from "@playwright/test";
import { expect3d, journey } from "./journey.ts";

// Renate (68): reads the hallway tablet in passing, wants it large and calm.

journey(
  { id: "renate-hallway-tablet", persona: "Renate", title: "reads the tablet in the hallway" },
  async ({ page, shot }) => {
    await page.goto("./?demo=still&wall#plan");
    await expect(page.getByRole("status").first()).toBeVisible();
    await shot("Wall mode: the whole home at a glance");

    await page
      .getByRole("group", { name: "Geschoss" })
      .getByRole("button", { name: "Obergeschoss" })
      .click();
    await shot("Switches the floor");

    await page.goto("./?demo=still#plan");
    await page.getByRole("button", { name: "Große Schrift" }).click();
    await shot("Large text");

    await page.getByRole("button", { name: "Hoher Kontrast" }).first().click();
    await shot("High contrast");
  },
);

journey(
  {
    id: "renate-dark",
    persona: "Renate",
    title: "sees the tablet in the evening",
    colorScheme: "dark",
  },
  async ({ page, shot }) => {
    await page.goto("./?demo=still&wall#plan");
    await expect(page.getByRole("status").first()).toBeVisible();
    await shot("Wall mode, dark (device setting)");

    await page.goto("./house-3d.html?demo=still");
    await expect3d(page);
    await shot("3D, dark");
  },
);

journey(
  { id: "renate-calm-screen", persona: "Renate", title: "walks past the calm screen" },
  async ({ page, shot }) => {
    await page.clock.install({ time: new Date("2026-06-21T12:05:00+02:00") });
    await page.goto("./?demo=still&wall&idle=2#plan");
    await page.clock.runFor(2500);
    await expect(page.getByRole("button", { name: /Zuhause zeigen/ })).toBeVisible();
    await shot("Calm screen at noon");

    await page.getByRole("button", { name: /Zuhause zeigen/ }).click();
    await shot("One tap brings the home back");
  },
);
