import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { strToU8, zipSync } from "fflate";
import basisElements from "../../core/src/fixtures/basis/elements.json" with { type: "json" };
import basisManifest from "../../core/src/fixtures/basis/manifest.json" with { type: "json" };
import homeElements from "../../core/src/fixtures/furniture_home/elements.json" with { type: "json" };
import homeManifest from "../../core/src/fixtures/furniture_home/manifest.json" with { type: "json" };

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

const SITE = "https://registry.domusvox.de";

/** Two made-up packages from the core's fixtures, fitting any DomusVox version. */
function archive(manifest: { id: string }, elements: unknown) {
  return Buffer.from(
    zipSync({
      [`${manifest.id}/manifest.json`]: strToU8(
        JSON.stringify({ ...manifest, domusvox: ">=0.0.1" }),
      ),
      [`${manifest.id}/elements.json`]: strToU8(JSON.stringify(elements)),
      [`${manifest.id}/README.md`]: strToU8("# Test"),
      [`${manifest.id}/LICENSE`]: strToU8("CC0-1.0"),
    }),
  );
}

const archives = {
  basis: archive(basisManifest, basisElements),
  furniture_home: archive(homeManifest, homeElements),
};

function catalog(brokenHome = false) {
  const entry = (
    manifest: typeof basisManifest | typeof homeManifest,
    bytes: Buffer,
    broken = false,
  ) => ({
    id: manifest.id,
    publisher: manifest.publisher,
    kind: manifest.kind,
    name: manifest.name,
    description: manifest.description,
    licence: manifest.licence,
    authors: manifest.authors,
    latest: manifest.version,
    versions: [
      {
        version: manifest.version,
        domusvox: ">=0.0.1",
        dependencies: manifest.dependencies,
        network: [],
        regions: ["*"],
        elements: 3,
        size: { download: bytes.length, unpacked: bytes.length * 3 },
        sha256: broken ? "0".repeat(64) : createHash("sha256").update(bytes).digest("hex"),
        url: `${SITE}/packages/${manifest.id}/${manifest.id}-${manifest.version}.zip`,
      },
    ],
  });
  return {
    format: 1,
    created: "2026-12-01T00:00:00Z",
    site: SITE,
    packages: [
      entry(basisManifest, archives.basis),
      entry(homeManifest, archives.furniture_home, brokenHome),
    ],
  };
}

async function serveRegistry(page: Page, brokenHome = false): Promise<string[]> {
  const asked: string[] = [];
  await page.route(`${SITE}/**`, (route) => {
    const url = new URL(route.request().url());
    asked.push(url.pathname);
    if (url.pathname.endsWith("/catalog.json")) {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(catalog(brokenHome)),
      });
    }
    const id = url.pathname.split("/")[2] as keyof typeof archives;
    return route.fulfill({ contentType: "application/zip", body: archives[id] });
  });
  return asked;
}

/** A build without bundled packages, as the tests above the bundle test expect. */
async function withoutBundle(page: Page) {
  await page.route("**/bundled/**", (route) => route.fulfill({ status: 404, body: "" }));
}

/** The packages that ship inside DomusVox (#280), here the two made-up ones. */
async function serveBundle(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.route("**/bundled/**", (route) => {
    const file = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    asked.push(file);
    if (file === "catalog.json") {
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(catalog()) });
    }
    const id = file.replace(/-[^-]+\.zip$/, "") as keyof typeof archives;
    return route.fulfill({ contentType: "application/zip", body: archives[id] });
  });
  return asked;
}

test.use({ locale: "en-GB" });

