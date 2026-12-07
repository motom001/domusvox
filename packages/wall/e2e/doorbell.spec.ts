import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

/**
 * Someone rings (#264): the whole screen says so and one tap shows who is
 * there. A made-up Home Assistant behind the DomusVox server, answered here;
 * the picture is drawn, not taken.
 */
// A file of this test itself, not a path from outside.
// eslint-disable-next-line security/detect-non-literal-fs-filename
const picture = readFileSync(new URL("./fixtures/camera-front-door.jpg", import.meta.url));
const BELL = "homeassistant-event-front-door-ding";
const CAMERA = "homeassistant-camera-front-door";

const quiet = {
  sources: [{ id: "homeassistant", name: "Home Assistant", connected: true }],
  devices: [
    {
      id: BELL,
      name: "Front door",
      kind: "doorbell",
      zones: ["Hall"],
      state: { kind: "doorbell", ringing: false },
      source: "homeassistant",
      camera: CAMERA,
    },
    {
      id: CAMERA,
      name: "Front door camera",
      kind: "camera",
      zones: ["Hall"],
      state: { kind: "unavailable" },
      source: "homeassistant",
      picture: "live",
    },
  ],
};

test.use({ locale: "en-GB" });

test("shows a ring on the whole screen and who is there with one tap", async ({ page }) => {
  await page.route(/\/api\/devices(?:$|\?)/, (route) => route.fulfill({ json: quiet }));
  await page.route(`**/api/devices/${CAMERA}/picture`, (route) =>
    route.fulfill({ contentType: "image/jpeg", body: picture }),
  );
  await page.addInitScript(
    ({ initial, bell, camera }) => {
      // An event stream that stays open (the preview server cannot hold one); ring() sends a ring.
      class StaysOpen {
        onerror: (() => void) | null = null;
        private readonly handlers = new Map<string, (event: { data: string }) => void>();
        constructor() {
          Object.assign(window, {
            ring: () => {
              const status = structuredClone(initial) as {
                devices: { state: Record<string, unknown> }[];
              };
              const bellDevice = status.devices[0];
              if (bellDevice) {
                bellDevice.state = {
                  kind: "doorbell",
                  ringing: true,
                  since: "2026-12-06T22:00:00Z",
                };
              }
              this.handlers.get("status")?.({ data: JSON.stringify(status) });
            },
          });
          setTimeout(() => this.handlers.get("status")?.({ data: JSON.stringify(initial) }), 0);
        }
        addEventListener(type: string, listener: (event: { data: string }) => void) {
          this.handlers.set(type, listener);
        }
        close() {
          this.handlers.clear();
        }
      }
      Object.assign(window, { EventSource: StaysOpen });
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
          devices: [
            { id: bell, roomId: "hall", kind: "doorbell", name: "Front door" },
            { id: camera, roomId: "hall", kind: "camera", name: "Front door camera" },
          ],
        },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    },
    { initial: quiet, bell: BELL, camera: CAMERA },
  );

  await page.goto("./#list");
  await expect(page.getByText("Quiet")).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { ring: () => void }).ring();
  });

  const ring = page.getByRole("alertdialog", { name: "Someone is ringing: Front door" });
  await expect(ring).toBeVisible();
  await expect(ring).toHaveAccessibleDescription(/^Hall, at /);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  await ring.getByRole("button", { name: "Who is there?" }).click();
  const view = page.getByRole("dialog", { name: "Front door camera" });
  await expect(
    view.getByRole("img", { name: /^Picture of the camera Front door camera/ }),
  ).toBeVisible();
  await view.getByRole("button", { name: "Close" }).click();
  await expect(view).toBeHidden();
  await expect(ring).toBeHidden();
});
