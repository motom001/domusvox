import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };

// The sample house: a router and a switch in the laundry (#468).
test.beforeEach(async ({ page }) => {
  const house = Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"));
  await page.addInitScript((h) => {
    if (localStorage.getItem("domusvox.homes") !== null) return;
    localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house: h }));
  }, house);
});

test.describe("Network in the Workbench (#467)", () => {
  test.use({ locale: "en-GB" });

  test("shows coverage per room and compares a trial access point", async ({ page }) => {
    await page.goto("./network.html");
    await expect(page.getByRole("heading", { level: 1, name: "Network" })).toBeVisible();
    await expect(page.getByText("A rough estimate", { exact: false })).toBeVisible();
    const living = page.locator(".network__room", { hasText: "Living room" });
    await expect(living).toContainText("weak");

    await page.getByRole("button", { name: "Try a second access point" }).click();
    const plan = page.getByRole("img", { name: /Floor plan with network boxes/ });
    const box = await plan.boundingBox();
    if (!box) throw new Error("no plan");
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await expect(living).toContainText("weak → good");

    await page.getByRole("button", { name: "Keep it as a new access point" }).click();
    await expect(page.getByText("The access point is now part of your network.")).toBeVisible();
    await expect(
      page.locator(".network__device-row", { hasText: "New access point" }),
    ).toBeVisible();

    // Check a place for a tablet (#472): Wi-Fi and the next socket, nothing saved.
    await page.getByRole("button", { name: "Check a place" }).click();
    await page.mouse.click(box.x + box.width * 0.08, box.y + box.height * 0.12);
    await expect(page.locator(".network__check")).toContainText("In Living room:");
    await expect(page.locator(".network__check")).toContainText(
      "No socket drawn on this floor yet.",
    );
    await page.getByRole("button", { name: "Stop checking" }).click();

    // DECT (#531): turn it on at the router, see its range, hang a phone on it.
    const router = page.locator(".network__device-row", { hasText: "Router" }).first();
    await router.getByRole("checkbox", { name: "DECT" }).check();
    await expect(router).toContainText("Handsets: 0 of 6");
    await page.getByRole("button", { name: "DECT", exact: true }).click();
    await expect(living).toContainText("good");
    await page.getByLabel("New box:").selectOption("phone");
    await page.getByRole("button", { name: "Add" }).click();
    const phone = page.locator(".network__device-row", { hasText: "Phone" }).last();
    await phone.getByLabel("Base").selectOption({ index: 1 });
    await expect(router).toContainText("Handsets: 1 of 6");

    await page.getByRole("button", { name: "Off" }).click();
    await expect(page.getByText("Choose 2.4 GHz, 5 GHz or DECT")).toBeVisible();

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
  });
});
