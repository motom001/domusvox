import { expect, test, type Locator } from "@playwright/test";

/**
 * Rules from docs/concept/10-interaction.md that hold on every page, whatever the page shows.
 */

/** The rotation of the arrow drawn before a fold-out line, in degrees. */
async function arrowAngle(summary: Locator): Promise<number | null> {
  return summary.evaluate((el) => {
    const style = getComputedStyle(el, "::before");
    if (style.content === "none" || style.borderRightWidth === "0px") return null;
    const m = new DOMMatrixReadOnly(style.transform);
    return Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI);
  });
}

test.describe("Interaction elements", () => {
  test.use({ locale: "en-GB" });

  test("every fold-out section shows an arrow that turns when it opens", async ({ page }) => {
    await page.goto("./setup.html");
    const summaries = page.locator("details:not(.choice-list__box, .menu) > summary");
    await expect(summaries.first()).toBeVisible();
    const count = await summaries.count();
    expect(count).toBeGreaterThan(1);
    for (let i = 0; i < count; i++) {
      const summary = summaries.nth(i);
      if (!(await summary.isVisible())) continue;
      expect(await arrowAngle(summary), await summary.innerText()).toBe(-45);
      await summary.click();
      expect(await arrowAngle(summary), await summary.innerText()).toBe(45);
      await summary.click();
    }
  });
});

test.describe("Header bar (D49)", () => {
  test.use({ locale: "en-GB" });

  const pages = [
    // The home shown has its name beside the areas (#214, #356), not on the Home link.
    { path: "./?demo=still", home: "Home", area: "Home", view: "Floor plan" },
    { path: "./house-3d.html?demo=still", home: "Home", area: "Home", view: "3D (early)" },
    { path: "./setup.html", home: "Home", area: "Workbench", view: "Find your home" },
    // The scan check is a way into the floor plan, so the floor plan stays marked (#356).
    { path: "./scan-check.html", home: "Home", area: "Workbench", view: "Floor plan" },
    { path: "./plan-editor.html", home: "Home", area: "Workbench", view: "Floor plan" },
  ];

  for (const { path, home, area, view } of pages) {
    test(`marks where you are on ${path}, with links to go and the display options`, async ({
      page,
    }) => {
      await page.goto(path);
      const areas = page.getByRole("navigation", { name: "Areas" });
      await expect(areas.getByRole("link")).toHaveText([home, "Workbench"]);
      await expect(areas.getByRole("link", { name: area })).toHaveAttribute("aria-current", "page");
      const views = page.getByRole("navigation", { name: "Views" });
      await expect(views.getByRole("link", { name: view })).toHaveAttribute("aria-current", "page");
      await page.locator("summary", { hasText: "Display" }).click();
      const contrast = page.locator("details.menu").getByRole("button", { name: "Deutsch" });
      await expect(contrast).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(contrast).toBeHidden();
    });
  }

  test("goes from the Hallway View to the Workbench and back", async ({ page }) => {
    await page.goto("./?demo=still");
    const areas = page.getByRole("navigation", { name: "Areas" });
    await areas.getByRole("link", { name: "Workbench" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Set up your home" })).toBeVisible();
    await page
      .getByRole("navigation", { name: "Views" })
      .getByRole("link", { name: "Floor plan" })
      .click();
    await page.getByRole("link", { name: "Floor plan from a phone scan (LiDAR)" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Check a room scan" })).toBeVisible();
    await areas.getByRole("link", { name: "Home" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Hallway View" })).toBeVisible();
  });
});

test.describe("Same frame on every page (D49)", () => {
  test.use({ locale: "en-GB" });

  test("the views stay in the same place when switching between them", async ({ page }) => {
    const place = async (path: string) => {
      await page.goto(path);
      const box = await page.getByRole("navigation", { name: "Views" }).boundingBox();
      return { x: Math.round(box?.x ?? -1), width: Math.round(box?.width ?? -1) };
    };
    const hallway = await place("./?demo=still");
    expect(await place("./house-3d.html?demo=still")).toEqual(hallway);
    const workbench = await place("./setup.html");
    expect(await place("./scan-check.html")).toEqual(workbench);
    expect(await place("./plan-editor.html")).toEqual(workbench);
    expect(workbench).toEqual(hallway);
  });

  test("the views tree folds its floors away and back, and keeps that", async ({ page }) => {
    await page.goto("./?demo=still");
    const views = page.getByRole("navigation", { name: "Views" });
    const toggle = views.getByRole("button", { name: "Parts of Floor plan" });
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(views.getByRole("link", { name: "Ground floor" }).first()).toHaveAttribute(
      "aria-current",
      "location",
    );
    await toggle.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(views.getByRole("link", { name: "Upper floor" })).toHaveCount(1);
    await page.reload();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.press("Space");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  });

  test("the Workbench is three numbered steps, then the rest below a line (#356)", async ({
    page,
  }) => {
    await page.goto("./scan-check.html");
    const views = page.getByRole("navigation", { name: "Views" });
    await expect(views.getByRole("link")).toHaveText([
      /^1Find your home/,
      /^2Floor plan/,
      "Flats",
      /^3Smart home/,
      "AI assistants",
      "People",
      "Tablets",
      "Versions and packages",
      "Backup",
      "Customise the Workbench",
    ]);
    // Grouped: the home, what connects it to other systems, the settings.
    await expect(views.locator(".ba-sidenav__title")).toHaveText([
      "Your home",
      "Connected systems",
      "Settings",
    ]);
    // The scan check is a way into the floor plan, not a view of its own.
    await expect(views.getByRole("link", { name: /Floor plan/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(views.getByText("Your address")).toHaveCount(0);
  });

  test("the divider moves with the keyboard, folds away and is remembered", async ({ page }) => {
    await page.goto("./setup.html");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const divider = page.getByRole("separator", { name: "Width of the views" });
    const views = page.getByRole("navigation", { name: "Views" });
    // The handle sits in the middle of the screen, not of the whole page (#267).
    const grip = await divider.locator(".workspace__grip").boundingBox();
    const screen = page.viewportSize()?.height ?? 0;
    expect(Math.abs((grip?.y ?? 0) + (grip?.height ?? 0) / 2 - screen / 2)).toBeLessThan(30);
    const before = (await views.boundingBox())?.width ?? 0;
    await divider.press("ArrowRight");
    await divider.press("ArrowRight");
    await expect(divider).toHaveAttribute("aria-valuenow", "16");
    expect((await views.boundingBox())?.width ?? 0).toBeGreaterThan(before);
    await divider.press("Enter");
    await expect(divider).toHaveAttribute("aria-valuetext", "folded away");
    await expect(views).toBeHidden();
    // The same width on the next page.
    await page.goto("./scan-check.html");
    await expect(views).toBeHidden();
    await divider.press("Enter");
    await expect(divider).toHaveAttribute("aria-valuenow", "16");
    await expect(views).toBeVisible();
  });
});
