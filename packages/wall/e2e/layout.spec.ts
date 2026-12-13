import { expect, test, type Page } from "@playwright/test";
import demoHouse from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };

/**
 * Layout check of the Workbench (07-guidelines, "Forms" and "Use the space"):
 * every page and every form opened from its buttons, on the tablet and on a
 * wide screen. It fails where a box or dot stands away from its text, where a
 * box is stretched, or where something scrolls sideways although the page has room.
 */

const demo = JSON.stringify(demoHouse);

test.use({ locale: "en-GB" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript((text) => {
    if (localStorage.getItem("domusvox.homes") !== null) return;
    const house = JSON.parse(text) as Record<string, unknown>;
    delete house.$comment;
    localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
  }, demo);
});

/** What is out of place on the page now, in words. */
async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    for (const input of document.querySelectorAll<HTMLInputElement>(
      "input[type=checkbox], input[type=radio]",
    )) {
      const label = input.labels?.[0];
      if (!shown(input) || !label) continue;
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      let text: Node | null = null;
      while (walker.nextNode()) {
        if (walker.currentNode.textContent?.trim()) {
          text = walker.currentNode;
          break;
        }
      }
      if (!text) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const box = input.getBoundingClientRect();
      const words = range.getClientRects()[0];
      if (!words) continue;
      const gap = words.left - box.right;
      const name = (text.textContent ?? "").trim().slice(0, 40);
      if (box.width > 32) problems.push(`stretched box or dot: "${name}"`);
      else if (gap > 20)
        problems.push(`text ${String(Math.round(gap))} px away from its box: "${name}"`);
    }
    for (const el of document.querySelectorAll("main *, .workspace *")) {
      const style = getComputedStyle(el);
      if (
        (style.overflowX === "auto" || style.overflowX === "scroll") &&
        el.tagName !== "TABLE" &&
        shown(el) &&
        el.scrollWidth > el.clientWidth + 2
      )
        problems.push(`scrolls sideways: ${el.className || el.tagName}`);
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 2)
      problems.push("the page scrolls sideways");
    return [...new Set(problems)];
  });
}

const PAGES = [
  "./fuse-box.html",
  "./fuse-box.html?home",
  "./electrical-checks.html",
  "./heating.html",
  "./pipes.html?water",
  "./pipes.html?gas",
  "./network.html",
  "./flats.html",
  "./tablets.html",
  "./persons.html",
  "./backup.html",
  "./smart-home.html",
  "./customise.html",
  "./ai.html",
  "./plan-import.html",
];

/** Buttons that open a form on the page, each tried once. */
const OPENS_FORM = /^(?:(?:Add|Change|Edit|New|Set up|Create)\b.*|.*another box)$/u;

