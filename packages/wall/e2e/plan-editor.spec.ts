import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

test.describe("Floor plan editor (#139)", () => {
  test.use({ locale: "en-GB" });

  test("starts from the rooms, draws a wall by finger and undoes it", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await expect(
      page.getByRole("heading", { level: 1, name: "Edit the floor plan" }),
    ).toBeVisible();
    await expect(page.getByText("This is the example house.")).toBeVisible();
    await page.getByRole("button", { name: "Walls around the rooms" }).click();
    const heading = page.getByRole("heading", { level: 2 });
    await expect(heading).toHaveText(/\d+ walls/);
    const before = Number((await heading.textContent())?.split(" ")[0]);
    await expectNoA11yViolations(page);

    // Drag across the plan with the wall tool.
    const plan = page.getByRole("img", { name: /Floor plan of/ });
    const box = await plan.boundingBox();
    if (!box) throw new Error("No plan");
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.45);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.45, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByRole("status")).toContainText("Wall added");
    await expect(heading).not.toHaveText(`${before} walls`);

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(heading).toHaveText(`${before} walls`);
    await page.getByRole("button", { name: "Redo" }).click();
    await expect(heading).not.toHaveText(`${before} walls`);
  });

  test("moves a wall by keyboard and gives it an exact length", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await page.getByRole("button", { name: "Walls around the rooms" }).click();
    const first = page.locator(".editor__list button").first();
    await first.click();
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await first.press("ArrowDown");
    await expect(page.getByRole("status")).toHaveText("Wall moved 0.1 m south.");

    const panel = page.locator(".editor__panel");
    await panel.getByLabel("Length in metres").fill("4,5");
    await panel.getByRole("button", { name: "Set length" }).click();
    await expect(page.getByRole("status")).toHaveText("Length set to 4.5 m.");
    await expect(page.locator(".editor__list button").first()).toContainText("4.5 m");

    await page.keyboard.press("Control+z");
    await expect(page.getByRole("status")).toHaveText("Undone.");
    await expectNoA11yViolations(page);
  });

  test("puts a door into a wall, slides it and sets its width (#141)", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await page.getByRole("button", { name: "Walls around the rooms" }).click();
    await page.getByRole("button", { name: /^Wall 2, 5 m, north to south/ }).click();
    await page.getByRole("button", { name: "Add a door" }).click();
    const status = page.getByRole("status");
    await expect(status).toHaveText("Door added in the middle of the wall.");
    const door = page.getByRole("button", {
      name: /^Door 1, 0\.9 m wide, 2\.05 m from the north end/,
    });
    await expect(door).toHaveAttribute("aria-pressed", "true");
    await door.press("ArrowDown");
    await expect(status).toHaveText("Moved 0.1 m towards south.");
    await expect(page.getByRole("button", { name: /^Door 1, 0\.9 m wide, 2\.15 m/ })).toBeVisible();

    const form = page.locator(".editor__opening-form");
    await form.getByLabel("Width in metres").fill("1");
    await form.getByLabel("Distance from the north end, in metres").fill("0,5");
    await form.getByRole("button", { name: "Apply" }).click();
    await expect(
      page.getByRole("button", { name: /^Door 1, 1 m wide, 0\.5 m from the north end/ }),
    ).toBeVisible();
    await form.getByLabel("Width in metres").fill("9");
    await expect(form.getByRole("button", { name: "Apply" })).toBeDisabled();
    await expectNoA11yViolations(page);

    await form.getByRole("button", { name: "Delete door" }).click();
    await expect(
      page.getByRole("heading", { name: "0 doors and windows in this wall" }),
    ).toBeVisible();
  });

  test("speaks German", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await page.locator("summary", { hasText: "Display" }).click();
    await page.getByRole("button", { name: "Deutsch" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Grundriss bearbeiten" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Wände zeichnen" })).toBeVisible();
  });
});
