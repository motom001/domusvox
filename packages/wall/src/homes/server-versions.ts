import {
  houseToIfcx,
  ifcxToHouse,
  type IfcxFile,
  MAIN_BRANCH,
  type House,
  type HouseLayers,
  type VersionSource,
} from "@domusvox/core";
import { loadHomes } from "./store.ts";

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

const homePath = (homeId: string) => `./api/homes/${encodeURIComponent(homeId)}`;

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
  "memory",
  "electrical",
  "network",
  "water",
  "gas",
  "routes",
  "heating",
  "domusvox",
];

const pending = new Map<string, Pending>();
/** The house last sent per home, as JSON, so an unchanged house is not sent twice. */
const sent = new Map<string, string>();
/** The name each home last had on the server, so it is sent only when it changes. */
const named = new Map<string, string>();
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
    // The name goes along, so other devices find the home under it (#52).
    const homeName = loadHomes().homes.find((h) => h.id === homeId)?.name;
    const response = await fetch(`${homePath(homeId)}/versions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        branch: MAIN_BRANCH,
        origin: source,
        ...(homeName && { homeName }),
        layers: LAYER_ORDER.map((name) => ({ name, file: layers[name] })),
      }),
      keepalive: json.length < 60_000,
    });
    if (response.status === 404 || response.status === 405) {
      noServer = true;
      return;
    }
    if (response.status === 403 || response.status === 409) {
      const body = (await response.json().catch(() => undefined)) as
        { reason?: unknown } | undefined;
      const reason = body?.reason;
      if (isRefusal(reason)) tell(reason);
      return;
    }
    if (!response.ok) return;
    tell(undefined);
    sent.set(homeId, json);
    if (homeName) named.set(homeId, homeName);
  } catch {
    // Offline or no server: the version in this browser is kept all the same.
  }
}

/**
 * Why the server did not take a save from the tablet of a flat (#506): it
 * changed something outside the flat's rooms, did not fit the house, the
 * tablet may set up no flat, the house is not on the server yet, or it was
 * not the main line.
 */
export const REFUSALS = ["outside", "invalid", "noFlat", "noHouse", "branch"] as const;
export type Refusal = (typeof REFUSALS)[number];

const isRefusal = (value: unknown): value is Refusal =>
  typeof value === "string" && (REFUSALS as readonly string[]).includes(value);

const refusalListeners = new Set<(refusal: Refusal | undefined) => void>();

function tell(refusal: Refusal | undefined): void {
  for (const listener of refusalListeners) listener(refusal);
}

/** Hears when the server refuses a save, and (undefined) when the next one is taken. */
export function onRefusal(listener: (refusal: Refusal | undefined) => void): () => void {
  refusalListeners.add(listener);
  return () => {
    refusalListeners.delete(listener);
  };
}

/** Gives a home its name on the server, so other devices find it under that name. */
export async function nameOnServer(homeId: string, name: string): Promise<void> {
  if (noServer || typeof fetch === "undefined" || named.get(homeId) === name) return;
  try {
    const response = await fetch(homePath(homeId), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (response.ok) named.set(homeId, name);
  } catch {
    // Sent with the next version.
  }
}

/** A home on the server, with its newest version if it has one. */
export interface ServerHome {
  readonly id: string;
  readonly name: string;
  readonly newest?: { readonly id: string; readonly at: string } | undefined;
}

/** The homes on the server; undefined where this copy of DomusVox has no server. */
export async function serverHomes(): Promise<readonly ServerHome[] | undefined> {
  const body = await getJson("./api/homes");
  const homes = (body as { homes?: unknown } | undefined)?.homes;
  if (!Array.isArray(homes)) return undefined;
  return homes.flatMap((h: unknown): ServerHome[] => {
    if (typeof h !== "object" || h === null) return [];
    const { id, name, newest } = h as Record<string, unknown>;
    if (typeof id !== "string" || typeof name !== "string") return [];
    const n = newest as { id?: unknown; at?: unknown } | undefined;
    return [
      {
        id,
        name,
        newest:
          typeof n?.id === "string" && typeof n.at === "string"
            ? { id: n.id, at: n.at }
            : undefined,
      },
    ];
  });
}

/** A version on the server, as the Homes page lists it. */
export interface ServerVersion {
  readonly id: string;
  /** ISO 8601. */
  readonly at: string;
  /** Where it came from: "setup", "openplan3d" … */
  readonly origin: string;
}

/** Reads JSON from the server; undefined where there is none (404, 405, a page instead of JSON). */
async function getJson(url: string): Promise<unknown> {
  if (noServer || typeof fetch === "undefined") return undefined;
  try {
    const response = await fetch(url, { headers: { Accept: "application/json" } });
    if (response.status === 404 || response.status === 405) {
      noServer = true;
      return undefined;
    }
    if (!response.ok) return undefined;
    return (await response.json()) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * The versions of a home on the server's main branch, newest first; undefined
 * where this copy of DomusVox has no server.
 */
export async function serverHistory(homeId: string): Promise<readonly ServerVersion[] | undefined> {
  const body = await getJson(`${homePath(homeId)}/history`);
  if (typeof body !== "object" || body === null) return undefined;
  const versions = (body as { versions?: unknown }).versions;
  if (!Array.isArray(versions)) return undefined;
  return versions.flatMap((v: unknown): ServerVersion[] => {
    if (typeof v !== "object" || v === null) return [];
    const { id, at, origin } = v as Record<string, unknown>;
    return typeof id === "string" && typeof at === "string" && typeof origin === "string"
      ? [{ id, at, origin }]
      : [];
  });
}

/** The house of a version on the server, read back from its layers. */
export async function serverHouse(homeId: string, versionId: string): Promise<House> {
  const body = await getJson(`${homePath(homeId)}/versions/${encodeURIComponent(versionId)}`);
  const layers = (body as { layers?: unknown } | undefined)?.layers;
  if (!Array.isArray(layers)) throw new Error("No such version on the server.");
  return ifcxToHouse(layers.map((l) => (l as { file: IfcxFile }).file));
}

/** Where a version can be downloaded as one .ifcx file, e.g. for an architect. */
export function serverExportUrl(homeId: string, versionId: string): string {
  return `${homePath(homeId)}/versions/${encodeURIComponent(versionId)}/export.ifcx`;
}

/** Branches that hold an AI's suggestions (#497, D68). */
export const SUGGESTION_PREFIX = "suggestion-";

/** An open suggestion on the server: a branch made by an AI, waiting for a person. */
export interface ServerSuggestion {
  readonly name: string;
  /** The version of main it was made from. */
  readonly from: string;
  /** Its newest version. */
  readonly head: string;
  readonly at?: string | undefined;
  /** "ai: Claude Desktop" */
  readonly origin?: string | undefined;
  /** What the AI did last, e.g. "Panel radiator → Bathroom". */
  readonly message?: string | undefined;
}

/** The open suggestions of a home, oldest first; empty where there is no server. */
export async function serverSuggestions(homeId: string): Promise<readonly ServerSuggestion[]> {
  const body = await getJson(`${homePath(homeId)}/branches`);
  const branches = (body as { branches?: unknown } | undefined)?.branches;
  if (!Array.isArray(branches)) return [];
  const open = branches.flatMap((b: unknown) => {
    if (typeof b !== "object" || b === null) return [];
    const { name, head, from } = b as Record<string, unknown>;
    return typeof name === "string" &&
      name.startsWith(SUGGESTION_PREFIX) &&
      typeof head === "string" &&
      typeof from === "string"
      ? [{ name, head, from }]
      : [];
  });
  const found = await Promise.all(
    open.map(async (s) => {
      const history = (await getJson(
        `${homePath(homeId)}/history?branch=${encodeURIComponent(s.name)}`,
      )) as { versions?: { at?: unknown; origin?: unknown; message?: unknown }[] } | undefined;
      const version = history?.versions?.[0];
      const text = (v: unknown) => (typeof v === "string" ? v : undefined);
      return {
        ...s,
        at: text(version?.at),
        origin: text(version?.origin),
        message: text(version?.message),
      };
    }),
  );
  return found.sort(
    (a, b) =>
      Number(a.name.slice(SUGGESTION_PREFIX.length)) -
      Number(b.name.slice(SUGGESTION_PREFIX.length)),
  );
}

/** Drops a suggestion's branch on the server, after it was accepted or discarded. */
export async function dropSuggestion(homeId: string, name: string): Promise<void> {
  const response = await fetch(`${homePath(homeId)}/branches/${encodeURIComponent(name)}`, {
    method: "DELETE",
  });
  if (!response.ok && response.status !== 404) throw new Error(`HTTP ${String(response.status)}`);
}

/** For tests: forget what was sent and whether there is a server. */
export function resetServerVersions(): void {
  for (const { timer } of pending.values()) clearTimeout(timer);
  pending.clear();
  sent.clear();
  named.clear();
  noServer = false;
}
