import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Persona journeys: a person's way through DomusVox, step by step, with a
 * screenshot after each step. They are not a second test suite (e2e/ checks the
 * details); they show how DomusVox looks now, so a change can be judged from the
 * pictures in the pull request without trying it out (docs/guides/journeys.md).
 *
 * Every journey runs against a running DomusVox server, the container image
 * included, so the embedded openPlan3D under /plan/ is part of the pictures.
 */

/** Where the screenshots and one journey.json per journey go. */
export const OUT = process.env.JOURNEYS_OUT ?? join(import.meta.dirname, "..", "journeys-out");

/** The Galaxy Tab A11+ in the hallway, in landscape (CSS pixels). */
export const WALL_TABLET = { width: 1280, height: 800 };
/** A common phone, for the steps people take on their phone. */
export const PHONE = { width: 390, height: 844 };

/** Fixed day and time, so clocks, sun and the calm screen look the same on every run. */
const NOON = new Date("2026-06-21T12:05:00+02:00");

export interface JourneyMeta {
  /** Folder name and anchor, e.g. "mara-first-start". */
  id: string;
  /** The persona from docs/concept (Mara, Renate, Ben, Viktor, Arne …). */
  persona: string;
  /** What the person wants, in one line. */
  title: string;
  viewport?: { width: number; height: number };
  locale?: string;
  colorScheme?: "light" | "dark";
}

export interface Shot {
  file: string;
  caption: string;
}

export interface JourneyRecord extends JourneyMeta {
  shots: Shot[];
  /** Set when the journey stopped before its end: the step and the reason. */
  failed?: string;
}

type Body = (tools: { page: Page; shot: (caption: string) => Promise<void> }) => Promise<void>;

/** Synthetic map data around a fictional town hall, never a real address. */
function overpassTownHall(): string {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed fixture path in the repo
  return readFileSync(
    new URL("../../domusvox-osm/src/fixtures/overpass-town-hall.json", import.meta.url),
    "utf8",
  );
}

/** The 3D view: openPlan3D's view mode in a frame, drawn into a canvas. */
export async function expect3d(page: Page) {
  await expect(page.locator("iframe").first().contentFrame().locator("canvas").first()).toBeVisible(
    {
      timeout: 30_000,
    },
  );
}

/** Waits until the page is still: network quiet, fonts loaded, two frames drawn. */
async function settle(page: Page) {
  await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  // Plans and 3D views keep drawing for a while (also inside openPlan3D's frame):
  // wait until two screenshots in a row are the same, at most about eight seconds.
  let before = await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" });
  for (let i = 0; i < 16; i++) {
    await page.waitForTimeout(500);
    const now = await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" });
    if (now.equals(before)) return;
    before = now;
  }
}

/** Declares one journey. The body calls shot("…") after each step worth seeing. */
export function journey(meta: JourneyMeta, body: Body) {
  test.describe(meta.id, () => {
    test.use({
      viewport: meta.viewport ?? WALL_TABLET,
      locale: meta.locale ?? "de-DE",
      timezoneId: "Europe/Berlin",
      colorScheme: meta.colorScheme ?? "light",
      contextOptions: { reducedMotion: "reduce" },
    });

    test(`${meta.persona}: ${meta.title}`, async ({ page }) => {
      const record: JourneyRecord = { ...meta, shots: [] };
      const folder = join(OUT, meta.id);
      // A retry starts with an empty folder, so no picture of an earlier try stays behind.

      rmSync(folder, { recursive: true, force: true });
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- below the output folder
      mkdirSync(folder, { recursive: true });

      // Nothing leaves the machine: map tiles, weather and the like stay away, so
      // every run sees the same and no test ever talks to a real service.
      await page.route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/, (route) =>
        route.abort("blockedbyclient"),
      );
      // The server forwards OpenStreetMap questions; here they get the made-up town hall.
      await page.route("**/api/overpass**", (route) =>
        route.fulfill({ contentType: "application/json", body: overpassTownHall() }),
      );
      // All journeys share one server. Homes stay in each journey's own browser, or
      // Renate would find the half-finished home Ben has just set up on it.
      await page.route(/\/api\/homes(?:[/?]|$)/, (route) =>
        route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
      );
      await page.clock.setFixedTime(NOON);

      let last = "start";
      const shot = async (caption: string) => {
        last = caption;
        await settle(page);
        const file = `${meta.id}/${String(record.shots.length + 1).padStart(2, "0")}.png`;
        await page.screenshot({
          path: join(OUT, file),
          fullPage: true,
          animations: "disabled",
          caret: "hide",
        });
        record.shots.push({ file, caption });
      };

      try {
        await body({ page, shot });
      } catch (error) {
        const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
        record.failed = `After "${last}": ${reason ?? "unknown"}`;
        // The screen at the moment it stopped is the most useful picture of all.
        await shot(`Stopped here: ${reason ?? "unknown"}`).catch(() => undefined);
        throw error;
      } finally {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- below the output folder
        writeFileSync(join(folder, "journey.json"), `${JSON.stringify(record, null, 2)}\n`);
      }
    });
  });
}
