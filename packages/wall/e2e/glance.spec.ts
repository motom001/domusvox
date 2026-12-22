import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** The home at a glance on the hallway tablet (#850). */
const WALL = "./?demo=still&wall";

test.use({ locale: "en-GB", viewport: { width: 1280, height: 800 } });

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations.map(
      (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`,
    ),
  ).toEqual([]);
}

test("the wall opens with one large plan and says what matters in sentences", async ({ page }) => {
  await page.goto(WALL);
  await expect(page.getByText("Kitchen: the window is open.")).toBeVisible();
  await expect(page.getByText("Lights are on in 2 rooms: Living room and Hallway.")).toBeVisible();
  const plan = await page.locator(".glance-plan").boundingBox();
  expect((plan?.height ?? 0) / 800).toBeGreaterThan(0.85);
  await expect(page.getByRole("button", { name: /^Living room/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: /^Living room/ }).click();
  await expect(page.getByText("A light is on here: Hallway.")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("an open window stays marked whatever the plan shows", async ({ page }) => {
  await page.goto(WALL);
  const tag = page.getByRole("button", { name: /Window, Kitchen: *open/ });
  for (const theme of ["Air", "Warmth", "Light"]) {
    await page.getByRole("button", { name: theme, exact: true }).click();
    await expect(tag).toBeVisible();
    await expectNoA11yViolations(page);
  }
  await tag.click();
  await expect(page.getByText("Windows and doors need closing by hand.")).toBeVisible();
});

test("heating is set by typing a number", async ({ page }) => {
  await page.goto(WALL);
  await page.getByRole("button", { name: "Upper floor" }).click();
  await page.getByRole("button", { name: "Warmth", exact: true }).click();
  await page.getByRole("button", { name: /Bedroom: heating set to 18°/ }).click();
  const pad = page.getByRole("dialog", { name: "Bedroom: how warm?" });
  await pad.getByRole("button", { name: "4" }).click();
  await pad.getByRole("button", { name: "Set", exact: true }).click();
  await expect(pad.getByRole("alert")).toHaveText("Please enter a number from 5 to 28.");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("21");
  await expectNoA11yViolations(page);
  await pad.getByRole("button", { name: "Set", exact: true }).click();
  await expect(pad).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Bedroom: heating set to 21°/ })).toBeVisible();
});

test("leaving asks about the heating and switches the lights off", async ({ page }) => {
  await page.goto(WALL);
  await page.getByRole("button", { name: "I'm leaving" }).click();
  await expect(page.getByRole("heading", { name: "One moment:" })).toBeFocused();
  await expect(page.getByText("Window, Kitchen", { exact: true })).toBeVisible();
  await expect(page.getByText("Close it by hand")).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Yes, to 17°" }).click();
  await page.getByRole("button", { name: "Lights off and go" }).click();
  await expect(page.getByRole("heading", { name: "See you later!" })).toBeVisible();
  await expect(page.getByText("Still open or on: Window (Kitchen).")).toBeVisible();
  await page.getByRole("button", { name: "Back to the plan" }).click();
  // The way back for the heating is one tap away.
  await expect(page.getByText("The heating is turned down to 17°.")).toBeVisible();
  await page.getByRole("button", { name: "As before" }).click();
  await expect(page.getByText("The heating is turned down to 17°.")).toHaveCount(0);
});

test("without an answer the heating stays as it is", async ({ page }) => {
  await page.goto(WALL);
  await page.getByRole("button", { name: "Good night" }).click();
  await page.getByRole("button", { name: "Lights off, good night" }).click();
  await page.getByRole("button", { name: "Back to the plan" }).click();
  await expect(page.getByText("The heating is turned down")).toHaveCount(0);
});

test("leads to 3D and to the plan with everything, and calms down like the rest", async ({
  page,
}) => {
  await page.goto(`${WALL}&idle=2#glance/upper-floor`);
  await expect(page.getByRole("link", { name: "3D", exact: true })).toHaveAttribute(
    "href",
    /house-3d\.html#floor=upper-floor/,
  );
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("link", { name: /Floor plan/ })).toBeVisible();
  await page.getByRole("button", { name: "Show the home" }).click();
  await expect(page.getByRole("button", { name: "More", exact: true })).toBeVisible();
});

for (const [name, viewport] of [
  ["a phone", { width: 390, height: 780 }],
  ["an upright tablet", { width: 800, height: 1280 }],
  ["a small tablet", { width: 1024, height: 600 }],
] as const) {
  test(`fits ${name} without scrolling`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(`${WALL}#glance`);
    await expect(page.locator(".glance-plan")).toBeInViewport({ ratio: 0.99 });
    await expect(page.getByRole("button", { name: "More", exact: true })).toBeInViewport({
      ratio: 1,
    });
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll(".glance-side, .glance-do")].some(
        (el) => el.scrollWidth > el.clientWidth + 1,
      ),
    );
    expect(wide).toBe(false);
  });
}