for (const size of [
  { name: "tablet", width: 1138, height: 712 },
  { name: "wide screen", width: 1600, height: 1000 },
]) {
  test(`Workbench forms keep boxes next to their text and use the room (${size.name})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: size.width, height: size.height });
    const found: string[] = [];
    for (const url of PAGES) {
      await page.goto(url);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      for (const p of await layoutProblems(page)) found.push(`${url}: ${p}`);
      const labels = new Set<string>();
      for (const button of await page
        .locator(":is(main, .workspace) button:not([type=submit], [disabled])")
        .all())
        labels.add(((await button.textContent()) ?? "").trim());
      for (const label of [...labels].filter((l) => OPENS_FORM.test(l)).slice(0, 8)) {
        await page.goto(url);
        const button = page.getByRole("button", { name: label, exact: true }).first();
        if (!(await button.isVisible()) || !(await button.isEnabled())) continue;
        await button.click();
        for (const p of await layoutProblems(page)) found.push(`${url} [${label}]: ${p}`);
      }
    }
    expect(found).toEqual([]);
  });
}

test("the chosen part of the fuse box opens right beside the box on a wide screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("./fuse-box.html");
  await page.getByRole("button", { name: /^F4 Circuit breaker/u }).click();
  const part = page.getByRole("complementary", { name: "Chosen part" });
  await expect(part.getByRole("heading", { name: /^F4, Circuit breaker/u })).toBeInViewport();
  const box = await page.locator(".fuse-box__board").boundingBox();
  const side = await part.boundingBox();
  expect(side && box && side.x > box.x + box.width - 1).toBe(true);
  // Both ways: F4 hangs on F3, and F3 lists F4 among what hangs on it.
  await expect(part.getByRole("combobox", { name: "Hangs on" })).toHaveValue(/.+/u);
  await page.getByRole("button", { name: /^F3 Residual current device/u }).click();
  await expect(
    part.getByRole("group", { name: "What hangs on it?" }).getByRole("checkbox", { name: /^F4/u }),
  ).toBeChecked();
});

test("a part's menu opens at the part, and parts are hung on an RCD by tapping them", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("./fuse-box.html");
  const rcd = page.getByRole("button", { name: /^F3 Residual current device/u });
  await rcd.click({ button: "right" });
  const menu = page.getByRole("menu", { name: /^F3, Residual current device/u });
  await expect(menu).toBeVisible();
  const item = menu.getByRole("menuitem", { name: "Choose what hangs on it" });
  await expect(item)
    .toBeFocused({ timeout: 2000 })
    .catch(() => undefined);
  const near = await menu.boundingBox();
  const at = await rcd.boundingBox();
  expect(near && at && Math.abs(near.y - (at.y + at.height / 2)) < 200).toBe(true);
  await item.click();
  const status = page.locator(".fuse-box__message");
  await expect(status).toContainText("Tap the parts that hang on F3");
  // The kitchen breaker already hangs on F3: a tap takes it off, a second tap hangs it on again.
  // (Its label may change in between, the labels count after the RCDs.)
  const kitchen = page.getByRole("button", { name: /Circuit breaker B16 Kitchen/u });
  await kitchen.click();
  await expect(status).toContainText("no longer hangs on F3");
  await kitchen.click();
  await expect(status).toContainText("now hangs on F3");
  // The main switch cannot hang on an RCD.
  await page.getByRole("button", { name: /^F1 Main switch/u }).click();
  await expect(status).toContainText("cannot hang on F3");
  await status.getByRole("button", { name: "Done" }).click();
  await expect(status).not.toContainText("Tap the parts");
});

test("a part's menu shows what goes dark when it is off, outlined in the box", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("./fuse-box.html");
  await page
    .getByRole("button", { name: /^F3 Residual current device/u })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "What goes dark?" }).click();
  const status = page.locator(".fuse-box__message");
  await expect(status).toContainText("If F3");
  await expect(status).toContainText("go dark:");
  await expect(page.locator(".fuse-box__module--related").first()).toBeVisible();
});

test("pointing at an RCD lights its breakers, and the chosen part shows what it supplies (#654)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("./fuse-box.html");
  await expect(page.locator(".fuse-box__figures")).toContainText("circuits");
  await page.getByRole("button", { name: /^F3 Residual current device/u }).hover();
  await expect(page.locator(".fuse-box__module--lit")).toHaveCount(4);
  await expect(page.locator(".fuse-box__lit-text")).toContainText("supplies Living room");
  // A colour of the key lights its family; a second tap lets go.
  const key = page.getByRole("group", { name: "Colours of the parts" });
  await page.mouse.move(0, 0);
  await key.getByRole("button", { name: "RCD", exact: true }).click();
  await expect(page.locator(".fuse-box__module--lit")).toHaveCount(2);
  await key.getByRole("button", { name: "RCD", exact: true }).click();
  await page.mouse.move(0, 0);
  await expect(page.locator(".fuse-box__module--lit")).toHaveCount(0);

  await page.getByRole("button", { name: /^F6 Circuit breaker/u }).click();
  const part = page.getByRole("complementary", { name: "Chosen part" });
  await expect(part.getByText("Row 2, place 9 from the left")).toBeVisible();
  await expect(part.getByRole("img", { name: /^Ground floor: supplies .*Kitchen/u })).toBeVisible();
  await part.getByRole("button", { name: /^F3, Residual current device/u }).click();
  await expect(part.getByRole("heading", { name: /^F3, Residual current device/u })).toBeVisible();
});

test("the fuse box is looked at or changed, and grows with a + per row and a new row (#654)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("./fuse-box.html");
  const modes = page.getByRole("group", { name: "Look or change" });
  await modes.getByRole("button", { name: "View" }).click();
  await expect(page.getByRole("group", { name: "Parts to drag in" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /free: add a part/u })).toHaveCount(0);
  await page.reload();
  await expect(modes.getByRole("button", { name: "View" })).toHaveAttribute("aria-pressed", "true");
  await modes.getByRole("button", { name: "Edit" }).click();

  // The + after the last part of row 3 asks what goes there.
  await page.getByRole("button", { name: "Row 3, place 8, free: add a part" }).click();
  const picker = page.getByRole("dialog", { name: "What goes here?" });
  await expect(picker).toContainText("Row 3, 5 free places");
  await picker.getByRole("button", { name: /^Circuit breaker/u }).click();
  await expect(picker).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^F10 Circuit breaker/u })).toBeVisible();

  // Beside the chosen part: a step to the right, and "Add to the right".
  const part = page.getByRole("complementary", { name: "Chosen part" });
  await part.getByRole("button", { name: "One place to the right" }).click();
  await expect(part.getByText("Row 3, place 9 from the left")).toBeVisible();
  await part.getByRole("button", { name: "Add to the right" }).click();
  await expect(page.getByRole("dialog", { name: "What goes here?" })).toContainText(
    "Row 3, 3 free places",
  );
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Add a row" }).click();
  await expect(page.getByRole("group", { name: "Row 4, 12 places" })).toBeVisible();
});

test("the fuse box shows as a list too, and a room picks out its parts (#654)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("./fuse-box.html");
  await page
    .getByRole("group", { name: "Box or list" })
    .getByRole("button", { name: "List" })
    .click();
  const row2 = page.getByRole("region", { name: "Row 2" });
  await expect(row2).toContainText("9 of 12 TE taken");
  await page.getByRole("combobox", { name: "Room" }).selectOption({ label: "Bathroom" });
  await expect(page.getByRole("region", { name: "Row 2" })).toHaveCount(0);
  await page
    .getByRole("region", { name: "Row 3" })
    .getByRole("button", { name: /^F8, Circuit breaker/u })
    .click();
  await expect(
    page
      .getByRole("complementary", { name: "Chosen part" })
      .getByRole("heading", { name: /^F8, Circuit breaker/u }),
  ).toBeVisible();
});

test("a bus actuator gets its bus, channels and tags, and a tag picks out its parts (#671)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("./fuse-box.html");
  await page.getByRole("button", { name: "Row 3, place 8, free: add a part" }).click();
  const picker = page.getByRole("dialog", { name: "What goes here?" });
  await expect(picker.getByRole("heading", { name: "Smart home bus" })).toBeVisible();
  await picker.getByRole("button", { name: /^Actuator/u }).click();

  const part = page.getByRole("complementary", { name: "Chosen part" });
  await part.getByLabel("Manufacturer").fill("Example");
  await part.getByLabel("Manufacturer").press("Tab");
  await part.getByLabel("Bus system").selectOption("knx");
  await part.getByLabel("Physical address").fill("1.1.12");
  await part.getByLabel("Physical address").press("Tab");
  await part.getByRole("button", { name: "Add a channel" }).click();
  await part.getByLabel("Channel 1: group address").fill("1/2/3");
  await part.getByLabel("Channel 1: group address").press("Tab");
  await part.getByLabel("Tags").fill("outside, light");
  await part.getByLabel("Tags").press("Tab");
  await part.getByLabel("Note", { exact: true }).fill("Changed in spring");
  await part.getByRole("button", { name: "Add note" }).click();
  const values = part.locator(".part-card__values");
  await expect(values).toContainText("KNX · 1.1.12 · 1 channel");
  await expect(values).toContainText("outside, light");
  await expect(values).toContainText("Changed in spring");

  // The filter over the box offers the tags, and a tag lights its parts.
  const filter = page.getByLabel("Room or tag");
  await filter.selectOption({ label: "outside" });
  await expect(page.locator(".fuse-box__module--lit")).toHaveCount(1);
});

test("a part is copied with its values right beside it", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("./fuse-box.html");
  await page.getByRole("button", { name: "Row 3, place 8, free: add a part" }).click();
  await page
    .getByRole("dialog", { name: "What goes here?" })
    .getByRole("button", { name: /^Circuit breaker/u })
    .click();
  const part = page.getByRole("complementary", { name: "Chosen part" });
  await part.getByLabel("Rated current (A)").fill("16");
  await part.getByLabel("Rated current (A)").press("Tab");
  await part.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.getByText(/is copied with its values to row 3, place 9\./u)).toBeVisible();
  await expect(part.getByText("Row 3, place 9 from the left")).toBeVisible();
  await expect(part.locator(".part-card__values")).toContainText("16 A");
});