test("installs a package with what it needs, and removes it again (#170)", async ({ page }) => {
  await withoutBundle(page);
  const asked = await serveRegistry(page);
  await page.goto("./packages.html");
  await expect(
    page.getByRole("heading", { level: 1, name: "Versions and packages" }),
  ).toBeVisible();
  await expect(page.getByText("No packages installed yet.")).toBeVisible();
  // Nothing is fetched before the button is pressed.
  expect(asked).toEqual([]);
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "Look for packages" }).click();
  await expect(page.getByRole("status")).toHaveText("The catalogue has 2 packages.");
  // As in Ablago (#356): the list in the middle, the chosen package on the right.
  const available = page.getByRole("list", { name: "Available" });
  await available.getByRole("button", { name: /^Furniture for the home/ }).click();
  const detail = page.getByRole("region", { name: "The chosen package" });
  await expect(detail.getByRole("heading", { name: "Furniture for the home" })).toBeVisible();
  const preview = page.getByRole("region", { name: "What comes with your choice" });
  await expect(preview).toContainText("comes along, needed by furniture_home");
  await expect(preview).toContainText("Sends nothing anywhere.");
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "Install 2 packages" }).click();
  await expect(page.getByRole("status")).toContainText("Installed:");
  const installed = page.getByRole("list", { name: "Installed" });
  await expect(installed.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByText("Every package in the catalogue is installed.")).toBeVisible();
  // The basics stay while the furniture needs them.
  await installed.getByRole("button", { name: /^Basics/ }).click();
  await expect(detail.getByRole("button", { name: /^Remove Basics/ })).toBeDisabled();
  await expect(detail).toContainText("Still needed by furniture_home");
  await expectNoA11yViolations(page);

  // Kept on this device.
  await page.reload();
  await expect(installed.getByRole("listitem")).toHaveCount(2);
  await installed.getByRole("button", { name: /^Furniture/ }).click();
  await detail.getByRole("button", { name: /^Remove Furniture/ }).click();
  await expect(installed.getByRole("listitem")).toHaveCount(1);
  await installed.getByRole("button", { name: /^Basics/ }).click();
  await expect(detail.getByRole("button", { name: /^Remove Basics/ })).toBeEnabled();
});

test("installs nothing when one archive fails its check", async ({ page }) => {
  await withoutBundle(page);
  await serveRegistry(page, true);
  await page.goto("./packages.html");
  await page.getByRole("button", { name: "Look for packages" }).click();
  await page
    .getByRole("list", { name: "Available" })
    .getByRole("button", { name: /^Furniture for the home/ })
    .click();
  await page.getByRole("button", { name: "Install 2 packages" }).click();
  await expect(page.getByRole("alert")).toContainText("did not pass the check");
  await expect(page.getByText("No packages installed yet.")).toBeVisible();
});

test("the packages that ship with DomusVox are there on the first start, without the registry (#280)", async ({
  page,
}) => {
  const registry = await serveRegistry(page);
  const bundle = await serveBundle(page);
  await page.goto("./packages.html");
  const installed = page.getByRole("list", { name: "Installed" });
  await expect(installed.getByRole("listitem")).toHaveCount(2);
  expect(registry).toEqual([]);
  expect(bundle).toContain("catalog.json");

  // Removed on purpose, it stays removed; the basics stay.
  await installed.getByRole("button", { name: /^Furniture/ }).click();
  await page.getByRole("button", { name: /^Remove Furniture/ }).click();
  await expect(installed.getByRole("listitem")).toHaveCount(1);
  await page.reload();
  await expect(installed.getByRole("listitem")).toHaveCount(1);
  await expect(installed.getByRole("listitem")).toContainText("Basics");
});

test("the Workbench lists Versions and packages among its views", async ({ page }) => {
  await page.goto("./packages.html");
  await expect(
    page
      .getByRole("navigation", { name: "Views" })
      .getByRole("link", { name: "Versions and packages" }),
  ).toHaveAttribute("aria-current", "page");
});

