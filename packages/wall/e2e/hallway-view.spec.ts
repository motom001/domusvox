import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** The demo house without its simulated day, so states only change when a test acts. */
const STILL = "./?demo=still";

/** Opens the Display menu in the header bar (language, larger text, high contrast). */
async function openDisplay(page: Page, name = /Display|Darstellung/) {
  await page.locator("summary", { hasText: name }).click();
}

/** WCAG 2.2 AA, the minimum from docs/concept/07-guidelines.md. */
async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

test.describe("Hallway View in English", () => {
  test.use({ locale: "en-GB" });

  test("shows the state of the home and passes the accessibility check", async ({ page }) => {
    await page.goto(STILL);
    await expect(page.getByRole("heading", { level: 1, name: "Hallway View" })).toBeVisible();
    const status = page.getByRole("status");
    await expect(status).toContainText("1 window open: Kitchen");
    await expect(status).toContainText("2 lights on: Living room and Hallway");
    await expectNoA11yViolations(page);
  });

  test("lists what is still open or on before leaving, and turns the lights off (#403)", async ({
    page,
  }) => {
    await page.goto(STILL);
    const leaving = page.getByRole("button", { name: "I'm leaving" });
    await expect(leaving).toHaveAttribute("aria-expanded", "false");
    await leaving.click();
    const panel = page.getByRole("region", { name: "Before you leave" });
    await expect(panel.getByRole("heading", { name: "Before you leave" })).toBeFocused();
    await expect(
      panel.getByRole("button", { name: /Ceiling light|Floor lamp|light/ }),
    ).not.toHaveCount(0);
    await expect(panel).toContainText("Windows and doors need closing by hand.");
    await expectNoA11yViolations(page);
    await panel.getByRole("button", { name: "Turn off all 2 lights" }).click();
    // The lights stay in the list, now off; only the window is left.
    await expect(panel.getByRole("status")).toHaveText("1 thing still open or on.");
    await expect(page.getByRole("status").first()).not.toContainText("lights on");
    await panel.getByRole("button", { name: "Done" }).click();
    await expect(panel).toBeHidden();
    await expect(leaving).toBeFocused();
  });

  test("switches a light on the floor plan (A2) and updates the status line (A1)", async ({
    page,
  }) => {
    await page.goto(STILL);
    const light = page.getByRole("button", { name: /Ceiling light, Kitchen/ });
    await expect(light).toHaveAttribute("aria-pressed", "false");
    await light.click();
    await expect(light).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("status")).toContainText(
      /3 lights on: Living room, Kitchen,? and Hallway/,
    );
  });

  test("raises and lowers a shutter with visible feedback within a second (A2)", async ({
    page,
  }) => {
    await page.goto(STILL);
    // On a wide screen the floors stand in the views tree, under "Floor plan".
    await page
      .getByRole("navigation", { name: "Views" })
      .getByRole("link", { name: "Upper floor" })
      .first()
      .click();
    const shutter = page.getByRole("button", { name: /Shutter, Bedroom/ });
    await expect(shutter).toContainText("Down");
    await shutter.click();
    await expect(shutter).toContainText("Going up", { timeout: 1000 });
    await expect(shutter).toContainText("Up", { timeout: 10_000 });
    await expect(shutter).toHaveAccessibleName(/Tap to lower/);
  });

  test("works with the keyboard alone (Z2)", async ({ page }) => {
    await page.goto(STILL);
    await page.getByRole("link", { name: "List" }).focus();
    await page.keyboard.press("Enter");
    const hallway = page.getByRole("region", { name: "Hallway" });
    const light = hallway.getByRole("button", { name: /Ceiling light/ });
    await light.focus();
    await page.keyboard.press("Space");
    await expect(light).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("status")).toContainText("1 light on: Living room");
  });

  test("offers every room as a list (Z1) and passes the accessibility check", async ({ page }) => {
    await page.goto(STILL);
    await page.getByRole("link", { name: "List" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Ground floor" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 3 })).toHaveCount(10);
    await expectNoA11yViolations(page);
  });

  test("sets a radiator thermostat warmer and switches a valve actuator in the list (#479)", async ({
    page,
  }) => {
    await page.goto(STILL);
    await page.getByRole("link", { name: "List" }).click();
    const thermostat = page.locator(".device--thermostat");
    await expect(thermostat).toContainText("17.5°C · set 18°C");
    await thermostat.getByRole("button", { name: /half a degree warmer/u }).click();
    await expect(thermostat).toContainText("set 18.5°C");
    const valve = page.getByRole("button", { name: /Actuator kitchen/u });
    await expect(valve).toHaveAttribute("aria-pressed", "true");
    await valve.click();
    await expect(valve).toHaveAttribute("aria-pressed", "false");
    await expectNoA11yViolations(page);
  });

  test("locks the front door at once and asks before unlocking it (#236)", async ({ page }) => {
    await page.goto(STILL);
    await page.getByRole("link", { name: "List" }).click();
    const lock = page.getByRole("button", { name: /Front door lock/u });
    await expect(lock).toHaveAttribute("aria-pressed", "true");
    await expect(lock).toContainText("Locked");
    await lock.click();
    const ask = page.getByRole("group", { name: "Front door lock" });
    await expect(ask).toContainText("Really unlock Front door lock?");
    await expectNoA11yViolations(page);
    await ask.getByRole("button", { name: "Unlock" }).click();
    await expect(lock).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("status").first()).toContainText(
      "1 door not locked: Front door lock",
    );
    await lock.click();
    await expect(lock).toHaveAttribute("aria-pressed", "true");
  });

  test("large text and high contrast are one tap away on the wall (R3)", async ({ page }) => {
    await page.goto(STILL);
    // Right in the header bar of the Hallway View; the Display menu holds all choices (#272).
    const quick = page.locator(".appbar__quick");
    await quick.getByRole("button", { name: "Large text" }).click();
    await quick.getByRole("button", { name: "High contrast" }).click();
    await expect(page.locator("html")).toHaveClass(/text-large/);
    await expect(page.locator("html")).toHaveClass(/high-contrast/);
    // The menu shows the same choices as chosen rows.
    await openDisplay(page);
    await expect(
      page.getByRole("group", { name: "Text size" }).getByRole("button", { name: "Large" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      page
        .getByRole("group", { name: "Appearance" })
        .getByRole("button", { name: "High contrast" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expectNoA11yViolations(page);
  });

  test("dark and light can be chosen, whatever the device says (#272)", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto(STILL);
    await openDisplay(page);
    const appearance = page.getByRole("group", { name: "Appearance" });
    await expect(appearance.getByRole("button")).toHaveText([
      "Automatic (by device)",
      "Light",
      "Dark",
      "High contrast",
    ]);
    await appearance.getByRole("button", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/theme-dark/);
    const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(await background()).toBe("rgb(17, 21, 27)");
    await expectNoA11yViolations(page);
    // Kept on this device; "Light" wins over a dark device.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/theme-dark/);
    await openDisplay(page);
    await page
      .getByRole("group", { name: "Appearance" })
      .getByRole("button", { name: "Light" })
      .click();
    await expect(page.locator("html")).toHaveClass(/theme-light/);
    expect(await background()).toBe("rgb(236, 239, 243)");
  });

  test("the floor plan takes the looks of the 3D view (#192)", async ({ page }) => {
    await page.goto(STILL);
    const plan = page.locator("section.plan");
    await expect(plan).toHaveClass(/plan--natural/);
    await openDisplay(page);
    const looks = page.getByRole("group", { name: "Look" });
    await expect(looks.getByRole("button")).toHaveText(["Natural", "Comic", "Blueprint", "Pastel"]);
    for (const [look, plainClass] of [
      ["Blueprint", /plan--blueprint/],
      ["Comic", /plan--comic/],
      ["Pastel", /plan--pastel/],
    ] as const) {
      await looks.getByRole("button", { name: look }).click();
      await expect(looks.getByRole("button", { name: look })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(plan).toHaveClass(plainClass);
      await expectNoA11yViolations(page);
    }
    // Kept on this device, and the 3D view starts with the same look.
    await page.reload();
    await expect(page.locator("section.plan")).toHaveClass(/plan--pastel/);
    expect(await page.evaluate(() => localStorage.getItem("domusvox.house3d.look"))).toBe("pastel");
  });

  test("every control is at least 44 px tall on the touch tablet", async ({ page }) => {
    await page.goto(STILL);
    for (const button of await page.getByRole("button").all()) {
      const box = await button.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe("Hallway View in German", () => {
  test.use({ locale: "de-DE" });

  test("speaks German and passes the accessibility check", async ({ page }) => {
    await page.goto(STILL);
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(page.getByRole("heading", { level: 1, name: "Flurblick" })).toBeVisible();
    await expect(page.getByRole("status")).toContainText("1 Fenster offen: Küche");
    await expectNoA11yViolations(page);
  });

  test("follows the browser's languages until a language is picked, on every page", async ({
    page,
  }) => {
    // An older version saved the detected language as if it had been picked.
    await page.goto(STILL);
    await page.evaluate(() => {
      localStorage.setItem("domusvox.wall.settings", JSON.stringify({ language: "en" }));
    });
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Flurblick" })).toBeVisible();
    await page.goto("./setup.html");
    await expect(page.getByRole("heading", { level: 1, name: "Zuhause einrichten" })).toBeVisible();
    // A language picked by hand wins, also on the other pages.
    await openDisplay(page);
    await page.getByRole("button", { name: "English" }).click();
    await page.goto(STILL);
    await expect(page.getByRole("heading", { level: 1, name: "Hallway View" })).toBeVisible();
  });

  test("switches to English and remembers it", async ({ page }) => {
    await page.goto(STILL);
    await openDisplay(page);
    await page.getByRole("button", { name: "English" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Hallway View" })).toBeVisible();
    // The setting is saved in the same step that sets the page language; wait for it.
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Hallway View" })).toBeVisible();
  });
});

test.describe("Demo house", () => {
  test.use({ locale: "en-GB" });

  test("changes by itself, like a real home (#4)", async ({ page }) => {
    await page.clock.install();
    await page.goto("./?demo");
    const status = page.getByRole("status");
    await expect(status).not.toContainText("Bathroom");
    await page.clock.runFor(16_000);
    await expect(status).toContainText(/windows open: .*Bathroom/);
  });
});

test.describe("Wall tablet", () => {
  // A current 11-inch Android tablet in landscape, e.g. Galaxy Tab A11+.
  test.use({ locale: "de-DE", viewport: { width: 1280, height: 800 } });

  test("shows status and the whole floor plan without scrolling (A1)", async ({ page }) => {
    await page.goto(STILL);
    for (const part of [page.getByRole("status"), page.locator(".plan__canvas")]) {
      const box = await part.boundingBox();
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(800);
    }
  });

  test("can be installed as a full screen app", async ({ page, request }) => {
    await page.goto(STILL);
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    const manifest = (await (await request.get(href ?? "")).json()) as Record<string, unknown>;
    expect(manifest).toMatchObject({ display: "fullscreen", orientation: "landscape" });
  });
});

test.describe("Keyboard, switch control and small screens (Z2, #8)", () => {
  test.use({ locale: "en-GB" });

  test("reaches every control with Tab, in reading order, with visible focus", async ({ page }) => {
    await page.goto(STILL);
    const controls = await page
      .locator(
        "button:visible, a:visible, summary:visible, input:visible, [role=separator]:visible",
      )
      .count();
    const reached = new Set<string>();
    let previousTop = -1;
    let backwards = 0;
    for (let i = 0; i < controls + 5; i += 1) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => {
        const el = document.activeElement;
        if (!(el instanceof HTMLElement) || el === document.body) return null;
        const style = getComputedStyle(el);
        return {
          key: `${el.tagName}:${el.textContent}:${el.getAttribute("lang") ?? ""}:${el.getAttribute("href") ?? ""}:${el.closest("[aria-label]")?.getAttribute("aria-label") ?? ""}`,
          top: el.getBoundingClientRect().top,
          outline: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2,
        };
      });
      if (!focused) continue;
      expect(focused.outline, `focus visible on ${focused.key}`).toBe(true);
      reached.add(focused.key);
      if (focused.top < previousTop - 200) backwards += 1;
      previousTop = focused.top;
    }
    expect(reached.size).toBe(controls);
    // Header, then the left column, then the status column with "I'm leaving" (#403) and the
    // house memory line (#408),
    // then the plan: focus jumps back up at most three times.
    expect(backwards).toBeLessThanOrEqual(3);
  });

  test("finds lights by finger and lights up their rooms (#127)", async ({ page }) => {
    await page.goto(STILL);
    const search = page.getByRole("search");
    await search.getByRole("searchbox").click();
    const what = search.getByRole("group", { name: "What" });
    await what.getByRole("button", { name: "Lights" }).click();
    await expect(search.getByRole("group", { name: "Where" })).toBeVisible();
    const count = search.locator(".search__count");
    await expect(count).toHaveText(/\d+ found/);
    const all = Number((await count.textContent())?.match(/\d+/)?.[0]);
    await search
      .getByRole("group", { name: "Where" })
      .getByRole("button", { name: "Living room" })
      .click();
    const inRoom = Number((await count.textContent())?.match(/\d+/)?.[0]);
    expect(inRoom).toBeGreaterThan(0);
    expect(inRoom).toBeLessThanOrEqual(all);
    await expect(page.locator(".room--found")).toHaveCount(1);
    await expectNoA11yViolations(page);
    // A light switched from the results is switched in the home.
    const first = search.locator(".search__results button").first();
    const before = await first.getAttribute("aria-pressed");
    await first.click();
    await expect(first).not.toHaveAttribute("aria-pressed", before ?? "");
    await page.keyboard.press("Escape");
    await expect(search.locator(".search__panel")).toHaveCount(0);
    await expect(page.locator(".room--found")).toHaveCount(0);
    await search.getByRole("searchbox").fill("kitchen");
    await expect(count).toHaveText(/\d+ found/);
  });

  test("operates a shutter with the keyboard alone", async ({ page }) => {
    await page.goto(STILL);
    await page.getByRole("link", { name: "List" }).click();
    const shutter = page
      .getByRole("region", { name: "Children's room" })
      .getByRole("button", { name: /Shutter/ });
    await shutter.focus();
    await page.keyboard.press("Enter");
    await expect(shutter).toContainText("Going down");
  });

  test("reflows on a narrow screen with large text, without sideways scrolling (WCAG 1.4.10)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(STILL);
    await openDisplay(page);
    await page
      .getByRole("group", { name: "Text size" })
      .getByRole("button", { name: "Large" })
      .click();
    // Measure only after the larger text is applied.
    await expect(page.locator("html")).toHaveClass(/text-large/);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expectNoA11yViolations(page);
  });
});

test.describe("New versions", () => {
  test.use({ locale: "en-GB" });

  test("notices a new version without a forced reload (#105)", async ({ page }) => {
    // Same build as the page: nothing to say.
    await page.goto("./setup.html");
    await expect(page.getByRole("button", { name: "Reload" })).toHaveCount(0);
    // The server now has another build.
    await page.route("**/version.json*", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: '{"build":"newer","files":["assets/main-newer.js"]}',
      }),
    );
    await page.goto("./setup.html");
    await expect(page.getByText("A new version of DomusVox is available.")).toBeVisible();
    // Reload asks for the page under a new address, so no cache can hand back the old one.
    await page.getByRole("button", { name: "Reload" }).click();
    await expect(page).toHaveURL(/setup\.html\?v=newer(#address)?$/);
    await page.goto(STILL);
    await expect(page.getByText(/reloads by itself once nobody has used it/)).toBeVisible();
  });

  test("stays quiet when only the website around it was built again", async ({ page }) => {
    // Another build number, but every file this page runs on is still current.
    await page.route("**/version.json*", async (route) => {
      const response = await route.fetch();
      const { files } = (await response.json()) as { files: string[] };
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ build: "website-only", files }),
      });
    });
    await page.goto("./setup.html");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByRole("button", { name: "Reload" })).toHaveCount(0);
  });
});

test.describe("Hallway View with the person's own house", () => {
  test.use({ locale: "en-GB" });

  test("always shows the house from the setup assistant, without a house switch", async ({
    page,
  }) => {
    await page.goto(STILL);
    await page.evaluate(() => {
      // A fictional home: one room, turned and far from 0/0, as after fitting into an outline.
      const house = {
        schema: "domusvox.house/0.1",
        building: {
          name: { en: "My home", de: "Mein Zuhause" },
          floors: [{ id: "ground", name: { en: "Ground floor", de: "Erdgeschoss" }, level: 0 }],
        },
        apartment: {
          rooms: [
            {
              id: "study",
              floorId: "ground",
              name: "Study",
              area: { x: 20, y: 10, width: 4.5, depth: 4.2 },
              outline: [
                { x: 22, y: 10 },
                { x: 24.5, y: 11.5 },
                { x: 22.5, y: 14.2 },
                { x: 20, y: 12.7 },
              ],
            },
          ],
        },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.reload();
    await expect(page.getByRole("region", { name: /Floor plan/ })).toContainText("Study");
    await expect(page.getByText("My home")).toBeVisible();
    await expect(page.getByRole("group", { name: "Which house" })).toHaveCount(0);
    await expectNoA11yViolations(page);
  });
});

test.describe("Hallway View without a house", () => {
  test.use({ locale: "en-GB" });

  test("offers to set up the own home or to try the demo house", async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("link", { name: "Set up your home" })).toHaveAttribute(
      "href",
      "./setup.html",
    );
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Try the demo house" }).click();
    await expect(page.getByRole("button", { name: /Ceiling light, Kitchen/ })).toBeVisible();
    // The choice is kept for the next visit.
    await page.reload();
    await expect(page.getByRole("button", { name: /Ceiling light, Kitchen/ })).toBeVisible();
  });
});
