import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

// A made-up house with a kitchen and its window, and a made-up Homey behind
// the DomusVox server (the preview server has no /api, so it is answered here).
const status = {
  sources: [{ id: "homey", name: "Homey", connected: true }],
  devices: [
    {
      id: "homey-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeee00102",
      name: "Kitchen window",
      kind: "window",
      zones: ["Kitchen", "Home"],
      state: { kind: "contact", open: true },
      source: "homey",
    },
    {
      id: "homey-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeee00101",
      name: "Desk lamp",
      kind: "light",
      zones: ["Office"],
      state: { kind: "light", on: false },
      source: "homey",
    },
  ],
};

test.beforeEach(async ({ page }) => {
  await page.route(/\/api\/devices(?:$|\?)/, (route) => route.fulfill({ json: status }));
  await page.route(/\/api\/devices\/events(?:$|\?)/, (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: `event: status\ndata: ${JSON.stringify(status)}\n\n`,
    }),
  );
  await page.addInitScript(() => {
    if (localStorage.getItem("domusvox.homes") !== null) return;
    const house = {
      schema: "domusvox.house/0.1",
      building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
      apartment: {
        rooms: [
          {
            id: "kitchen",
            floorId: "ground",
            name: "Kitchen",
            area: { x: 0, y: 0, width: 4, depth: 3 },
          },
          {
            id: "study",
            floorId: "ground",
            name: "Study",
            area: { x: 4, y: 0, width: 3, depth: 3 },
          },
        ],
        openings: [
          {
            id: "kitchen-window",
            floorId: "ground",
            kind: "window",
            roomIds: ["kitchen"],
            start: { x: 1, y: 0 },
            end: { x: 2.2, y: 0 },
          },
        ],
      },
      household: { devices: [] },
    };
    localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
  });
});