test("shows which DomusVox runs here and how it gets newer", async ({ page }) => {
  await page.goto("./packages.html");
  const domusvox = page.getByRole("list", { name: "DomusVox" }).getByRole("button");
  await expect(domusvox).toHaveAttribute("aria-current", "true");
  await expect(domusvox).toContainText(/\d+\.\d+\.\d+/);
  await expect(page.getByRole("heading", { level: 1, name: "DomusVox" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Update DomusVox" })).toBeVisible();
  await expect(page.getByText("docker compose pull && docker compose up -d")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("views, list and chosen package share the room by two grips, as in Ablago", async ({
  page,
}) => {
  await page.goto("./packages.html");
  const right = page.getByRole("separator", { name: "Fold Details away" });
  const left = page.getByRole("separator", { name: "Fold Views away" });
  const list = page.locator(".packages__list");
  const detail = page.locator(".packages__detail");
  const before = (await list.boundingBox())?.width ?? 0;
  const detailBefore = (await detail.boundingBox())?.width ?? 0;

  // With the keys: the list wider by two steps, the chosen package narrower by as much.
  await right.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  const wider = (await list.boundingBox())?.width ?? 0;
  expect(wider).toBeGreaterThan(before + 30);
  expect((await detail.boundingBox())?.width ?? 0).toBeLessThan(detailBefore - 30);

  // By dragging the grip to the left.
  const box = await right.boundingBox();
  if (!box) throw new Error("no grip");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 120, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  expect((await list.boundingBox())?.width ?? 0).toBeLessThan(wider - 80);

  // Kept on this device.
  const kept = await right.getAttribute("aria-valuenow");
  await page.reload();
  await expect(page.getByRole("separator", { name: "Fold Details away" })).toHaveAttribute(
    "aria-valuenow",
    kept ?? "",
  );

  // Enter folds the views into a tab that opens them again.
  await left.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("navigation", { name: "Views" })).toBeHidden();
  await page.getByRole("button", { name: "Open Views" }).click();
  await expect(page.getByRole("navigation", { name: "Views" })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("carries the packages to a home without internet in one file (#173)", async ({
  page,
  browser,
}) => {
  await withoutBundle(page);
  await serveRegistry(page);
  await page.goto("./packages.html");
  await page.getByRole("button", { name: "Look for packages" }).click();
  await page
    .getByRole("list", { name: "Available" })
    .getByRole("button", { name: /^Furniture for the home/ })
    .click();
  await page.getByRole("button", { name: "Install 2 packages" }).click();
  await expect(page.getByRole("list", { name: "Installed" }).getByRole("listitem")).toHaveCount(2);

  const expert = page.getByRole("button", { name: /^Expert mode/ });
  await expect(expert).toHaveAttribute("aria-expanded", "false");
  await expert.click();
  await expect(expert).toHaveAttribute("aria-expanded", "true");
  await expectNoA11yViolations(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save 2 packages for a home without internet" }).click();
  const file = await (await download).path();
  await expect(page.getByText("2 packages saved in the file.")).toBeVisible();

  // Another DomusVox, which reaches neither the registry nor any bundle.
  const offline = await browser.newPage({
    locale: "en-GB",
    baseURL: test.info().project.use.baseURL ?? "http://localhost:4173",
  });
  await withoutBundle(offline);
  const asked: string[] = [];
  await offline.route(`${SITE}/**`, (route) => {
    asked.push(route.request().url());
    return route.abort();
  });
  await offline.goto("./packages.html");
  await expect(offline.getByText("No packages installed yet.")).toBeVisible();
  await offline.getByRole("button", { name: /^Expert mode/ }).click();
  await offline.getByLabel("Upload a package file").setInputFiles(file);
  await expect(offline.getByRole("list", { name: "Installed" }).getByRole("listitem")).toHaveCount(
    2,
  );
  expect(asked).toEqual([]);

  // Again: nothing new in it.
  await offline.getByLabel("Upload a package file").setInputFiles(file);
  await expect(offline.getByText("Everything in the file is already installed.")).toBeVisible();

  // A file that is no package file is refused.
  await offline.getByLabel("Upload a package file").setInputFiles({
    name: "holiday.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("no zip"),
  });
  await expect(offline.getByRole("alert")).toHaveText(
    "This is not a package file saved by DomusVox.",
  );
  await offline.close();
});
