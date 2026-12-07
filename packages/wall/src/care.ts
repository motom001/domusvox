/**
 * A paired tablet keeps a line open to the server (#416): the Workbench sees
 * it online with its version, page and battery, and can reload it, send it to
 * its start or wake its calm screen.
 */
import { reportThisTablet, type TabletAction } from "@domusvox/hub";
import { me } from "./access.ts";
import { isWallMode } from "./wall-tablet.ts";

const VERSION = (import.meta.env.DOMUSVOX_VERSION as string | undefined) ?? "0.0.0";
/** How often the report is sent again, so "last seen" and the battery stay fresh. */
const REPORT_MS = 5 * 60_000;

interface BatteryManagerLike extends EventTarget {
  readonly level: number;
  readonly charging: boolean;
}

/** What to do with a command from the Workbench. */
export function obey(
  action: TabletAction,
  location: Pick<Location, "reload" | "assign"> = window.location,
  // The calm screen wakes on any touch (CalmScreen.tsx).
  wake: () => void = () => document.dispatchEvent(new Event("pointerdown")),
): void {
  if (action === "reload") location.reload();
  // The start applies on a page opened without its own view (start.ts).
  else if (action === "start") location.assign("./");
  else wake();
}

/** Starts the line to the server on a paired tablet; does nothing elsewhere. */
export async function connectCare(): Promise<void> {
  const answer = await me();
  if (!answer.server || !answer.tablet || typeof EventSource === "undefined") return;

  const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
  const battery = await nav.getBattery?.().catch(() => undefined);
  const report = () => {
    void reportThisTablet(
      {
        version: VERSION,
        page: window.location.pathname.replace(/^.*(\/[^/]*)$/u, "$1") || "/",
        wall: isWallMode(),
        ...(battery && { battery: { level: battery.level, charging: battery.charging } }),
      },
      { base: "." },
    );
  };
  battery?.addEventListener("chargingchange", report);
  battery?.addEventListener("levelchange", report);

  const events = new EventSource("./api/me/events");
  // Reported again after every reconnect, e.g. when the server restarted.
  events.addEventListener("open", report);
  events.addEventListener("command", (event) => {
    try {
      const { action } = JSON.parse((event as MessageEvent<string>).data) as {
        action: TabletAction;
      };
      obey(action);
    } catch {
      // A command this version does not know.
    }
  });
  window.setInterval(report, REPORT_MS);
}
