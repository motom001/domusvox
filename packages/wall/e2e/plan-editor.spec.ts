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
  // These tests use every tool; the simple view has its own test below.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("domusvox.editor.more", "1");
    });
  });

  test("starts from the rooms, draws a wall by finger and undoes it", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await expect(
      page.getByRole("heading", { level: 1, name: "Edit the floor plan" }),
    ).toBeVisible();
    await expect(page.getByText("This is the example house.")).toBeVisible();
    await page.getByRole("button", { name: "Walls around the rooms" }).click();
    const heading = page.getByRole("heading", { level: 2, name: /walls?$/ });
    await expect(heading).toHaveText(/\d+ walls/);
    const before = Number((await heading.textContent())?.split(" ")[0]);
    await expectNoA11yViolations(page);

    // Drag across the plan with the wall tool.
    await page.getByRole("button", { name: "Draw walls" }).click();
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

  test("warns that changes to the example are lost and keeps them as the own house", async ({
    page,
  }) => {
    await page.goto("./plan-editor.html");
    await page.getByRole("button", { name: "Walls around the rooms" }).click();
    const first = page.locator(".editor__list button").first();
    await first.click();
    await first.press("ArrowDown");
    await expect(page.getByText("You changed the example house.")).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByRole("button", { name: "Keep as my house" }).click();
    await expect(page.getByText("Every change is saved in this browser right away.")).toBeVisible();
    // Opened again, the editor shows the kept house, not the example.
    await page.reload();
    await expect(page.getByText("Every change is saved in this browser right away.")).toBeVisible();
    await expect(page.getByText("This is the example house.")).toHaveCount(0);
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
    // Wall 2 is the one between living room and kitchen; their door sits at its south end.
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
      page.getByRole("heading", { name: "1 door or window in this wall" }),
    ).toBeVisible();
  });

  test("finds the rooms the walls close in and names a new one (#142)", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await page.getByRole("button", { name: "Walls around the rooms" }).click();
    await page.getByRole("button", { name: "Find rooms from walls" }).click();
    const status = page.getByRole("status");
    await expect(status).toHaveText("5 rooms found, 0 of them new, 0 not closed in.");

    // A wall across the living room (0–6 m × 0–5 m) makes a sixth room.
    const toScreen = (x: number, y: number) =>
      page.locator("svg.editor__plan").evaluate(
        (svg: SVGSVGElement, [px, py]) => {
          const m = svg.getScreenCTM();
          if (!m) return { x: 0, y: 0 };
          const p = new DOMPoint(px, py).matrixTransform(m);
          return { x: p.x, y: p.y };
        },
        [x, y] as const,
      );
    await page.getByRole("button", { name: "Draw walls" }).click();
    const from = await toScreen(0, 2.5);
    const to = await toScreen(6, 2.5);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
    await page.getByRole("button", { name: "Find rooms from walls" }).click();
    await expect(status).toHaveText("6 rooms found, 1 of them new, 0 not closed in.");
    await expect(page.getByRole("heading", { name: "6 rooms" })).toBeVisible();
    await page.getByLabel("Name of room 6").fill("Reading corner");
    await page.getByLabel("Name of room 6").press("Tab");
    await expect(status).toHaveText("Room named Reading corner.");
    await expectNoA11yViolations(page);
  });

  test("adds walls by numbers, one after the other, without pointing (#144)", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await page.getByRole("button", { name: "Walls around the rooms" }).click();
    await page.getByText("Add a wall by numbers").click();
    const from = page.getByRole("combobox", { name: /^From/ });
    await from.selectOption({ label: "Corner 1: 0 m east, 0 m south of the top left" });
    await page.getByLabel("Direction").selectOption({ label: "Towards north" });
    const numbers = page.locator(".editor__numbers");
    await numbers.getByLabel("Length in metres").fill("2,5");
    await numbers.getByRole("button", { name: "Add wall" }).press("Enter");
    // A wall out to the north, e.g. for a porch, then one to the east.
    await expect(page.getByRole("status")).toHaveText("Wall added, 2.5 m.");
    await expect(from.locator("option:checked")).toHaveText(/: 0 m east, 0 m south/);
    await page.getByLabel("Direction").selectOption({ label: "Towards east" });
    await numbers.getByLabel("Length in metres").fill("6");
    await numbers.getByRole("button", { name: "Add wall" }).click();
    await expect(page.getByRole("status")).toHaveText("Wall added, 6 m.");
    await expect(from.locator("option:checked")).toHaveText(/: 6 m east, 0 m south/);
    await expectNoA11yViolations(page);
  });

  test("shows loose wall ends, closes gaps and removes rooms (#155, #156)", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await page.getByRole("button", { name: "Walls around the rooms" }).click();
    const status = page.getByRole("status");

    // A wall from the west wall that stops 20 cm short of the kitchen wall.
    await page.getByText("Add a wall by numbers").click();
    await page
      .getByRole("combobox", { name: /^From/ })
      .selectOption({ label: "Corner 1: 0 m east, 0 m south of the top left" });
    await page.getByLabel("Direction").selectOption({ label: "Towards south" });
    const numbers = page.locator(".editor__numbers");
    await numbers.getByLabel("Length in metres").fill("2");
    await numbers.getByRole("button", { name: "Add wall" }).click();
    await expect(status).toHaveText("Wall added, 2 m.");
    await page.getByLabel("Direction").selectOption({ label: "Towards east" });
    await numbers.getByLabel("Length in metres").fill("5,8");
    await numbers.getByRole("button", { name: "Add wall" }).click();
    await expect(page.getByText(/^1 wall end meets no other wall/)).toBeVisible();
    await page.getByText("Where are the gaps?").click();
    await expect(
      page.getByText(/Gap 1: end of Wall \d+, 5\.8 m, west to east, 0\.2 m from the next wall/),
    ).toBeVisible();
    await expect(page.locator(".editor__gap")).toHaveCount(1);

    await page.getByRole("button", { name: "Close gaps" }).click();
    await expect(status).toHaveText("1 gaps closed, 0 passages added, 0 wall ends still open.");
    await expect(page.locator(".editor__gap")).toHaveCount(0);
    await page.getByRole("button", { name: "Find rooms from walls" }).click();
    await expect(status).toHaveText("6 rooms found, 1 of them new, 0 not closed in.");

    await page.getByRole("button", { name: "Remove room Kitchen" }).click();
    await expect(status).toHaveText(
      "Kitchen still has 3 devices. Move them to another room first.",
    );
    // The new wall cut the living room: the speaker, shutter and window sensor
    // standing north of it are in the new room now.
    await page.getByRole("button", { name: "Remove room Room 6" }).click();
    await expect(status).toHaveText("Room 6 still has 3 devices. Move them to another room first.");
    await expect(page.getByRole("heading", { name: "6 rooms" })).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("speaks German", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await page.locator("summary", { hasText: "Display" }).click();
    await page.getByRole("button", { name: "Deutsch" }).click();
    // Close the Display menu, as a person would, so it covers nothing below.
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("heading", { level: 1, name: "Grundriss bearbeiten" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Wände zeichnen" })).toBeVisible();
  });
  test("shows wall lengths and zooms in and out", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await page.getByRole("button", { name: "Walls around the rooms" }).click();
    const lengths = page.locator(".editor__length");
    await expect(lengths.first()).toHaveText(/^[\d.]+$/);
    await page.getByRole("button", { name: "Lengths" }).click();
    await expect(lengths).toHaveCount(0);
    await page.getByRole("button", { name: "Lengths" }).click();
    await expect(lengths.first()).toBeVisible();

    const plan = page.getByRole("img", { name: /Floor plan of/ });
    const before = await plan.getAttribute("viewBox");
    const showAll = page.getByRole("button", { name: "Show all" });
    await expect(showAll).toBeDisabled();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect(plan).not.toHaveAttribute("viewBox", before ?? "");
    await expect(showAll).toBeEnabled();
    await expectNoA11yViolations(page);
    await showAll.click();
    await expect(plan).toHaveAttribute("viewBox", before ?? "");
  });

  test("opens the properties of a wall and a window right where they are", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await page.getByRole("button", { name: "Walls around the rooms" }).click();
    // Near one end of the wall: the demo house's windows sit in the middle of some walls.
    const nearEnd = async (n: number) => {
      const wall = page.locator("[data-wall]").nth(n);
      const size = await wall.boundingBox();
      const x =
        size && size.width > size.height ? Math.min(12, size.width / 2) : (size?.width ?? 0) / 2;
      const y =
        size && size.width > size.height ? size.height / 2 : Math.min(12, (size?.height ?? 0) / 2);
      await wall.click({ button: "right", force: true, position: { x, y } });
    };
    await nearEnd(0);
    const box = page.getByRole("dialog");
    await expect(box.getByRole("heading", { name: /^Wall 1/ })).toBeVisible();
    await expect(box.getByLabel("Length in metres")).toBeFocused();
    await box.getByLabel("Thickness in metres").fill("0,36");
    await box.getByLabel("Height in metres").fill("2,6");
    await box.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByRole("status")).toHaveText("Changes applied.");
    await expectNoA11yViolations(page);
    await page.keyboard.press("Escape");
    await expect(box).toBeHidden();

    // A door put in from the box opens its own properties.
    await nearEnd(1);
    await box.getByRole("button", { name: "Add a door" }).click();
    await expect(box.getByRole("heading", { name: /^Door/ })).toBeVisible();
    await box.getByLabel("Kind").selectOption({ label: "Window" });
    await expect(box.getByLabel("Sill height in metres")).toBeVisible();
    await box.getByLabel("Sill height in metres").fill("0,9");
    await box.getByRole("button", { name: "Apply" }).click();
    await expect(box.getByRole("heading", { name: /^Window/ })).toBeVisible();
    await box.getByRole("button", { name: "Delete window" }).click();
    await expect(box).toBeHidden();
    await expect(page.getByRole("status")).toContainText(/deleted/i);
  });

  test("adds a room of a typical size by a tap and changes it as a whole (#179, #180)", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const house = {
        schema: "domusvox.house/0.1",
        building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
        apartment: { rooms: [], walls: [] },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.goto("./plan-editor.html");
    const plan = page.getByRole("img", { name: /Floor plan of/ });
    const toScreen = (x: number, y: number) =>
      plan.evaluate(
        (svg, [px, py]) => {
          const m = (svg as SVGSVGElement).getScreenCTM();
          if (!m) throw new Error("No matrix");
          const p = new DOMPoint(px, py).matrixTransform(m);
          return { x: p.x, y: p.y };
        },
        [x, y] as const,
      );
    const status = page.getByRole("status");

    // One tap on the empty plan: a living room of a typical size, chosen at once.
    const tap = await toScreen(5, 4);
    await page.mouse.click(tap.x, tap.y);
    await expect(status).toHaveText(
      "Living room added with a typical size, 5 × 4 m. Drag its sides to fit it.",
    );
    await expect(page.locator(".editor__edge")).toHaveCount(4);

    // Drag its east handle one metre further east.
    const box = await page.locator('[data-edge="east"]').boundingBox();
    if (!box) throw new Error("No handle");
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const one = (await toScreen(1, 0)).x - (await toScreen(0, 0)).x;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + one, from.y, { steps: 6 });
    await page.mouse.up();
    await expect(status).toHaveText("Living room is now 6 × 4 m.");
    await page.keyboard.press("Control+z");
    await expect(status).toHaveText("Undone.");

    // The same by numbers, from the room list.
    await page.getByRole("button", { name: "Size and place of Living room" }).click();
    const box2 = page.getByRole("dialog");
    await box2.getByLabel("Width to the east, in metres").fill("4,5");
    await box2.getByRole("button", { name: "Apply" }).click();
    await expect(status).toHaveText("Living room is now 4.5 × 4 m.");
    await box2.getByRole("button", { name: "10 cm south" }).click();
    await expect(status).toHaveText("Living room moved 0.1 m to the south.");
    await expectNoA11yViolations(page);
  });

  test("offers the floor to laserlog in a link, with the way back (#296)", async ({ page }) => {
    await page.goto("./plan-editor.html");
    const link = page.getByRole("link", { name: /with laserlog$/ });
    await expect(link).toHaveAttribute("href", /^https:\/\/app\.laserlog\.de\/#\/domusvox\/v1\//);
    await expect(link).toHaveAttribute("target", "_blank");
    const href = (await link.getAttribute("href")) ?? "";
    const trip = await page.evaluate(async (text) => {
      const payload = text.split("#/domusvox/v1/")[1] ?? "";
      const plain = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
      const bytes = Uint8Array.from(plain, (c) => c.charCodeAt(0));
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return JSON.parse(await new Response(stream).text()) as {
        domusvoxRoundTrip: number;
        returnTo: string;
        rooms: { id: string }[];
        plan: { objects: unknown[] };
      };
    }, href);
    expect(trip.domusvoxRoundTrip).toBe(1);
    expect(trip.returnTo).toMatch(/\/plan-editor\.html$/);
    expect(trip.rooms.length).toBeGreaterThan(0);
    expect(trip.plan.objects).toEqual([]);
  });

  test("takes a floor measured in laserlog over, says what changes, and undoes it (#297)", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      const wall = (id: string, x1: number, y1: number, x2: number, y2: number) => ({
        id,
        floorId: "ground",
        roomIds: ["kitchen"],
        start: { x: x1, y: y1 },
        end: { x: x2, y: y2 },
        thickness: 0.12,
      });
      const house = {
        schema: "domusvox.house/0.1",
        building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
        apartment: {
          rooms: [
            {
              id: "kitchen",
              floorId: "ground",
              name: "Kitchen",
              area: { x: 0, y: 0, width: 4, depth: 3 },
            },
          ],
          walls: [
            wall("n", 0, 0, 4, 0),
            wall("e", 4, 0, 4, 3),
            wall("s", 4, 3, 0, 3),
            wall("w", 0, 3, 0, 0),
          ],
          openings: [],
        },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.goto("./plan-editor.html");
    const out = page.getByRole("link", { name: /with laserlog$/ });
    await expect(out).toHaveAttribute("href", /#\/domusvox\/v1\//);
    // What laserlog would send back: the same floor, measured 2.48 m high.
    const back = await page.evaluate(
      async (href) => {
        const payload = href.split("#/domusvox/v1/")[1] ?? "";
        const plain = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
        const inflate = new Blob([Uint8Array.from(plain, (c) => c.charCodeAt(0))])
          .stream()
          .pipeThrough(new DecompressionStream("deflate-raw"));
        const trip = JSON.parse(await new Response(inflate).text()) as {
          returnTo: string;
          plan: { walls: { dimensions: number[] }[] };
        };
        for (const w of trip.plan.walls) w.dimensions[1] = 2.48;
        const deflate = new Blob([JSON.stringify(trip)])
          .stream()
          .pipeThrough(new CompressionStream("deflate-raw"));
        const bytes = new Uint8Array(await new Response(deflate).arrayBuffer());
        const text = btoa(String.fromCharCode(...bytes))
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, "");
        return `${trip.returnTo}#/laserlog/v1/${text}`;
      },
      (await out.getAttribute("href")) ?? "",
    );
    await page.goto(back);
    const section = page.getByRole("region", { name: "Ground floor measured in laserlog" });
    await expect(section).toContainText("Room height: 2.50 → 2.48 m");
    expect(page.url()).not.toContain("laserlog/v1");
    await expectNoA11yViolations(page);
    await section.getByRole("button", { name: "Take over" }).click();
    await expect(section).toHaveCount(0);
    await expect(
      page.getByRole("status").filter({ hasText: "taken over from laserlog" }),
    ).toHaveCount(1);
    const height = () =>
      page.evaluate(() => {
        const state = JSON.parse(localStorage.getItem("domusvox.setup.home") ?? "{}") as {
          house?: { apartment: { walls: { height?: number }[] } };
        };
        return state.house?.apartment.walls[0]?.height;
      });
    await expect.poll(height).toBe(2.48);
    await page.keyboard.press("Control+z");
    await expect.poll(height).toBeUndefined();
  });

  test("hands the plan to openPlan3D in the link and takes it back (#187)", async ({
    page,
    context,
  }) => {
    // openPlan3D itself is not reached in the test: an empty page stands in for it.
    await context.route("https://motom001.github.io/openPlan3D/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>openPlan3D</title>" }),
    );
    await page.goto("./plan-editor.html");
    await page.getByRole("button", { name: "Walls around the rooms" }).click();
    const [tab] = await Promise.all([
      context.waitForEvent("page"),
      page.getByRole("button", { name: "Open in openPlan3D" }).click(),
    ]);
    await tab.waitForURL(/^https:\/\/motom001\.github\.io\/openPlan3D\/#\/import\/v1\//);
    const status = page.getByRole("status");
    await expect(status).toHaveText("The plan is open in openPlan3D in a new tab.");

    // What openPlan3D would save: the same plan, read from the link.
    const plan = await page.evaluate(async (link) => {
      const payload = link.split("#/import/v1/")[1] ?? "";
      const bytes = Uint8Array.from(atob(payload.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
        c.charCodeAt(0),
      );
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return await new Response(stream).text();
    }, tab.url());
    expect(JSON.parse(plan)).toMatchObject({ openplanHandoffVersion: 1 });
    await page.getByLabel("Bring back from openPlan3D").setInputFiles({
      name: "Example-openplan3d.json",
      mimeType: "application/json",
      buffer: Buffer.from(plan),
    });
    await expect(status).toContainText("Plan from openPlan3D taken in:");
    // 16 walls drawn around the rooms of this floor, 16 more along the rooms of the
    // upper floor, which has none yet.
    await expect(status).toContainText("32 walls");
    await page.getByLabel("Bring back from openPlan3D").setInputFiles({
      name: "other.json",
      mimeType: "application/json",
      buffer: Buffer.from("{}"),
    });
    await expect(page.getByRole("alert")).toHaveText(
      "This file is not a floor plan from openPlan3D, or it uses a newer format.",
    );
  });

  test("opens openPlan3D in the work area and takes every save over (#187)", async ({ page }) => {
    // Stands in for openPlan3D under /plan/ (embed v1): says it is ready; on "load" it answers
    // "loaded" (with the project a plan became), and the button saves an edit as "changed".
    const fake = `<!doctype html><title>openPlan3D</title><button>Save an edit</button><output></output><script>
      let revision = 0;
      addEventListener("message", (e) => {
        if (e.data?.kind !== "load") return;
        const plan = e.data.project ?? e.data.plan;
        document.querySelector("output").textContent = "walls=" + (plan.walls?.length ?? 0);
        revision = 0;
        parent.postMessage({ type: "openplan3d", version: 1, kind: "loaded",
          ...(e.data.plan ? { "x-domusvox-project": plan } : {}) }, location.origin);
        document.querySelector("button").onclick = () => parent.postMessage({ type: "openplan3d",
          version: 1, kind: "changed", revision: ++revision, project: { ...plan, edited: true } }, location.origin);
      });
      parent.postMessage({ type: "openplan3d", version: 1, kind: "ready" }, location.origin);
    </script>`;
    await page.route("**/plan/editor?embed=1", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "x-sveltekit-page": "true" },
        body: fake,
      }),
    );
    // The floor plan is one editor (#356): openPlan3D opens at once, and the demo house's
    // rooms get their walls first, so they show there.
    await page.goto("./plan-editor.html");
    const editor = page.getByRole("region", { name: "Floor plan", exact: true });
    await expect(editor).toBeVisible();
    await expect(
      editor.getByRole("link", { name: "Floor plan from a phone scan (LiDAR)" }),
    ).toBeVisible();
    // The laser meter in openPlan3D needs Web Bluetooth inside the frame (#249).
    await expect(editor.locator("iframe")).toHaveAttribute("allow", "bluetooth");
    // The header and the views stay in sight.
    await expect(page.locator(".appbar")).toBeInViewport();
    await page.frameLocator("iframe").getByRole("button", { name: "Save an edit" }).click();
    // Everything is saved as it changes: no Done, and no second editor to switch to.
    await expect(page.getByRole("link", { name: "Done" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Simple editor" })).toHaveCount(0);
    // Both floors of the demo house got their walls before openPlan3D opened.
    await expect(page.frameLocator("iframe").locator("output")).toHaveText("walls=32");
  });

  test("checks the floor plan on request and keeps what is meant so (#752)", async ({ page }) => {
    await page.route("**/plan/editor?embed=1", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "x-sveltekit-page": "true" },
        body: "<!doctype html><title>openPlan3D</title><p>Editor</p>",
      }),
    );
    // A hallway with the front door and a store room without a door; upstairs a balcony
    // with nothing under it.
    await page.addInitScript(() => {
      const room = (
        id: string,
        floorId: string,
        name: string,
        x: number,
        y: number,
        w: number,
        d: number,
        use?: string,
      ) => ({
        id,
        floorId,
        name,
        area: { x, y, width: w, depth: d },
        ...(use ? { use } : {}),
      });
      const house = {
        schema: "domusvox.house/0.1",
        building: {
          name: "Test",
          floors: [
            { id: "ground", level: 0, name: "Ground floor" },
            { id: "upper", level: 1, name: "Upper floor" },
          ],
          // The stair up to the landing, so the upper floor leads outside (#788).
          stairs: [
            {
              id: "stair",
              floorId: "ground",
              toFloorId: "upper",
              foot: { x: 1, y: 2.7 },
              head: { x: 3, y: 2.7 },
              run: 3,
            },
          ],
        },
        apartment: {
          rooms: [
            room("hall", "ground", "Hallway", 0, 2, 4, 1.5, "hallway"),
            room("store", "ground", "Store room", 0, 3.5, 4, 3),
            room("landing", "upper", "Landing", 0, 2, 4, 1.5, "hallway"),
            room("balcony", "upper", "Balcony", 0, 0, 4, 2),
          ],
          openings: [
            {
              id: "front",
              floorId: "ground",
              kind: "door",
              roomIds: ["hall"],
              start: { x: 0, y: 2.3 },
              end: { x: 0, y: 3.2 },
            },
            {
              id: "out",
              floorId: "upper",
              kind: "door",
              roomIds: ["landing", "balcony"],
              start: { x: 1, y: 2 },
              end: { x: 2, y: 2 },
            },
          ],
        },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.goto("./plan-editor.html");
    const editor = page.getByRole("region", { name: "Floor plan", exact: true });
    await expect(editor.getByText("2 things to look at")).toBeVisible();
    await editor.getByRole("button", { name: "Check the floor plan" }).click();
    const check = page.getByRole("complementary", { name: "Check the floor plan" });
    await expect(check.getByRole("listitem")).toHaveCount(2);
    // Errors first; a probable mistake cannot be waved through.
    const unreachable = check.getByRole("listitem").first();
    await expect(unreachable).toContainText("“Store room” cannot be reached through a door");
    await expect(unreachable.getByRole("button", { name: "Meant so" })).toHaveCount(0);
    // The balcony is meant: it moves down to the accepted ones and stays quiet at the top.
    const balcony = check.getByRole("listitem").filter({ hasText: "Balcony" });
    await expect(balcony).toContainText("Unusual · Upper floor");
    await balcony.getByRole("button", { name: "Meant so" }).click();
    const accepted = check.getByRole("region", { name: "Accepted as meant" });
    await expect(accepted.getByRole("listitem")).toHaveCount(1);
    await expect(editor.locator(".openplan__attention")).toHaveText("1 thing to look at");
    await expectNoA11yViolations(page);
    // Only this floor.
    await check.getByLabel("Floor").selectOption({ label: "Ground floor" });
    await expect(check.getByRole("list").first().getByRole("listitem")).toHaveCount(1);
    await expect(accepted).toHaveCount(0);
    await check.getByLabel("Floor").selectOption({ label: "All floors" });
    // Check again brings it back.
    await accepted.getByRole("button", { name: "Check again" }).click();
    await expect(editor.locator(".openplan__attention")).toHaveText("2 things to look at");
  });

  test("says what the check looked at and finds missing sockets (#780)", async ({ page }) => {
    await page.route("**/plan/editor?embed=1", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "x-sveltekit-page": "true" },
        body: "<!doctype html><title>openPlan3D</title><p>Editor</p>",
      }),
    );
    // A hallway and a living room, no socket anywhere, and a store room without a room type.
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
              area: { x: 0, y: 0, width: 4, depth: 1.5 },
            },
            {
              id: "living",
              floorId: "ground",
              name: "Living room",
              use: "living",
              area: { x: 0, y: 1.5, width: 4, depth: 4 },
            },
            {
              id: "store",
              floorId: "ground",
              name: "Store room",
              area: { x: 4, y: 0, width: 2, depth: 1.5 },
            },
          ],
          openings: [
            {
              id: "front",
              floorId: "ground",
              kind: "door",
              roomIds: ["hall"],
              start: { x: 1, y: 0 },
              end: { x: 2, y: 0 },
            },
            {
              id: "in",
              floorId: "ground",
              kind: "door",
              roomIds: ["hall", "living"],
              start: { x: 1, y: 1.5 },
              end: { x: 2, y: 1.5 },
            },
            {
              id: "side",
              floorId: "ground",
              kind: "door",
              roomIds: ["hall", "store"],
              start: { x: 4, y: 0.3 },
              end: { x: 4, y: 1.2 },
            },
          ],
        },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.goto("./plan-editor.html");
    const editor = page.getByRole("region", { name: "Floor plan", exact: true });
    await editor.getByRole("button", { name: "Check the floor plan" }).click();
    const check = page.getByRole("complementary", { name: "Check the floor plan" });
    // Nothing to do: the check says what it looked at, and what it could not judge.
    await expect(check.getByRole("status")).toContainText("Nothing to look at");
    await expect(check.getByText("3 rooms: reachable through a door")).toBeVisible();
    await expect(check.getByText("1 hallway: width and free passage")).toBeVisible();
    await expect(check.getByText("1 room has no room type")).toContainText("Store room");
    // With the socket check on, a house without any socket gets hints.
    await check.getByLabel("Also check sockets").check();
    await expect(check.getByRole("status")).toHaveText("2 things to look at");
    await expect(
      check.locator(".plancheck__list > li").filter({ hasText: "Living room" }),
    ).toContainText("has 0 sockets");
    await expectNoA11yViolations(page);
  });

  test("aligns outer walls drawn centred on the outline from the check (#780)", async ({
    page,
  }) => {
    await page.route("**/plan/editor?embed=1", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "x-sveltekit-page": "true" },
        body: "<!doctype html><title>openPlan3D</title><p>Editor</p>",
      }),
    );
    // An 8 m × 6 m house whose outer walls stand with their centre line on the outline.
    await page.addInitScript(() => {
      const outline = [
        { x: 0, y: 0 },
        { x: 8, y: 0 },
        { x: 8, y: 6 },
        { x: 0, y: 6 },
      ];
      const walls = outline.map((a, i) => ({
        id: `outer-${String(i)}`,
        floorId: "ground",
        roomIds: ["living"],
        start: a,
        end: outline[(i + 1) % 4],
        thickness: 0.3,
        locked: true,
      }));
      const house = {
        schema: "domusvox.house/0.1",
        building: {
          name: "Test",
          floors: [{ id: "ground", level: 0, name: "Ground floor" }],
          site: { outline, sources: [] },
        },
        apartment: {
          rooms: [
            {
              id: "living",
              floorId: "ground",
              name: "Living room",
              use: "living",
              area: { x: 0, y: 0, width: 8, depth: 6 },
            },
          ],
          walls,
          openings: [
            {
              id: "front",
              floorId: "ground",
              kind: "door",
              wallId: "outer-0",
              roomIds: ["living"],
              start: { x: 3, y: 0 },
              end: { x: 4, y: 0 },
            },
          ],
        },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.goto("./plan-editor.html");
    const editor = page.getByRole("region", { name: "Floor plan", exact: true });
    await editor.getByRole("button", { name: "Check the floor plan" }).click();
    const check = page.getByRole("complementary", { name: "Check the floor plan" });
    const finding = check
      .locator(".plancheck__list > li")
      .filter({ hasText: "outer walls do not stand with their outer face" });
    await expect(finding).toContainText("4 outer walls");
    await expect(finding.getByLabel("Thickness of the outer walls in cm")).toHaveValue("30");
    await expectNoA11yViolations(page);
    await finding.getByRole("button", { name: "Align" }).click();
    await expect(finding).toHaveCount(0);
  });

  test("puts a smoke alarm in a bedroom that has none (#758)", async ({ page }) => {
    await page.route("**/plan/editor?embed=1", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "x-sveltekit-page": "true" },
        body: "<!doctype html><title>openPlan3D</title><p>Editor</p>",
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
              area: { x: 0, y: 0, width: 4, depth: 1.5 },
            },
            {
              id: "bed",
              floorId: "ground",
              name: "Bedroom",
              use: "bedroom",
              area: { x: 0, y: 1.5, width: 4, depth: 3 },
            },
          ],
          openings: [
            {
              id: "front",
              floorId: "ground",
              kind: "door",
              roomIds: ["hall"],
              start: { x: 0, y: 0.3 },
              end: { x: 0, y: 1.2 },
            },
            {
              id: "d",
              floorId: "ground",
              kind: "door",
              roomIds: ["hall", "bed"],
              start: { x: 1, y: 1.5 },
              end: { x: 2, y: 1.5 },
            },
          ],
        },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.goto("./plan-editor.html");
    const editor = page.getByRole("region", { name: "Floor plan", exact: true });
    await expect(editor.locator(".openplan__attention")).toHaveText("2 things to look at");
    await editor.getByRole("button", { name: "Check the floor plan" }).click();
    const check = page.getByRole("complementary", { name: "Check the floor plan" });
    const bedroom = check
      .getByRole("listitem")
      .filter({ hasText: "“Bedroom” has no smoke alarm yet" });
    await bedroom.getByRole("button", { name: "Put one in" }).click();
    await expect(editor.locator(".openplan__attention")).toHaveText("1 thing to look at");
  });

  test("shows the house in numbers beside the plan (#755)", async ({ page }) => {
    await page.route("**/plan/editor?embed=1", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "x-sveltekit-page": "true" },
        body: "<!doctype html><title>openPlan3D</title><p>Editor</p>",
      }),
    );
    await page.goto("./plan-editor.html");
    const editor = page.getByRole("region", { name: "Floor plan", exact: true });
    await editor.getByRole("button", { name: "Check the floor plan" }).click();
    const panel = page.getByRole("complementary", { name: "Check the floor plan" });
    await panel.getByRole("button", { name: "In numbers" }).click();
    await expect(panel.getByRole("button", { name: "In numbers" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // The demo house: two floors of 80 m².
    await expect(panel.getByText("160.0 m²").first()).toBeVisible();
    const upper = panel.locator("details").filter({ hasText: "Upper floor" });
    await expect(upper.getByRole("row")).toHaveCount(6);
    // Sorting by floor area puts the smallest room first.
    await upper.getByRole("button", { name: /^Floor/ }).click();
    await expect(upper.getByRole("row").nth(1).getByRole("rowheader")).toHaveText(/Bathroom|Study/);
    await expectNoA11yViolations(page);
  });

  test("switches the escape routes on and checks as a workplace (#759)", async ({ page }) => {
    await page.route("**/plan/editor?embed=1", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "x-sveltekit-page": "true" },
        body: "<!doctype html><title>openPlan3D</title><p>Editor</p>",
      }),
    );
    await page.goto("./plan-editor.html");
    const editor = page.getByRole("region", { name: "Floor plan", exact: true });
    const layer = editor.getByRole("button", { name: "Escape routes" });
    await expect(layer).toHaveAttribute("aria-pressed", "false");
    await layer.click();
    await expect(layer).toHaveAttribute("aria-pressed", "true");
    await editor.getByRole("button", { name: "Check the floor plan" }).click();
    const panel = page.getByRole("complementary", { name: "Check the floor plan" });
    const workplace = panel.getByRole("checkbox", { name: /as a workplace/ });
    await workplace.check();
    await expect(workplace).toBeChecked();
    await expectNoA11yViolations(page);
  });

  test("shows how far it is to walk to a fire extinguisher (#769)", async ({ page }) => {
    await page.route("**/plan/editor?embed=1", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "x-sveltekit-page": "true" },
        body: "<!doctype html><title>openPlan3D</title><p>Editor</p>",
      }),
    );
    await page.goto("./plan-editor.html");
    const editor = page.getByRole("region", { name: "Floor plan", exact: true });
    const reach = editor.getByRole("combobox", { name: "Reach" });
    await reach.selectOption("extinguisher");
    // The demo house has none yet: it says so instead of painting the plan red.
    await expect(
      editor.getByText("No fire extinguisher in the plan yet.", { exact: false }),
    ).toBeVisible();
    await expectNoA11yViolations(page);
    await reach.selectOption("off");
    await expect(
      editor.getByText("No fire extinguisher in the plan yet.", { exact: false }),
    ).toBeHidden();
  });

  test("opens the menus of the header bar over openPlan3D", async ({ page }) => {
    await page.route("**/plan/editor?embed=1", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "x-sveltekit-page": "true" },
        body: `<!doctype html><title>openPlan3D</title><body style="background:#888">`,
      }),
    );
    await page.goto("./plan-editor.html");
    await expect(page.getByRole("region", { name: "Floor plan", exact: true })).toBeVisible();
    const menus = page.locator(".appbar details.menu");
    await expect(menus.filter({ hasText: "Display" })).toHaveCount(1);
    for (const menu of await menus.all()) {
      await menu.locator("summary").click();
      // The topmost element at each choice is the choice itself, not the editor's frame.
      for (const row of await menu.locator(".menu__row").all()) {
        const onTop = await row.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return top !== null && element.contains(top);
        });
        expect(onTop).toBe(true);
      }
      await menu.locator("summary").click();
    }
  });

  test("asks how to start when nothing is drawn yet (#356)", async ({ page }) => {
    await page.route("**/plan/editor?embed=1", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "x-sveltekit-page": "true" },
        body: "<!doctype html><title>openPlan3D</title><p>Editor</p>",
      }),
    );
    // An own house after the setup: only the locked outer walls along the outline.
    await page.addInitScript(() => {
      const wall = (id: string, start: number[], end: number[]) => ({
        id,
        floorId: "ground",
        roomIds: [],
        start: { x: start[0], y: start[1] },
        end: { x: end[0], y: end[1] },
        locked: true,
      });
      const house = {
        schema: "domusvox.house/0.1",
        building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
        apartment: {
          rooms: [],
          walls: [
            wall("a", [0, 0], [10, 0]),
            wall("b", [10, 0], [10, 8]),
            wall("c", [10, 8], [0, 8]),
            wall("d", [0, 8], [0, 0]),
          ],
        },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.goto("./plan-editor.html");
    const start = page.getByRole("region", { name: "How do you want to start?" });
    await expect(start.getByRole("heading", { name: "How do you want to start?" })).toBeFocused();
    // Every way leads to the same floor plan.
    await expect(start.getByRole("button", { name: /^Draw the rooms/ })).toBeVisible();
    await expect(start.getByRole("link", { name: /^Walk through with your phone/ })).toHaveCount(0);
    await expect(start.getByRole("link", { name: /^Measure with a laser/ })).toHaveAttribute(
      "href",
      /#\/domusvox\/v1\//,
    );
    await expect(start.getByRole("link", { name: /^Load a room scan/ })).toHaveAttribute(
      "href",
      "./scan-check.html",
    );
    await expect(page.locator(".appbar")).toBeInViewport();
    await expectNoA11yViolations(page);
    // A template is laid into the outline, which stays (#856).
    await expect(start.getByRole("button", { name: /^Start from a template/ })).toContainText(
      "The outline stays.",
    );
    // Drawing opens the one editor right here.
    await start.getByRole("button", { name: /^Draw the rooms/ }).click();
    await expect(start).toBeHidden();
    await expect(page.getByRole("region", { name: "Floor plan", exact: true })).toBeVisible();
  });

  test("leads from the empty outline to the tablet in three steps (#855)", async ({ page }) => {
    // Stands in for openPlan3D: the test sends the plans it would send.
    const fake = `<!doctype html><title>openPlan3D</title><script>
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
      if (localStorage.getItem("domusvox.setup")) return;
      const line = (id: string, a: number[], b: number[]) => ({
        id,
        floorId: "ground",
        roomIds: [],
        start: { x: a[0], y: a[1] },
        end: { x: b[0], y: b[1] },
        locked: true,
      });
      const house = {
        schema: "domusvox.house/0.1",
        building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
        apartment: {
          rooms: [],
          walls: [
            line("a", [0, 0], [10, 0]),
            line("b", [10, 0], [10, 8]),
            line("c", [10, 8], [0, 8]),
            line("d", [0, 8], [0, 0]),
          ],
        },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.goto("./plan-editor.html");
    await page.getByRole("button", { name: /^Draw the rooms/ }).click();
    const steps = page.getByRole("region", { name: "Your first floor plan" });
    await expect(steps.locator("[aria-current=step]")).toHaveText("Walls");
    // Nothing is drawn yet, so nothing fits and nothing is missing.
    await expect(page.getByText("Everything fits together")).toHaveCount(0);
    await expect(page.locator(".openplan__attention")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Check the floor plan" })).toBeVisible();
    await expectNoA11yViolations(page);

    // A look at the tablet's view does not turn this computer into the tablet.
    const look = await page.context().newPage();
    await look.goto("./?wall=preview");
    expect(await look.evaluate(() => localStorage.getItem("domusvox.wall"))).toBeNull();
    await look.close();

    // Still there after a reload, and gone for good once hidden.
    await page.reload();
    await page.getByRole("button", { name: /^Draw the rooms/ }).click();
    await steps.getByRole("button", { name: "Hide the steps" }).click();
    await expect(steps).toHaveCount(0);
    await expect(page.getByText("Everything fits together")).toHaveCount(0);
  });

  test("starts from a template in openPlan3D when there is no outline (#356)", async ({ page }) => {
    // Stands in for openPlan3D: shows what came with "load".
    const fake = `<!doctype html><title>openPlan3D</title><output></output><script>
      addEventListener("message", (e) => {
        if (e.data?.kind === "load") document.querySelector("output").textContent = "start=" + e.data["x-domusvox-start"];
      });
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
        apartment: { rooms: [], walls: [] },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.goto("./plan-editor.html");
    await page.getByRole("button", { name: /^Start from a template/ }).click();
    await expect(page.frameLocator("iframe").locator("output")).toHaveText("start=templates");
  });

  test("hands the garage over as a building beside the house (openPlan3D #203)", async ({
    page,
  }) => {
    // Stands in for openPlan3D: reads a plan into its own project, then shows the buildings.
    const fake = `<!doctype html><title>openPlan3D</title><output></output><script>
      addEventListener("message", (e) => {
        if (e.data?.kind !== "load") return;
        if (e.data.plan) {
          const floor = { id: "f", name: "Ground floor", level: 0, walls: [], rooms: [], doors: [],
            windows: [], furniture: [], stairs: [], columns: [], guides: [], measurements: [],
            annotations: [], textAnnotations: [], groups: [] };
          parent.postMessage({ type: "openplan3d", version: 1, kind: "loaded",
            project: { id: "p", name: "Test", activeFloorId: "f", floors: [floor] } }, location.origin);
          return;
        }
        const p = e.data.project;
        document.querySelector("output").textContent =
          p.buildings.map((b) => b.name + (b.locked ? " (locked)" : "")).join(", ") +
          " | floors " + p.floors.length;
      });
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
      const ring = (x: number, y: number, w: number, d: number) => [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + d },
        { x, y: y + d },
      ];
      const house = {
        schema: "domusvox.house/0.1",
        building: {
          name: "Test",
          floors: [{ id: "ground", level: 0, name: "Ground floor" }],
          site: {
            outline: ring(0, 0, 8, 6),
            sources: [],
            plot: [{ id: "garage", name: "Garage", outline: ring(10, 0, 3, 6) }],
          },
        },
        apartment: {
          rooms: [
            {
              id: "living",
              floorId: "ground",
              name: "Living room",
              use: "living",
              area: { x: 0, y: 0, width: 8, depth: 6 },
            },
          ],
        },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.goto("./plan-editor.html");
    await expect(page.frameLocator("iframe").locator("output")).toHaveText(
      "Test, Garage (locked) | floors 2",
    );
  });

  test("draws rooms as rectangles that share their walls (#162)", async ({ page }) => {
    // An own house with one empty floor, as after the setup assistant.
    await page.addInitScript(() => {
      const house = {
        schema: "domusvox.house/0.1",
        building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
        apartment: { rooms: [], walls: [] },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.goto("./plan-editor.html");
    await expect(page.getByRole("button", { name: "Draw rooms" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page
      .locator(".editor__tools")
      .getByRole("combobox", { name: "Room", exact: true })
      .selectOption({ label: "Kitchen" });
    const plan = page.getByRole("img", { name: /Floor plan of/ });
    const toScreen = (x: number, y: number) =>
      plan.evaluate(
        (svg, [px, py]) => {
          const m = (svg as SVGSVGElement).getScreenCTM();
          if (!m) throw new Error("No matrix");
          const p = new DOMPoint(px, py).matrixTransform(m);
          return { x: p.x, y: p.y };
        },
        [x, y] as const,
      );
    const a = await toScreen(0, 0);
    const b = await toScreen(4, 3);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 5 });
    await page.mouse.up();
    const status = page.getByRole("status");
    await expect(status).toContainText("Kitchen added, 4 × 3 m.");
    await expect(page.getByRole("heading", { level: 2, name: /walls?$/ })).toHaveText("4 walls");

    // The second room by numbers, next to the first: they share a wall.
    await page.getByText("Add a room by numbers").click();
    const form = page.locator(".editor__numbers").first();
    await form
      .getByRole("combobox", { name: "Room", exact: true })
      .selectOption({ label: "Bathroom" });
    await form
      .getByLabel("Its north-west corner")
      .selectOption({ label: "Corner 2: 4 m east, 0 m south of the top left" });
    await form.getByLabel("Width to the east, in metres").fill("2,5");
    await form.getByLabel("Depth to the south, in metres").fill("3");
    await form.getByRole("button", { name: "Add room" }).click();
    await expect(status).toContainText("Bathroom added, 2.5 × 3 m.");
    await expect(page.getByRole("heading", { level: 2, name: /walls?$/ })).toHaveText("7 walls");

    // Divide the kitchen with a rough line; the new part is a hallway (#163).
    await page.getByRole("button", { name: "Divide rooms" }).click();
    await page
      .locator(".editor__tools")
      .getByRole("combobox", { name: "New part" })
      .selectOption({ label: "Hallway" });
    const c = await toScreen(2, 0.4);
    const d = await toScreen(2, 2.6);
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(d.x, d.y, { steps: 5 });
    await page.mouse.up();
    await expect(status).toHaveText("Room divided. The new part is Hallway.");
    await expect(page.locator("#editor-rooms")).toHaveText("3 rooms");

    // A use given later renames a room whose name only said what it was.
    await page
      .getByRole("combobox", { name: "What Hallway is" })
      .selectOption({ label: "Storeroom" });
    await expect(status).toHaveText("Storeroom is now: Storeroom.");
    await expectNoA11yViolations(page);
  });

  test("puts doors in from the palette and shows how they open (#165)", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await page.getByRole("button", { name: "Walls around the rooms" }).click();
    const status = page.getByRole("status");
    const palette = page.getByRole("group", { name: "Put in" });

    const doors = await page.locator(".editor__swing--door").count();
    // Choose, then tap a wall.
    await palette.getByRole("button", { name: "Door" }).click();
    await expect(page.locator("#editor-hint")).toContainText("Tap the wall for: Door.");
    const wall = page.locator("[data-wall]").first();
    const box = await wall.boundingBox();
    if (!box) throw new Error("No wall");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(status).toContainText("Door put into Wall 1");
    await expect(page.locator(".editor__swing--door")).toHaveCount(doors + 1);

    // Flip the door in its properties.
    await page
      .locator("g:has(.editor__opening--selected) [data-opening]")
      .click({ button: "right", force: true });
    const props = page.getByRole("dialog");
    await expect(props.getByText(/Hinge at the .* end, opens to the/)).toBeVisible();
    await props.getByRole("button", { name: "Open to the other side" }).click();
    await expect(status).toHaveText("Now opens to the other side.");
    await page.keyboard.press("Escape");
    // Drag a window onto the same wall, a bit further along.
    const item = palette.getByRole("button", { name: "Window" });
    await item.scrollIntoViewIfNeeded();
    const from = await item.boundingBox();
    const to = await wall.boundingBox();
    if (!from || !to) throw new Error("No palette");
    await page.mouse.move(from.x + 10, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width * 0.2, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(status).toContainText("Window put into Wall 1");

    await expectNoA11yViolations(page);
  });

  test("marks right angles and squares corners that are nearly right", async ({ page }) => {
    await page.addInitScript(() => {
      const wall = (id: string, x1: number, y1: number, x2: number, y2: number) => ({
        id,
        floorId: "ground",
        roomIds: [],
        start: { x: x1, y: y1 },
        end: { x: x2, y: y2 },
        thickness: 0.2,
      });
      const house = {
        schema: "domusvox.house/0.1",
        building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
        apartment: {
          rooms: [],
          walls: [
            wall("n", 0, 0, 5, 0),
            wall("e", 5, 0, 5.2, 4),
            wall("s", 5.2, 4, 0, 4),
            wall("w", 0, 4, 0, 0),
          ],
        },
        household: { devices: [] },
      };
      localStorage.setItem("domusvox.setup", JSON.stringify({ step: "done", house }));
    });
    await page.goto("./plan-editor.html");
    await expect(page.locator(".editor__angle--right")).toHaveCount(2);
    await expect(page.locator(".editor__angle--off")).toHaveCount(2);
    await expect(
      page.getByText("2 corners are nearly, but not quite, right angles."),
    ).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Make them 90°" }).click();
    await expect(page.getByRole("status")).toContainText("corners set to 90°. 0 left.");
    await expect(page.locator(".editor__angle--right")).toHaveCount(4);
    await page.getByRole("button", { name: "Angles" }).click();
    await expect(page.locator(".editor__angle--right")).toHaveCount(0);
  });

  test("saves the plan as files and loads its own file again (#157)", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await page.getByRole("button", { name: "Walls around the rooms" }).click();
    const heading = page.getByRole("heading", { level: 2, name: /walls?$/ });
    const walls = await heading.textContent();

    const [json] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Save as DomusVox file" }).click(),
    ]);
    expect(json.suggestedFilename()).toBe("domusvox-plan.json");
    const [glb] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Save floor as 3D model (GLB)" }).click(),
    ]);
    expect(glb.suggestedFilename()).toBe("domusvox-plan.glb");

    // Change something, then load the saved file: the walls are back.
    await page.locator(".editor__list button").first().click();
    await page.keyboard.press("Delete");
    await expect(heading).not.toHaveText(walls ?? "");
    await page.getByLabel("Load a DomusVox file").setInputFiles(await json.path());
    await expect(page.getByRole("status")).toHaveText(
      "Plan loaded. Undo brings back the one before.",
    );
    await expect(heading).toHaveText(walls ?? "");

    await page.getByLabel("Load a DomusVox file").setInputFiles({
      name: "nonsense.json",
      mimeType: "application/json",
      buffer: Buffer.from("{}"),
    });
    await expect(page.getByRole("alert")).toHaveText("This file is not a DomusVox house file.");
    await expectNoA11yViolations(page);
  });
});

test.describe("Floor plan editor, simple view", () => {
  test.use({ locale: "en-GB" });

  test("shows only the few tools most people need, the rest on request", async ({ page }) => {
    await page.goto("./plan-editor.html");
    await expect(page.getByRole("button", { name: "Draw rooms" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Divide rooms" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Door", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Draw walls" })).toHaveCount(0);
    await expect(page.getByText("Add a wall by numbers")).toHaveCount(0);
    await expectNoA11yViolations(page);

    const more = page.getByRole("button", { name: "More tools" });
    await more.click();
    await expect(more).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Draw walls" })).toBeVisible();
    // The choice is kept.
    await page.reload();
    await expect(page.getByRole("button", { name: "Draw walls" })).toBeVisible();
  });
});
