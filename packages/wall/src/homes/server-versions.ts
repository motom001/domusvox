import {
  hash128,
  houseToIfcx,
  ifcxToHouse,
  type IfcxFile,
  MAIN_BRANCH,
  type House,
  type HouseLayers,
  type VersionSource,
} from "@domusvox/core";
import { loadHomes, setupKey } from "./store.ts";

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
/** A save the server has not answered by then counts as not sent; the next save tries again. */
export const SEND_TIMEOUT_MS = 30_000;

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

/**
 * The server version the house in this browser stands on (#685), per home, and
 * a hash of the house as it was then: a house that differs from it has changes
 * the server has not seen yet. Kept in this browser, so it outlasts the page.
 */
export interface ServerBase {
  readonly version: string;
  readonly hash: string;
}

const BASE_KEY = "domusvox.server.base";

export function houseHash(house: House | undefined): string {
  return hash128(JSON.stringify(house ?? null));
}

function readBases(): Record<string, ServerBase> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(BASE_KEY) ?? "{}");
    return typeof raw === "object" && raw !== null ? (raw as Record<string, ServerBase>) : {};
  } catch {
    return {};
  }
}

export function serverBase(homeId: string): ServerBase | undefined {
  const base = readBases()[homeId];
  return typeof base?.version === "string" && typeof base.hash === "string" ? base : undefined;
}

export function rememberBase(homeId: string, version: string, house: House): void {
  try {
    localStorage.setItem(
      BASE_KEY,
      JSON.stringify({ ...readBases(), [homeId]: { version, hash: houseHash(house) } }),
    );
  } catch {
    // Storage blocked: the next visit compares with the server again.
  }
}

/** Where a newer house came from another device (#685): the page shows the newest after a reload. */
const MOVED_KEY = "domusvox.server.moved";

/** True once after this browser's change was kept aside because another device saved first. */
export function takeMovedNote(): boolean {
  try {
    const moved = sessionStorage.getItem(MOVED_KEY) !== null;
    sessionStorage.removeItem(MOVED_KEY);
    return moved;
  } catch {
    return false;
  }
}

/** Puts a house in as the working state of a home in this browser; the rest of the setup stays. */
export function writeHouse(homeId: string, house: House): void {
  let current: Record<string, unknown> = { step: "done", example: false };
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(setupKey(homeId)) ?? "null");
    if (typeof stored === "object" && stored !== null) current = stored as Record<string, unknown>;
  } catch {
    // Unreadable: the house alone, as after the setup.
  }
  localStorage.setItem(setupKey(homeId), JSON.stringify({ ...current, house }));
}

