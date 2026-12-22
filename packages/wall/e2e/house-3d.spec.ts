import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

/** Switches a layer of the picture (roof, sun, air) in the Layers menu of the bar, and closes it. */
async function layer(page: Page, menu: string, name: string) {
  await page.locator("summary", { hasText: menu }).click();
  await page.getByRole("button", { name, exact: true }).click();
  await page.keyboard.press("Escape");
}

/** Opens the description in words below the picture. */
async function describe(page: Page, summary = "Description as text") {
  await page.locator("summary", { hasText: summary }).click();
}

test.describe("3D preview (F23)", () => {
  test.use({ locale: "en-GB" });

  test("shows the demo house with its floors and describes it in text", async ({ page }) => {
    await page.goto("./house-3d.html?demo=still");
    await expect(page.getByRole("heading", { level: 1, name: /3D preview/ })).toBeVisible();
    // The picture is the page; the same in words is one tap away.
    await expect(page.getByText("Demo house: 2 floors, 10 rooms.")).toBeHidden();
    await describe(page);
    await expect(page.getByText("Demo house: 2 floors, 10 rooms.")).toBeVisible();
    await expect(
      page.getByRole("listitem").filter({
        hasText:
          "Living room, 30 m², with one window facing north and a door to the outside (light on)",
      }),
    ).toBeVisible();
    // On a wide screen the floors stand in the views tree, under "3D".
    const ground = page
      .getByRole("navigation", { name: "Views" })
      .getByRole("listitem")
      .filter({ hasText: "3D" })
      .getByRole("link", { name: "Ground floor" });
    await ground.click();
    await expect(ground).toHaveAttribute("aria-current", "location");
    await expectNoA11yViolations(page);
  });

  test("turns the house with the keyboard and with buttons", async ({ page }) => {
    await page.goto("./house-3d.html?demo=still");
    const view = page.getByRole("application", { name: "Demo house in 3D" });
    // Headless browsers without WebGL show the text only; then there is nothing to turn.
    test.skip((await view.count()) === 0, "no WebGL in this browser");
    await view.focus();
    await page.keyboard.press("ArrowRight");
    await expect(view).toHaveAttribute("data-azimuth", "-15");
    await page.getByRole("button", { name: "More from above" }).click();
    await expect(view).toHaveAttribute("data-elevation", "60");
    await page.keyboard.press("Home");
    await page.getByRole("button", { name: "Reset view" }).click();
    await expect(view).toHaveAttribute("data-azimuth", "-30");
  });

  test("shows the own house from the setup assistant, in German", async ({ page }) => {
    await page.goto("./house-3d.html?demo=still");
    await page.evaluate(() => {
      const house = {
        schema: "domusvox.house/0.1",
        building: {
          name: { en: "My home", de: "Mein Zuhause" },
          floors: [{ id: "ground", name: { en: "Ground floor", de: "Erdgeschoss" }, level: 0 }],
          site: {
            outline: [
              { x: 0, y: 0 },
              { x: 10, y: 0 },
              { x: 10, y: 8 },
              { x: 0, y: 8 },
            ],
            sources: [{ source: "Example", licence: "CC0-1.0", text: "Example" }],
          },
        },
        apartment: { rooms: [] },
        household: { devices: [] },
      };
      localStorage.setItem(
        "domusvox.setup",
        JSON.stringify({ step: "done", example: true, house }),
      );
    });
    await page.reload();
    await page.locator("summary", { hasText: "Display" }).click();
    await page.getByRole("button", { name: "Deutsch" }).click();
    // Close the Display menu, as a person would, so it covers nothing below.
    await page.keyboard.press("Escape");
    // Home always shows the own house: no switch to the demo house.
    await expect(page.getByRole("group", { name: "Haus" })).toHaveCount(0);
    await describe(page, "Beschreibung als Text");
    await expect(
      page.getByText("Mein Zuhause: 1 Geschoss, 0 Räume.", { exact: false }),
    ).toBeVisible();
    await expect(page.getByText("Noch keine Räume.", { exact: false })).toBeVisible();
    // The roof (#101) can be hidden, for instance to look at scanned rooms under it:
    // a layer in the bar, like the sun. Without WebGL there is no picture to lay it on.
    if ((await page.getByRole("application").count()) > 0) {
      await page.locator("summary", { hasText: "Ebenen" }).click();
      const roof = page.getByRole("button", { name: "Dach", exact: true });
      await expect(roof).toHaveAttribute("aria-pressed", "true");
      await roof.click();
      await expect(roof).toHaveAttribute("aria-pressed", "false");
      await page.keyboard.press("Escape");
    }
    await expectNoA11yViolations(page);
  });

  test("offers the looks in the Display menu and remembers the chosen one (#112)", async ({
    page,
  }) => {
    await page.goto("./house-3d.html?demo=still");
    // The look colours the picture; without WebGL there is none.
    test.skip((await page.getByRole("application").count()) === 0, "no WebGL in this browser");
    await page.locator("summary", { hasText: "Display" }).click();
    const looks = page.getByRole("group", { name: "Look" });
    // High contrast is the Display menu's own appearance, so the looks are four.
    await expect(looks.getByRole("button")).toHaveCount(4);
    await expect(looks.getByRole("button", { name: "Natural" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await looks.getByRole("button", { name: "Blueprint" }).click();
    await page.reload();
    await page.locator("summary", { hasText: "Display" }).click();
    await expect(
      page.getByRole("group", { name: "Look" }).getByRole("button", { name: "Blueprint" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expectNoA11yViolations(page);
  });

  test("shows where the sun stands and which rooms it shines into (#113)", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-06-21T13:00:00+02:00"));
    await page.goto("./house-3d.html?demo=still");
    await layer(page, "Layers", "Sun");
    const time = page.getByRole("slider", { name: /Time of day/ });
    await expect(time).toHaveAttribute("aria-valuetext", /\d\d:\d\d/);
    await time.fill("780");
    const text = page.locator(".house3d__sunText");
    await expect(text).toContainText("Sun from the south");
    await expect(text).toContainText("Sun shines into:");
    await expect(text).toContainText("Laundry");
    await time.fill("0");
    await expect(text).toContainText("below the horizon");
    await expectNoA11yViolations(page);
  });

  test("asks for the weather only when switched on, and dims the sun under clouds (#114)", async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date("2026-06-21T13:00:00+02:00"));
    const asked: string[] = [];
    // A made-up overcast day; the real service is never asked in tests.
    await page.route("https://api.open-meteo.com/**", (route) => {
      asked.push(route.request().url());
      const hours = Array.from({ length: 24 }, (_, h) => h);
      return route.fulfill({
        json: {
          hourly: {
            time: hours.map((h) => `2026-06-21T${String(h).padStart(2, "0")}:00`),
            cloud_cover: hours.map(() => 95),
            precipitation: hours.map(() => 0),
            temperature_2m: hours.map(() => 17.5),
            weather_code: hours.map(() => 3),
          },
        },
      });
    });
    await page.goto("./house-3d.html?demo=still");
    await layer(page, "Layers", "Sun");
    await page.getByRole("slider", { name: /Time of day/ }).fill("780");
    await expect(page.getByText(/rounded to about 1 km/)).toBeVisible();
    expect(asked).toEqual([]);

    await page.getByRole("button", { name: "Weather", exact: true }).click();
    await expect(page.locator(".house3d__weather")).toContainText(
      "Weather: overcast, 95 % clouds, 17.5 °C, no rain.",
    );
    await expect(page.locator(".house3d__sunText")).toContainText("Clouds hide the sun.");
    expect(asked).toHaveLength(1);
    const url = new URL(asked[0]!);
    expect(url.searchParams.get("latitude")).toBe("51.00");
    await expect(page.getByRole("link", { name: /Open-Meteo/ })).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("shows the clear-sky sun when the weather service is down (#114)", async ({ page }) => {
    await page.route("https://api.open-meteo.com/**", (route) => route.abort());
    await page.goto("./house-3d.html?demo=still");
    await page.evaluate(() => {
      localStorage.setItem("domusvox.house3d.weather", "on");
    });
    await page.reload();
    await layer(page, "Layers", "Sun");
    await expect(page.locator(".house3d__weather")).toContainText("cannot be reached");
  });

  test("switches a light by tapping it in the picture (#115)", async ({ page }) => {
    await page.goto("./house-3d.html?demo=still");
    await page
      .getByRole("navigation", { name: "Views" })
      .getByRole("listitem")
      .filter({ hasText: "3D" })
      .getByRole("link", { name: "Ground floor" })
      .click();
    const devices = page.getByRole("group", { name: "Devices in the picture" });
    const light = devices.getByRole("button", { name: /Ceiling light, Kitchen/ });
    await expect(light).toHaveAttribute("aria-pressed", "false");
    await light.click();
    await expect(light).toHaveAttribute("aria-pressed", "true");
    await describe(page);
    await expect(
      page.getByRole("listitem").filter({ hasText: /Kitchen, .*light on/ }),
    ).toBeVisible();
    await expectNoA11yViolations(page);
  });
});

test.describe("3D view through openPlan3D (#298)", () => {
  test.use({ locale: "en-GB" });

  test("hands openPlan3D the house and live states, and a tapped room shows its devices", async ({
    page,
  }) => {
    // A stand-in for openPlan3D's view mode, served where the container serves the real one.
    await page.route("**/plan/editor?embed=1", (route) =>
      route.fulfill({ status: 200, headers: { "x-sveltekit-page": "true" }, body: "" }),
    );
    await page.route("**/plan/editor?embed=1&view=1", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>View</title><script>
          window.got = [];
          addEventListener("message", (event) => {
            got.push(event.data);
            if (event.data.kind !== "x-domusvox-states") return;
            const lit = Object.values(event.data.lights).find((l) => l.on && l.at);
            if (lit && !window.tapped) {
              window.tapped = true;
              parent.postMessage({ type: "openplan3d", version: 1, kind: "x-domusvox-tapped", element: "room",
                id: "x", floorId: "f", level: lit.floor ?? 0, at: lit.at }, location.origin);
            }
          });
          parent.postMessage({ type: "openplan3d", version: 1, kind: "ready" }, location.origin);
        </script>`,
      }),
    );
    await page.goto("./house-3d.html?demo=still");
    await expect(page.locator("iframe.house3d__openplan")).toBeVisible();
    const got = () =>
      page
        .locator("iframe.house3d__openplan")
        .evaluate((f: HTMLIFrameElement) =>
          (f.contentWindow as unknown as { got: { kind: string }[] }).got.map((m) => m.kind),
        );
    await expect
      .poll(got)
      .toEqual(
        expect.arrayContaining([
          "load",
          "x-domusvox-view",
          "x-domusvox-states",
          "x-domusvox-overlay",
        ]),
      );
    // The room of the light that is on opens with its controls.
    const room = page.locator(".house3d__room");
    await expect(room.getByRole("heading", { level: 2 })).not.toBeEmpty();
    await expect(room.getByRole("button").first()).toBeVisible();
    // The air layer draws over the house: temperatures and humidity of the rooms with sensors.
    const lastOverlay = () =>
      page
        .locator("iframe.house3d__openplan")
        .evaluate(
          (f: HTMLIFrameElement) =>
            (f.contentWindow as unknown as { got: { kind: string; labels?: unknown[] }[] }).got
              .filter((m) => m.kind === "x-domusvox-overlay")
              .at(-1)?.labels?.length ?? 0,
        );
    await expect.poll(lastOverlay).toBe(0);
    await layer(page, "Layers", "Air");
    await expect.poll(lastOverlay).toBeGreaterThan(0);
    await expectNoA11yViolations(page);
  });
});
