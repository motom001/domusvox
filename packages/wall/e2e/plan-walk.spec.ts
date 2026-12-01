import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

test.describe("Walk through your home (#178)", () => {
  test.use({ locale: "en-GB", viewport: { width: 390, height: 844 } });

  test("adds rooms one question at a time, joined at their doors", async ({ page }) => {
    await page.goto("./plan-walk.html");
    await expect(
      page.getByRole("heading", { level: 1, name: "Walk through your home" }),
    ).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Start the walk" }).click();

    // The hallway: 2 × 5 m, a window on the left.
    await expect(page.getByRole("heading", { name: "What room is this?" })).toBeFocused();
    await page.getByRole("button", { name: "Hallway" }).click();
    await page.getByLabel("In metres").fill("2");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("In metres").fill("5");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "Left" }).click();
    await expect(page.getByRole("button", { name: "Left" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("heading", { name: /Hallway is in the plan/ })).toBeVisible();
    await expect(page.getByRole("img", { name: "Floor plan so far: 1 room" })).toBeVisible();

    // Through the door on the right into the kitchen.
    await page.getByRole("button", { name: "Door Right" }).click();
    await page.getByRole("button", { name: "Kitchen" }).click();
    await page.getByLabel("In metres").fill("3,5");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("In metres").fill("4");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "No windows, next" }).click();
    await expect(page.getByRole("img", { name: "Floor plan so far: 2 rooms" })).toBeVisible();

    // Back in the hallway, on through the door ahead; then one step back.
    await page.getByRole("button", { name: "Go on from another room" }).click();
    await page.getByRole("button", { name: "Hallway" }).click();
    await page.getByRole("button", { name: "Door Ahead" }).click();
    await page.getByRole("button", { name: "Back one step" }).click();
    await expect(page.getByRole("heading", { name: /Hallway is in the plan/ })).toBeVisible();
    await page.getByRole("button", { name: "That's all for this floor" }).click();
    await expect(
      page.getByRole("heading", { name: "Done! 2 rooms are in the plan." }),
    ).toBeVisible();
    await expectNoA11yViolations(page);

    // The editor opens the same house.
    await page.getByRole("link", { name: "Open the floor plan editor" }).click();
    await expect(page.locator("#editor-rooms")).toHaveText("2 rooms");
  });

  test("says when a size is missing", async ({ page }) => {
    await page.goto("./plan-walk.html");
    await page.getByRole("button", { name: "Start the walk" }).click();
    await page.getByRole("button", { name: "Bathroom" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Please enter a size between 0.5 and 30 metres.",
    );
  });
});