/** Saves layers as a new version of main; the answer, or undefined if it was not taken. */
async function commit(
  homeId: string,
  body: Record<string, unknown>,
  keepalive = false,
): Promise<Response> {
  return fetch(`${homePath(homeId)}/versions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ branch: MAIN_BRANCH, ...body }),
    // keepalive only while the page is left: the browser may hold such requests back.
    ...(keepalive ? { keepalive } : { signal: AbortSignal.timeout(SEND_TIMEOUT_MS) }),
  });
}

const layersOf = (homeId: string, house: House) => {
  const layers = houseToIfcx(house, { id: homeId });
  return LAYER_ORDER.map((name) => ({ name, file: layers[name] }));
};

/**
 * Another device saved first (#685): this browser's house is kept as a version,
 * then the other device's house is put on top again, so it stays the newest and
 * this one can be brought back from the versions. This browser then takes the
 * newest. Nothing is replaced unseen.
 */
export async function keepAndTake(homeId: string, mine: House, head: string): Promise<House> {
  const newest = (await getJson(`${homePath(homeId)}/versions/${encodeURIComponent(head)}`)) as
    { version?: { origin?: unknown }; layers?: { name: string; file: IfcxFile }[] } | undefined;
  if (!Array.isArray(newest?.layers)) throw new Error("No such version on the server.");
  const theirs = ifcxToHouse(newest.layers.map((l) => l.file));
  if (houseHash(theirs) !== houseHash(mine)) {
    const kept = await commit(homeId, { origin: "kept", layers: layersOf(homeId, mine) });
    if (!kept.ok) throw new Error(`HTTP ${String(kept.status)}`);
    const again = await commit(homeId, {
      origin: typeof newest.version?.origin === "string" ? newest.version.origin : "restore",
      layers: newest.layers,
    });
    if (!again.ok) throw new Error(`HTTP ${String(again.status)}`);
    head = ((await again.json()) as { id: string }).id;
    try {
      sessionStorage.setItem(MOVED_KEY, homeId);
    } catch {
      // No note then; the versions still have it.
    }
  }
  writeHouse(homeId, theirs);
  rememberBase(homeId, head, theirs);
  sent.set(homeId, JSON.stringify(theirs));
  return theirs;
}

const movedListeners = new Set<() => void>();

/** Hears when this page's house was kept aside and the newest taken from the server. */
export function onMoved(listener: () => void): () => void {
  movedListeners.add(listener);
  return () => {
    movedListeners.delete(listener);
  };
}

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
      return send(homeId, house, source, true);
    }),
  );
}

async function send(
  homeId: string,
  house: House,
  source: VersionSource,
  leaving = false,
): Promise<void> {
  const json = JSON.stringify(house);
  if (sent.get(homeId) === json) return;
  try {
    // The name goes along, so other devices find the home under it (#52).
    const homeName = loadHomes().homes.find((h) => h.id === homeId)?.name;
    const parent = serverBase(homeId)?.version;
    const response = await commit(
      homeId,
      {
        origin: source,
        ...(homeName && { homeName }),
        ...(parent && { parent }),
        layers: layersOf(homeId, house),
      },
      // Browsers take at most 64 KB in keepalive requests.
      leaving && json.length < 60_000,
    );
    if (response.status === 404 || response.status === 405) {
      noServer = true;
      return;
    }
    if (response.status === 403 || response.status === 409) {
      const body = (await response.json().catch(() => undefined)) as
        { reason?: unknown; head?: unknown } | undefined;
      const reason = body?.reason;
      if (reason === "moved" && typeof body?.head === "string") {
        await keepAndTake(homeId, house, body.head);
        for (const listener of movedListeners) listener();
        return;
      }
      if (isRefusal(reason)) tell(reason);
      else unsent(homeId);
      return;
    }
    if (!response.ok) {
      unsent(homeId);
      return;
    }
    tell(undefined);
    reached(homeId);
    sent.set(homeId, json);
    const saved = (await response.json().catch(() => undefined)) as { id?: unknown } | undefined;
    if (typeof saved?.id === "string") rememberBase(homeId, saved.id, house);
    if (homeName) named.set(homeId, homeName);
  } catch {
    // Offline, or no answer in time: the version in this browser is kept all the same.
    unsent(homeId);
  }
}

/** Homes whose last save did not reach the server (no answer, or an error). */
const notSent = new Set<string>();
const sentListeners = new Set<() => void>();

function unsent(homeId: string): void {
  notSent.add(homeId);
  for (const listener of sentListeners) listener();
}

function reached(homeId: string): void {
  notSent.delete(homeId);
  for (const listener of sentListeners) listener();
}

/** The homes whose house this browser could not send to the server yet. */
export function unsentHomes(): ReadonlySet<string> {
  return notSent;
}

/** Hears when a save reached the server or did not. */
export function onServerSave(listener: () => void): () => void {
  sentListeners.add(listener);
  return () => {
    sentListeners.delete(listener);
  };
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

/** Takes a deleted home off the server's list (#685); true once the server has done so. */
export async function forgetOnServer(homeId: string): Promise<boolean> {
  try {
    const response = await fetch(homePath(homeId), { method: "DELETE" });
    return response.ok || response.status === 404;
  } catch {
    return false;
  }
}

/** A home on the server, with its newest version if it has one. */
export interface ServerHome {
  readonly id: string;
  readonly name: string;
  readonly newest?: { readonly id: string; readonly at: string } | undefined;
}

let keptOnServer: "disk" | "memory" | undefined;

/**
 * Where the server keeps the homes, as its last answer said: "memory" when it
 * has no data folder, so everything is gone after a restart (#685).
 */
export function serverKeeps(): "disk" | "memory" | undefined {
  return keptOnServer;
}

/** The homes on the server; undefined where this copy of DomusVox has no server. */
export async function serverHomes(): Promise<readonly ServerHome[] | undefined> {
  const body = await getJson("./api/homes");
  const answer = body as { homes?: unknown; kept?: unknown } | undefined;
  if (answer?.kept === "memory" || answer?.kept === "disk") keptOnServer = answer.kept;
  const homes = answer?.homes;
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
  movedListeners.clear();
  notSent.clear();
  sentListeners.clear();
  noServer = false;
}
