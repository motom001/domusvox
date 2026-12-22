import { expect, test } from "@playwright/test";

// From the fuse box to its place in the floor plan, and back (Thomas, December 2026).
test.describe("Equipment and the floor plan", () => {
  test.use({ locale: "en-GB" });

  test.beforeEach(async ({ page }) => {
    // Stands in for openPlan3D: shows what it was asked to show and the links it got,
    // and taps the first link like a person would.
    const fake = `<!doctype html><title>openPlan3D</title><output></output>
      <button type="button" id="tap">Tap link</button><script>
      let links = [], shown = "";
      const say = () => document.querySelector("output").textContent =
        "show=" + shown + " | " + links.map((l) => l.element + "=" + l.label).join(", ");
      addEventListener("message", (e) => {
        if (e.data?.kind === "x-domusvox-links") { links = e.data.links; say(); }
        if (e.data?.kind === "x-domusvox-show") { shown = e.data.id; say(); }
      });
      document.getElementById("tap").onclick = () => parent.postMessage(
        { type: "openplan3d", version: 1, kind: "x-domusvox-open", id: links[0].id, element: links[0].element },
        location.origin);
      parent.postMessage({ type: "openplan3d", version: 1, kind: "ready" }, location.origin);
    </script>`;
    await page.route("**/plan/editor?embed=1", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "x-sveltekit-page": "true" },
        body: fake,
      }),
    );
    await page.addInitScript(() => {
      const house = {
        schema: "domusvox.house/0.1",
        building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
        apartment: {
          rooms: [
            {
              id: "hall",
              floorId: "ground",
              name: "Hallway",
              use: "hallway",
              area: { x: 0, y: 0, width: 4, depth: 3 },
            },
          ],
          walls: [],
          furniture: [
            {
              id: "box-1",
              roomId: "hall",
              category: "fuseBox",
              element: "building_services:fuse_box",
              footprint: [
                { x: 1, y: 0 },
                { x: 1.4, y: 0 },
                { x: 1.4, y: 0.15 },
                { x: 1, y: 0.15 },
              ],
              height: 0.6,
            },
          ],
        },
        household: { devices: [] },
        electrical: {
          boards: [
            {
              id: "hall-board",
              name: "Hallway board",
              roomId: "hall",
              attachedTo: "box-1",
              rows: [{ modules: 12 }],
              labels: { scheme: "continuous" },
            },
          ],
          modules: [],
          circuits: [],
        },
      };
      if (!localStorage.getItem("domusvox.setup"))
        localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
  });

  test("the fuse box shows its place in the plan, and the plan leads back to it", async ({
    page,
  }) => {
    await page.goto("./fuse-box.html");
    const show = page.getByRole("link", { name: "Show in the floor plan" });
    await expect(show).toHaveAttribute("href", "./plan-editor.html?show=box-1");
    await show.click();

    // The editor is asked to show the drawn box by its own id, and offers the way back on it.
    const editor = page.frameLocator("iframe");
    await expect(editor.locator("output")).toHaveText(/^show=(\S+) \| \1=Fuse box: Hallway board$/);
    await expect(editor.locator("output")).not.toHaveText(/show=box-1 /);
    // Asked once: the address no longer says so.
    await expect(page).toHaveURL(/plan-editor\.html$/);

    await editor.getByRole("button", { name: "Tap link" }).click();
    await expect(page).toHaveURL(/fuse-box\.html\?board=hall-board$/);
    await expect(page.getByRole("heading", { name: "Hallway board" })).toBeVisible();
  });
});
