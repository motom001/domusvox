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

  test("measures a room: a sketch with tappable measures, typed or from a laser (#270)", async ({
    page,
  }) => {
    // A laser meter that answers 4.5 m, as a Bosch meter does over Web Bluetooth.
    await page.addInitScript(() => {
      const characteristic = new EventTarget() as EventTarget & Record<string, unknown>;
      const reading = () => {
        const bytes = new DataView(new ArrayBuffer(11));
        [0xc0, 0x55, 0x10, 0x04].forEach((b, i) => {
          bytes.setUint8(i, b);
        });
        bytes.setFloat32(7, 4.5, true);
        characteristic.value = bytes;
        characteristic.dispatchEvent(new Event("characteristicvaluechanged"));
      };
      Object.assign(characteristic, {
        properties: { writeWithoutResponse: true },
        startNotifications: () => Promise.resolve(),
        writeValue: () => Promise.resolve(),
        writeValueWithoutResponse: (data: Uint8Array) => {
          if (data[1] === 0x40) setTimeout(reading, 10);
          return Promise.resolve();
        },
      });
      const device = Object.assign(new EventTarget(), {
        name: "UD 50C test",
        gatt: {
          connect: () =>
            Promise.resolve({
              getPrimaryService: () =>
                Promise.resolve({ getCharacteristic: () => Promise.resolve(characteristic) }),
              disconnect: () => undefined,
            }),
        },
      });
      Object.defineProperty(navigator, "bluetooth", {
        value: { requestDevice: () => Promise.resolve(device) },
      });
    });
    await page.goto("./plan-walk.html");
    await page.getByRole("button", { name: "Start the walk" }).click();
    await page.getByRole("button", { name: "Hallway" }).click();
    await page.getByLabel("In metres").fill("2");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("In metres").fill("5");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "Left" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "That's all for this floor" }).click();
    // Later, with the house kept in this browser.
    await page.reload();

    await page.getByRole("button", { name: "Measure rooms" }).click();
    await page.getByRole("button", { name: "Hallway" }).click();
    await expect(page.getByRole("heading", { name: "Hallway: tap a measure" })).toBeFocused();
    await expect(
      page.getByRole("group", { name: "Sketch of Hallway with its measures" }),
    ).toBeVisible();
    await expectNoA11yViolations(page);

    // Typed: the wall to the north, from wall surface to wall surface.
    const north = page.getByRole("button", { name: /^Wall to the north, length/ }).last();
    await expect(north).toContainText("1.88 m");
    await north.click();
    await page.getByRole("textbox", { name: "Wall to the north, length" }).fill("2.2");
    await page.getByRole("button", { name: "Take it" }).click();
    await expect(
      page.getByRole("button", { name: /^Wall to the north, length/ }).last(),
    ).toContainText("2.20 m");
    // The next measure opens by itself.
    await expect(page.getByRole("textbox")).toBeFocused();

    // From the laser: it fills the open measure.
    // It carries the laserlog mark, as in laserlog (#291).
    await expect(
      page
        .getByRole("button", { name: "Connect laser meter" })
        .locator('img[src$="laserlog-mark.svg"]'),
    ).toBeVisible();
    await page.getByRole("button", { name: "Connect laser meter" }).click();
    await expect(page.getByText("UD 50C test is connected.")).toBeVisible();
    await page.getByRole("button", { name: "Measure with the laser" }).click();
    await expect(page.getByRole("textbox")).toHaveValue("4.50");
    await page.getByRole("button", { name: "Take it" }).click();
    await expect(page.getByRole("button", { name: /4\.50 m$/ }).last()).toBeVisible();

    // Undo takes the last measure back.
    await page.getByRole("button", { name: "Back one step" }).click();
    await expect(page.getByRole("button", { name: /4\.50 m$/ })).toHaveCount(0);
    await expectNoA11yViolations(page);
  });
});
