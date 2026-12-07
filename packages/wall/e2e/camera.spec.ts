import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/**
 * A camera's picture on the wall tablet (#438). The preview server has no
 * /api, so a made-up Home Assistant behind the DomusVox server is answered
 * here. The picture is drawn, not taken.
 */
// A file of this test itself, not a path from outside.
// eslint-disable-next-line security/detect-non-literal-fs-filename
const picture = readFileSync(new URL("./fixtures/camera-front-door.jpg", import.meta.url));
const CAMERA = "homeassistant-camera-front-door";

const status = {
  sources: [{ id: "homeassistant", name: "Home Assistant", connected: true }],
  devices: [
    {
      id: CAMERA,
      name: "Front door",
      kind: "camera",
      zones: ["Hall"],
      state: { kind: "unavailable" },
      source: "homeassistant",
      picture: "live",
    },
  ],
};

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await page.route(/\/api\/devices(?:$|\?)/, (route) => route.fulfill({ json: status }));
  await page.route(/\/api\/devices\/events(?:$|\?)/, (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: `event: status\ndata: ${JSON.stringify(status)}\n\n`,
    }),
  );
  await page.addInitScript((cameraId) => {
    if (localStorage.getItem("domusvox.homes") !== null) return;
    const house = {
      schema: "domusvox.house/0.1",
      building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
      apartment: {
        rooms: [
          {
            id: "hall",
            floorId: "ground",
            name: "Hall",
            area: { x: 0, y: 0, width: 4, depth: 3 },
          },
        ],
      },
      household: {
        devices: [{ id: cameraId, roomId: "hall", kind: "camera", name: "Front door" }],
      },
    };
    localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
  }, CAMERA);
});

test.describe("Camera picture on the wall (#438)", () => {
  test.use({ locale: "en-GB" });

  test("shows the still picture with its time, and the live one on request", async ({ page }) => {
    let stills = 0;
    await page.route(`**/api/devices/${CAMERA}/picture`, (route) => {
      stills += 1;
      return route.fulfill({ contentType: "image/jpeg", body: picture });
    });
    await page.route(`**/api/devices/${CAMERA}/live`, (route) =>
      route.fulfill({ contentType: "image/jpeg", body: picture }),
    );
    await page.goto("./#list");
    await page.getByRole("button", { name: /Front door.*show picture/ }).click();

    const view = page.getByRole("dialog", { name: "Front door" });
    await expect(
      view.getByRole("img", { name: /^Picture of the camera Front door, taken at/ }),
    ).toBeVisible();
    await expect(view.getByText(/^Picture from \d/)).toBeVisible();
    await expectNoA11yViolations(page);

    await view.getByRole("button", { name: "Watch live" }).click();
    await expect(
      view.getByRole("img", { name: "Live picture of the camera Front door" }),
    ).toBeVisible();
    await expect(view.getByText("Live. Ends by itself after two minutes.")).toBeVisible();
    await view.getByRole("button", { name: "End live picture" }).click();
    await expect(view.getByRole("img", { name: /^Picture of the camera/ })).toBeVisible();
    expect(stills).toBe(2);

    await page.keyboard.press("Escape");
    await expect(view).toBeHidden();
  });

  test("says calmly when the tablet may not show camera pictures", async ({ page }) => {
    await page.route(`**/api/devices/${CAMERA}/picture`, (route) =>
      route.fulfill({ status: 403, json: { error: "This tablet may not do that." } }),
    );
    await page.goto("./#list");
    await page.getByRole("button", { name: /Front door.*show picture/ }).click();
    const view = page.getByRole("dialog", { name: "Front door" });
    await expect(view.getByText(/This tablet may not show camera pictures/)).toBeVisible();
    await expect(view.getByRole("button", { name: "Watch live" })).toBeHidden();
  });
});
