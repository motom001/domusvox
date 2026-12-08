import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** Tap a room to see all of it (#193). */
const STILL = "./?demo=still#plan";

/** Taps a room near its top corner, where no device sits. */
const corner = { position: { x: 12, y: 40 } };

test.describe("Room panel in English", () => {
  test.use({ locale: "en-GB" });

  test("a tap on a room shows everything in it, beside the plan", async ({ page }) => {
    await page.goto(STILL);
    const open = page.getByRole("button", { name: "Living room: show everything" });
    await open.click(corner);
    const panel = page.getByRole("region", { name: "Living room" });
    await expect(panel).toBeVisible();
    // The room name is read first: the focus is on the heading.
    await expect(panel.getByRole("heading", { name: "Living room" })).toBeFocused();
    await expect(open).toHaveAttribute("aria-expanded", "true");
    await expect(panel.getByRole("button", { name: /Ceiling light/ })).toBeVisible();
    await expect(panel).toContainText("21.5");
    // The plan stays visible beside the panel.
    await expect(page.getByRole("region", { name: /Floor plan/ })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  test("says which breaker switches the room and its lights off (#460)", async ({ page }) => {
    await page.goto(STILL);
    await page.getByRole("button", { name: "Kitchen: show everything" }).click(corner);
    const safe = page
      .getByRole("region", { name: "Kitchen" })
      .getByRole("region", { name: "Switch off safely" });
    await expect(safe).toContainText("A light switch or a smart switch does not count as off.");
    await expect(
      safe.getByRole("listitem").filter({ hasText: "Kitchen (whole room)" }),
    ).toContainText("Hallway board, row 2, number 2 from the left");
    await expect(safe.getByRole("link", { name: "Show the fuse box" })).toHaveAttribute(
      "href",
      "./fuse-box.html?home&board=hallway-board",
    );
  });

  test("turns all lights of the room off", async ({ page }) => {
    await page.goto(STILL);
    await page.getByRole("button", { name: "Living room: show everything" }).click(corner);
    const panel = page.getByRole("region", { name: "Living room" });
    await panel.getByRole("button", { name: "All lights off" }).click();
    await expect(panel.getByRole("button", { name: "All lights off" })).toHaveCount(0);
    await expect(page.getByRole("status")).not.toContainText("Living room and");
  });

  test("Escape or Close goes back to the room", async ({ page }) => {
    await page.goto(STILL);
    const open = page.getByRole("button", { name: "Kitchen: show everything" });
    await open.click(corner);
    await expect(page.getByRole("heading", { name: "Kitchen" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("region", { name: "Kitchen" })).toHaveCount(0);
    await expect(open).toBeFocused();
    await open.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("region", { name: "Kitchen" })).toHaveCount(0);
    await expect(open).toBeFocused();
  });

  test("a tap on a device in the room still switches it without opening the panel", async ({
    page,
  }) => {
    await page.goto(STILL);
    const light = page.getByRole("button", { name: /Ceiling light, Kitchen/ });
    await light.click();
    await expect(light).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("region", { name: "Kitchen" })).toHaveCount(0);
  });
});

test.describe("Favourites (#332)", () => {
  test.use({ locale: "en-GB" });

  test("a star in the room keeps a device at the top of Home, also after a reload", async ({
    page,
  }) => {
    await page.goto(STILL);
    await page.getByRole("button", { name: "Living room: show everything" }).click(corner);
    const panel = page.getByRole("region", { name: "Living room" });
    const star = panel
      .getByRole("listitem")
      .filter({ hasText: "Ceiling light" })
      .getByRole("button", { name: "Favourite" });
    await expect(star).toHaveAttribute("aria-pressed", "false");
    await star.click();
    await expect(star).toHaveAttribute("aria-pressed", "true");
    await panel.getByRole("button", { name: "Close" }).click();

    const favourites = page.getByRole("region", { name: "My favourites" });
    await expect(favourites).toContainText("Living room");
    const light = favourites.getByRole("button", { name: /^Ceiling light\b.*(On|Off)/ });
    const before = await light.getAttribute("aria-pressed");
    await light.click();
    await expect(light).not.toHaveAttribute("aria-pressed", before ?? "");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

    await page.reload();
    await expect(page.getByRole("region", { name: "My favourites" })).toContainText(
      "Ceiling light",
    );
    await page
      .getByRole("region", { name: "My favourites" })
      .getByRole("button", { name: "Favourite" })
      .click();
    await expect(page.getByRole("region", { name: "My favourites" })).toHaveCount(0);
  });
});

test.describe("Laundry mode (#229)", () => {
  test.use({ locale: "en-GB" });

  test("one tap in the bathroom watches the air there and says what to do", async ({ page }) => {
    await page.goto(STILL);
    await page
      .getByRole("navigation", { name: "Views" })
      .getByRole("link", { name: "Upper floor" })
      .first()
      .click();
    await page.getByRole("button", { name: "Bathroom: show everything" }).click(corner);
    const panel = page.getByRole("region", { name: "Bathroom" });
    const toggle = panel.getByRole("button", { name: "Laundry is drying here" });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    const lines = page.getByRole("list", { name: "Laundry drying" });
    await expect(lines).toContainText(
      "Bathroom: laundry is drying and the humidity is 74 %. Air for ten minutes now.",
    );
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    await page.reload();
    await expect(page.getByRole("list", { name: "Laundry drying" })).toBeVisible();
  });
});

test("speaks German", async ({ browser }) => {
  const page = await browser.newPage({ locale: "de-DE" });
  await page.goto(STILL);
  await page.getByRole("button", { name: "Küche: alles zeigen", exact: true }).click(corner);
  await expect(page.getByRole("button", { name: "Schließen" })).toBeVisible();
  await page.close();
});

test.describe("House memory in the room panel (#407)", () => {
  test.use({ locale: "en-GB" });
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-06T10:00:00"));
  });

  test("shows what is due and notes it as done", async ({ page }) => {
    await page.goto(STILL);
    await page.getByRole("button", { name: "Hallway: show everything" }).click(corner);
    const memory = page.getByRole("region", { name: "House memory" });
    await expect(memory).toContainText("Check the smoke alarms");
    await expect(memory).toContainText("Due since November 15, 2026");
    await expect(memory).toContainText("Behind the coat rack, top left.");
    await memory.getByRole("button", { name: "Done" }).click();
    await expect(memory.getByLabel("Done on")).toHaveValue("2026-12-06");
    await memory.getByLabel("Note (optional)").fill("All four beep");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    await memory.getByRole("button", { name: "Save as done" }).click();
    await expect(memory).toContainText("Next time: December 6, 2027");
  });

  test("adds a suggested maintenance for a window", async ({ page }) => {
    await page.goto(STILL);
    await page.getByRole("button", { name: "Kitchen: show everything" }).click(corner);
    const memory = page.getByRole("region", { name: "House memory" });
    await expect(memory).toContainText("Nothing noted here yet");
    await memory.getByRole("button", { name: "Add to the house memory" }).click();
    await memory.getByLabel("About").selectOption({ label: "Window" });
    await memory.getByRole("button", { name: /Oil the window fittings/ }).click();
    await expect(memory.getByLabel("Title")).toHaveValue("Oil the window fittings");
    await memory.getByRole("button", { name: "Save" }).click();
    await expect(memory).toContainText("Due: not done yet");
  });

  test("notes a device's details and tells its life story", async ({ page }) => {
    await page.goto(STILL);
    await page.getByRole("button", { name: "Hallway: show everything" }).click(corner);
    const memory = page.getByRole("region", { name: "House memory" });
    await memory.getByRole("button", { name: "Add to the house memory" }).click();
    await memory.getByRole("button", { name: "Device details" }).click();
    await memory.getByLabel("Title", { exact: true }).fill("Smoke alarm");
    await memory.getByLabel("Maker").fill("Acme");
    await memory.getByLabel("Bought or put in on").fill("2024-03-03");
    await memory.getByLabel("Warranty until").fill("2026-12-20");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    await memory.getByRole("button", { name: "Save" }).click();
    await expect(memory).toContainText(
      "Warranty ends on December 20, 2026 · Acme · put in on March 3, 2024",
    );
    await memory.getByText("Life story").click();
    const story = memory.locator(".memory__story li");
    await expect(story.first()).toContainText("December 20, 2026 End of the warranty");
    await expect(story.last()).toContainText("March 3, 2024 Bought or put in");
    // The warranty stays in the room: the status line names only due maintenance.
    await expect(page.locator(".memory-line")).not.toContainText("Warranty");
  });
});

test("the house memory speaks German", async ({ browser }) => {
  const page = await browser.newPage({ locale: "de-DE" });
  await page.clock.setFixedTime(new Date("2026-12-06T10:00:00"));
  await page.goto(STILL);
  await page.getByRole("button", { name: "Flur: alles zeigen", exact: true }).click(corner);
  const memory = page.getByRole("region", { name: "Hausgedächtnis" });
  await expect(memory).toContainText("Fällig seit 15. November 2026");
  await page.close();
});
