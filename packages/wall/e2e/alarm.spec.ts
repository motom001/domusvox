import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * A smoke alarm goes off (#244, Selin, who cannot hear it): the whole screen
 * says what and where, the plan marks the room in words, and the status line
 * keeps naming it. A made-up Home Assistant behind the DomusVox server.
 */
const SMOKE = "homeassistant-binary-sensor-hall-smoke";

const quiet = {
  sources: [{ id: "homeassistant", name: "Home Assistant", connected: true }],
  devices: [
    {
      id: SMOKE,
      name: "Smoke alarm",
      kind: "smoke",
      zones: ["Hall"],
      state: { kind: "alarm" },
      source: "homeassistant",
    },
  ],
};

test.use({ locale: "en-GB" });

test("shows a smoke alarm on the whole screen, on the plan and in the status line", async ({
  page,
}) => {
  await page.route("**/api/devices", (route) => route.fulfill({ json: quiet }));
  await page.addInitScript(
    ({ initial, smoke }) => {
      // An event stream that stays open; sound() sets the alarm off.
      class StaysOpen {
        onerror: (() => void) | null = null;
        private readonly handlers = new Map<string, (event: { data: string }) => void>();
        constructor() {
          Object.assign(window, {
            sound: () => {
              const status = structuredClone(initial) as {
                devices: { state: Record<string, unknown> }[];
              };
              const alarm = status.devices[0];
              if (alarm) alarm.state = { kind: "alarm", alarm: "smoke" };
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
          devices: [{ id: smoke, roomId: "hall", kind: "smoke", name: "Smoke alarm" }],
        },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    },
    { initial: quiet, smoke: SMOKE },
  );

  await page.goto("./#list");
  await expect(page.getByText("Quiet")).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { sound: () => void }).sound();
  });

  const alarm = page.getByRole("alertdialog", { name: "Smoke alarm: Hall" });
  await expect(alarm).toBeVisible();
  await expect(alarm).toContainText(/Smoke alarm in Hall, since /);
  await expect(alarm).toContainText("call the fire brigade");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  await alarm.getByRole("button", { name: "Show on the plan" }).click();
  await expect(alarm).toBeHidden();
  await expect(page.locator(".room--alarm")).toContainText("Alarm");
  await expect(page.getByRole("status").first()).toContainText("Smoke alarm: Smoke alarm, Hall");
});
