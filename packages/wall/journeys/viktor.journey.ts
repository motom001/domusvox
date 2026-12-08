import { expect } from "@playwright/test";
import { journey } from "./journey.ts";

// Viktor (landlord): keeps several houses apart.

journey(
  { id: "viktor-homes", persona: "Viktor", title: "keeps two houses apart" },
  async ({ page, shot }) => {
    await page.goto("./?demo=still");
    await page.goto("./homes.html");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await shot("Homes: the first one");

    await page.getByLabel("Name des neuen Zuhauses").fill("Mietshaus Lindenstraße");
    await page.getByRole("button", { name: "Anlegen und einrichten" }).click();
    await expect(page).toHaveURL(/setup\.html/);
    await shot("A second house starts empty in the setup");

    await page.goto("./homes.html");
    await shot("Both houses in the list");
  },
);