test.describe("Smart home in the Workbench (#47)", () => {
  test.use({ locale: "en-GB" });

  test("puts Homey devices into rooms and onto the window, and the Hallway View shows them", async ({
    page,
  }) => {
    await page.goto("./smart-home.html");
    await expect(page.getByRole("heading", { level: 1, name: "Smart home" })).toBeVisible();
    await expect(page.getByText("Homey is connected and knows 2 devices")).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByRole("button", { name: "Put 2 devices into the suggested rooms" }).click();
    await expect(page.getByText("2 of 2 devices are in a room.")).toBeVisible();
    await expect(page.getByText("Every device has a room.")).toBeVisible();

    // On the ground floor, each room shows its devices; a tap opens one on the right.
    await page.getByRole("button", { name: /^Ground floor/ }).click();
    const kitchen = page.getByRole("region", { name: /Kitchen/ });
    await kitchen.getByRole("button", { name: /Kitchen window/ }).click();
    const panel = page.getByRole("complementary", { name: "Kitchen window" });
    await expect(
      panel.getByRole("group", { name: "Room for Kitchen window" }).getByRole("button", {
        name: "Kitchen",
      }),
    ).toHaveAttribute("aria-pressed", "true");
    await panel.getByLabel("Sits on").selectOption("kitchen-window");
    await expectNoA11yViolations(page);

    // The lamp moves to the study by its room button.
    await page.getByRole("button", { name: /Desk lamp/ }).click();
    const lampPanel = page.getByRole("complementary", { name: "Desk lamp" });
    await lampPanel.getByRole("button", { name: /^Study/ }).click();
    await expect(page.getByRole("region", { name: /Study/ })).toContainText("Desk lamp");

    // Opened again, the devices are still in their rooms.
    await page.reload();
    await page.getByRole("button", { name: /^Ground floor/ }).click();
    await expect(page.getByRole("region", { name: /Kitchen/ })).toContainText("Kitchen window");
    await expect(page.getByRole("region", { name: /Study/ })).toContainText("Desk lamp");

    await page.goto("./#list");
    // The preview server cannot keep the event stream open, so the states may
    // read "not responding" here; what counts is that the devices are in their rooms.
    await expect(page.getByText("Kitchen window", { exact: true })).toBeVisible();
    await expect(page.getByText("Desk lamp", { exact: true })).toBeVisible();
  });

  test("shows a command as switching and says when Homey did not respond (D53)", async ({
    page,
  }) => {
    // An event stream that stays open: the preview server cannot hold one.
    await page.addInitScript((initial) => {
      class StaysOpen {
        onerror: (() => void) | null = null;
        private readonly handlers = new Map<string, (event: { data: string }) => void>();
        constructor() {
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
    }, status);
    const commands: unknown[] = [];
    await page.route("**/api/devices/command", (route) => {
      commands.push(route.request().postDataJSON());
      return route.fulfill({ status: 202, json: { id: "1" } });
    });
    await page.clock.install();

    await page.goto("./smart-home.html");
    await page.getByRole("checkbox", { name: "Desk lamp" }).check();
    await page
      .getByRole("group", { name: "Where to?" })
      .getByRole("button", { name: /^Study/ })
      .click();
    await expect(page.getByText("Desk lamp is in Study now.")).toBeVisible();
    await page.goto("./#list");
    const lamp = page.getByRole("button", { name: /Desk lamp/ });
    await expect(lamp).toHaveAttribute("aria-pressed", "false");
    await lamp.click();
    await expect(lamp).toContainText("Switching …");
    expect(commands).toEqual([
      { deviceId: "homey-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeee00101", action: "turn_on" },
    ]);
    // Homey never reports the lamp on: after the time limit the view goes back and says so.
    await page.clock.runFor(11_000);
    await expect(page.getByRole("alert")).toHaveText(
      "Homey did not respond: Desk lamp is unchanged.",
    );
    await expect(lamp).toContainText("Off");
  });

  test("adds Homey with its address and key in the Workbench (D53)", async ({ page }) => {
    let setup = {
      id: "homey",
      name: "Homey",
      fields: ["address", "apiKey"],
      set: false,
      locked: false,
      values: {},
      kept: "disk",
    };
    const sent: unknown[] = [];
    await page.route(/\/api\/sources(?:$|\?)/, (route) => route.fulfill({ json: [setup] }));
    await page.route(/\/api\/sources\/homey(?:$|\?)/, (route) => {
      sent.push(route.request().postDataJSON());
      setup = {
        ...setup,
        set: true,
        values: { address: "192.168.1.20:4859" },
        status: { connected: true },
      } as typeof setup;
      return route.fulfill({ json: setup });
    });

    await page.goto("./smart-home.html");
    await expect(page.getByRole("heading", { name: "Smart home systems" })).toBeVisible();
    await page.getByRole("button", { name: "Homey · not connected yet" }).click();
    await page.getByRole("button", { name: "Add Homey" }).click();
    await page.getByLabel("Address on the home network").fill("192.168.1.20:4859");
    await page.getByLabel("API key").fill("made-up-key");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Connect", exact: true }).click();

    expect(sent).toEqual([{ values: { address: "192.168.1.20:4859", apiKey: "made-up-key" } }]);
    await expect(page.getByText("Homey · 192.168.1.20:4859 · connected")).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove" })).toBeVisible();
    await expect(page.getByLabel("API key")).toHaveCount(0);
  });

  test("asks for the open home's systems and takes one over from another home", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const now = "2026-12-01T10:00:00.000Z";
      localStorage.setItem(
        "domusvox.homes",
        JSON.stringify({
          homes: [
            { id: "own-house", name: "Own house", createdAt: now, changedAt: now },
            { id: "trial", name: "Trial", createdAt: now, changedAt: now },
          ],
          active: "trial",
        }),
      );
    });
    let setup = {
      id: "homey",
      name: "Homey",
      fields: ["address", "apiKey"],
      set: false,
      locked: false,
      values: {},
      kept: "disk",
      elsewhere: ["own-house"],
    };
    const asked: string[] = [];
    const sent: unknown[] = [];
    await page.route(/\/api\/sources(?:$|\?)/, (route) => {
      asked.push(new URL(route.request().url()).searchParams.get("home") ?? "");
      return route.fulfill({ json: [setup] });
    });
    await page.route(/\/api\/sources\/homey(?:$|\?)/, (route) => {
      asked.push(new URL(route.request().url()).searchParams.get("home") ?? "");
      sent.push(route.request().postDataJSON());
      setup = { ...setup, set: true, values: { address: "10.0.0.2" }, elsewhere: [] };
      return route.fulfill({ json: setup });
    });

    await page.goto("./smart-home.html");
    await expect(
      page.getByText("Homey is connected to “Own house”, not to this home."),
    ).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Bring it to this home (from “Own house”)" }).click();
    expect(sent).toEqual([{ from: "own-house" }]);
    await expect(page.getByText("Homey · 10.0.0.2")).toBeVisible();
    expect(new Set(asked)).toEqual(new Set(["trial"]));
  });
  test("puts several devices without a room into one room at once, and undoes it", async ({
    page,
  }) => {
    await page.goto("./smart-home.html");
    await expect(page.getByRole("button", { name: /^Without a room/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByRole("button", { name: "Choose all from Kitchen" }).click();
    await page.getByRole("checkbox", { name: "Desk lamp" }).check();
    await expect(page.getByText("2 devices chosen.")).toBeVisible();
    await expectNoA11yViolations(page);
    await page
      .getByRole("group", { name: "Where to?" })
      .getByRole("button", { name: /^Study/ })
      .click();
    await expect(page.getByText("2 devices are in Study now.")).toBeVisible();
    await expect(page.getByText("Every device has a room.")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("checkbox", { name: "Desk lamp" })).toBeVisible();
  });

  test("takes over the floors and rooms Homey knows (#366)", async ({ page }) => {
    const withPlaces = {
      ...status,
      places: [
        { id: "home", name: "Home", source: "homey" },
        { id: "eg", name: "Ground floor", parent: "home", source: "homey" },
        { id: "kitchen", name: "Kitchen", parent: "eg", source: "homey" },
        { id: "office", name: "Office", parent: "eg", source: "homey" },
        { id: "og", name: "Upper floor", parent: "home", source: "homey" },
        { id: "bedroom", name: "Bedroom", parent: "og", source: "homey" },
        { id: "garden", name: "Garden", parent: "home", source: "homey" },
      ],
    };
    await page.route(/\/api\/devices(?:$|\?)/, (route) => route.fulfill({ json: withPlaces }));
    await page.route(/\/api\/devices\/events(?:$|\?)/, (route) =>
      route.fulfill({
        contentType: "text/event-stream",
        body: `event: status\ndata: ${JSON.stringify(withPlaces)}\n\n`,
      }),
    );
    await page.goto("./smart-home.html");
    const card = page.getByRole("region", { name: "Rooms from Homey" });
    await expect(card).toContainText("Homey already knows 2 floors and 3 rooms.");
    await expect(card).toContainText("Left out, as they are outside the house: Garden.");
    await expectNoA11yViolations(page);
    // The kitchen is there already; the office and the bedroom are new.
    await card.getByRole("button", { name: "Take over 2 rooms" }).click();
    await expect(page.getByText("2 rooms taken over.")).toBeVisible();

    const house = await page.evaluate(() => {
      const homes = JSON.parse(localStorage.getItem("domusvox.homes") ?? "{}") as {
        active?: string;
      };
      const key = Object.keys(localStorage).find(
        (k) => k.startsWith("domusvox.setup.") && k.includes(homes.active ?? "-"),
      );
      return (
        JSON.parse(localStorage.getItem(key ?? "") ?? "{}") as {
          house?: {
            building: { floors: { id: string }[] };
            apartment: { rooms: { name: string; floorId: string }[] };
          };
        }
      ).house;
    });
    expect(house?.building.floors.map((f) => f.id)).toEqual(["ground", "floor-1"]);
    expect(house?.apartment.rooms.map((r) => [r.name, r.floorId])).toEqual([
      ["Kitchen", "ground"],
      ["Study", "ground"],
      ["Office", "ground"],
      ["Bedroom", "floor-1"],
    ]);
  });
});
