import {
  houseToIfcx,
  MAIN_BRANCH,
  type House,
  type HouseLayers,
  type VersionSource,
} from "@domusvox/core";

/**
 * Keeps the house's versions on the DomusVox server too (#52, D57), as IFCX
 * layers on its main branch, next to the versions in this browser (D51).
 *
 * Saves come in bursts (every stroke in openPlan3D), so a house is sent once
 * it has been quiet for a moment. A copy of DomusVox without a server (the
 * demo on GitHub Pages) answers with 404 or 405: then nothing is sent again
 * for this visit. Saving here never waits for the server and never fails
 * because of it.
 */
export const QUIET_MS = 3000;

interface Pending {
  readonly house: House;
  readonly source: VersionSource;
  readonly timer: ReturnType<typeof setTimeout>;
}

/** The layers in stack order: built first, the DomusVox layer last. */
const LAYER_ORDER: readonly (keyof HouseLayers)[] = [
  "built",
  "furnishing",
  "smartHome",
  "domusvox",
];

const pending = new Map<string, Pending>();
/** The house last sent per home, as JSON, so an unchanged house is not sent twice. */
const sent = new Map<string, string>();
let noServer = false;
let listening = false;

/** Sends the house to the server after a quiet moment; a newer save replaces a waiting one. */
export function mirrorToServer(homeId: string, house: House, source: VersionSource): void {
  if (noServer || typeof fetch === "undefined") return;
  if (!listening && typeof addEventListener === "function") {
    listening = true;
    // Leaving the page right after a change still keeps it on the server.
    addEventListener("pagehide", () => void flushToServer());
  }
  const waiting = pending.get(homeId);
  if (waiting) clearTimeout(waiting.timer);
  const timer = setTimeout(() => {
    pending.delete(homeId);
    void send(homeId, house, source);
  }, QUIET_MS);
  pending.set(homeId, { house, source, timer });
}

/** Sends what is still waiting at once, e.g. when the page is left. */
export async function flushToServer(): Promise<void> {
  const all = [...pending.entries()];
  pending.clear();
  await Promise.all(
    all.map(([homeId, { house, source, timer }]) => {
      clearTimeout(timer);
      return send(homeId, house, source);
    }),
  );
}

async function send(homeId: string, house: House, source: VersionSource): Promise<void> {
  const json = JSON.stringify(house);
  if (sent.get(homeId) === json) return;
  try {
    const layers = houseToIfcx(house, { id: homeId });
    const response = await fetch(`./api/homes/${encodeURIComponent(homeId)}/versions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        branch: MAIN_BRANCH,
        origin: source,
        layers: LAYER_ORDER.map((name) => ({ name, file: layers[name] })),
      }),
      keepalive: json.length < 60_000,
    });
    if (response.status === 404 || response.status === 405) {
      noServer = true;
      return;
    }
    if (response.ok) sent.set(homeId, json);
  } catch {
    // Offline or no server: the version in this browser is kept all the same.
  }
}

/** For tests: forget what was sent and whether there is a server. */
export function resetServerVersions(): void {
  for (const { timer } of pending.values()) clearTimeout(timer);
  pending.clear();
  sent.clear();
  noServer = false;
}
