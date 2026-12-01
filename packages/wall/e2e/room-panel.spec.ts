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

test("speaks German", async ({ browser }) => {
  const page = await browser.newPage({ locale: "de-DE" });
  await page.goto(STILL);
  await page.getByRole("button", { name: "Küche: alles zeigen", exact: true }).click(corner);
  await expect(page.getByRole("button", { name: "Schließen" })).toBeVisible();
  await page.close();
});
