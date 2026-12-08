import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Linking a document from Ablago into the house memory (#409), with the DomusVox server stood in. */
const FOLDER = "22222222-2222-4222-8222-222222222222";

async function ownHouse(page: Page) {
  await page.addInitScript(() => {
    if (localStorage.getItem("domusvox.homes") !== null) return;
    const house = {
      schema: "domusvox.house/0.1",
      building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
      apartment: {
        rooms: [
          {
            id: "utility",
            floorId: "ground",
            name: "Utility room",
            use: "laundry",
            area: { x: 0, y: 0, width: 4, depth: 3 },
          },
        ],
      },
      household: { devices: [] },
    };
    localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
  });
}

test.use({ locale: "en-GB" });

test("connects Ablago once and links a manual from a folder", async ({ page }) => {
  await ownHouse(page);
  let connected = false;
  let sentKey = "";
  await page.route("**/api/ablago", async (route) => {
    if (route.request().method() === "PUT") {
      sentKey = (route.request().postDataJSON() as { apiKey: string }).apiKey;
      connected = true;
    }
    await route.fulfill({
      json: connected
        ? { set: true, locked: false, address: "http://nas:8080", kept: "disk" }
        : { set: false, locked: false, kept: "disk" },
    });
  });
  await page.route("**/api/ablago/folders?q=*", (route) =>
    route.fulfill({ json: [{ id: FOLDER, title: "Heating", type: "Device" }] }),
  );
  await page.route(`**/api/ablago/folders/${FOLDER}`, (route) =>
    route.fulfill({
      json: {
        id: FOLDER,
        title: "Heating",
        type: "Device",
        documents: [{ id: "d1", name: "Operating manual.pdf" }],
      },
    }),
  );
  await page.route(`**/api/ablago/folders/${FOLDER}/deadlines`, (route) =>
    route.fulfill({
      json: [{ kind: "reminder", date: "2099-03-12", text: "Warranty of the boiler ends" }],
    }),
  );

  await page.goto("./#plan");
  await page.getByRole("button", { name: "Utility room: show everything" }).click({
    position: { x: 12, y: 40 },
  });
  const memory = page.getByRole("region", { name: "House memory" });
  await memory.getByRole("button", { name: "Add to the house memory" }).click();
  await memory.getByRole("button", { name: "Document" }).click();
  await memory.getByRole("button", { name: "From Ablago" }).click();
  await memory.getByLabel("Ablago address").fill("http://nas:8080");
  await memory.getByLabel("API key from Ablago").fill("dms_read");
  await memory.getByRole("button", { name: "Connect Ablago" }).click();
  expect(sentKey).toBe("dms_read");
  await memory.getByLabel("Word from the folder's title").fill("Heat");
  await memory.getByRole("button", { name: "Search" }).click();
  await memory.getByRole("radio", { name: /Heating/ }).check();
  await memory
    .getByLabel("Document", { exact: true })
    .selectOption({ label: "Operating manual.pdf" });
  await memory.getByLabel("Title", { exact: true }).fill("Heating manual");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  await memory.getByRole("button", { name: "Save" }).click();
  const link = memory.getByRole("link", { name: "Heating manual" });
  await expect(link).toHaveAttribute("href", `http://nas:8080/mappen/${FOLDER}`);
  await expect(memory).toContainText("Manual · in Ablago");
  // Ablago's own deadline for the folder shows at the part, calmly (#412).
  const deadlines = memory.getByRole("region", { name: "Deadlines in Ablago" });
  await expect(deadlines.getByRole("link", { name: "Warranty of the boiler ends" })).toBeVisible();
  await expect(deadlines).toContainText("March 12, 2099 · in Ablago");
  await expect(page.locator(".memory-line")).not.toContainText("Warranty");
});

test("offers no Ablago where DomusVox runs without a server", async ({ page }) => {
  await ownHouse(page);
  await page.goto("./#plan");
  await page.getByRole("button", { name: "Utility room: show everything" }).click({
    position: { x: 12, y: 40 },
  });
  const memory = page.getByRole("region", { name: "House memory" });
  await memory.getByRole("button", { name: "Add to the house memory" }).click();
  await memory.getByRole("button", { name: "Document" }).click();
  await expect(memory.getByRole("button", { name: "From Ablago" })).toHaveCount(0);
  await expect(memory.getByLabel("Web address")).toBeVisible();
});

test("keeps a photo of the type plate on the DomusVox server (#410)", async ({ page }) => {
  await ownHouse(page);
  const PHOTO = `${"b".repeat(64)}.jpg`;
  // A 1×1 PNG, as a camera would hand over a picture.
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  let sentType = "";
  await page.route("**/api/ablago", (route) =>
    route.fulfill({ json: { set: false, locked: false, kept: "disk" } }),
  );
  await page.route("**/api/homes/*/photos", async (route) => {
    sentType = route.request().headers()["content-type"] ?? "";
    await route.fulfill({ status: 201, json: { id: PHOTO } });
  });
  await page.route(`**/api/homes/*/photos/${PHOTO}`, (route) =>
    route.fulfill({ body: png, contentType: "image/png" }),
  );

  await page.goto("./#plan");
  await page.getByRole("button", { name: "Utility room: show everything" }).click({
    position: { x: 12, y: 40 },
  });
  const memory = page.getByRole("region", { name: "House memory" });
  await memory.getByRole("button", { name: "Add to the house memory" }).click();
  await memory.getByRole("button", { name: "Document" }).click();
  await memory.getByLabel("Kind of document").selectOption({ label: "Photo" });
  await expect(memory.getByRole("button", { name: "Take a photo" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await memory
    .getByLabel("Photo", { exact: true })
    .setInputFiles({ name: "plate.png", mimeType: "image/png", buffer: png });
  await expect(memory.getByRole("status").filter({ hasText: "Photo kept" })).toBeVisible();
  expect(sentType).toBe("image/jpeg");
  await memory.getByLabel("Title", { exact: true }).fill("Type plate of the boiler");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  await memory.getByRole("button", { name: "Save" }).click();
  const link = memory.getByRole("link", { name: "Type plate of the boiler" });
  expect(await link.getAttribute("href")).toContain(`/photos/${PHOTO}`);
  await expect(memory).toContainText("Photo · kept at home");
});
