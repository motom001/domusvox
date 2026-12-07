/**
 * What DomusVox works out, for the smart home (#533, epic #540): Home
 * Assistant, Homey and MQTT read it here. A hub pairs like a tablet
 * (POST /api/pair/hub) and gets the same rights: its role, and later its flats.
 *
 *   GET /api/export?home=<id>          { home, entries }                      (view)
 *   GET /api/export/events?home=<id>   Server-Sent Events: "entries" first,
 *                                      then "changed" { entries, removed }    (view)
 *
 * Without ?home the server's only home is meant; with several it must be
 * named, or the hub's start home is used. Only DomusVox's own results go
 * out, never a raw device value (exportEntries in the core).
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  changedEntries,
  dayOf,
  exportEntries,
  ifcxToHouse,
  MAIN_BRANCH,
  removedKeys,
  type DeviceStates,
  type ExportEntry,
  type ExportGroup,
  type House,
  type LayerStore,
} from "@domusvox/core";
import type { Requester } from "./access.ts";
import { sendJson } from "./server.ts";

/** How often a stream looks again without a change from the devices: a new house version, a new day. */
export const RECHECK_MS = 30_000;

export interface ExportSources {
  /** The ids of the homes on the server. */
  homes(): Promise<readonly string[]>;
  /** The newest house of a home; undefined if it has none yet. */
  house(homeId: string): Promise<House | undefined>;
  /** The devices' states right now, by DomusVox device id. */
  states(): DeviceStates;
  /** Calls back when a device state changed; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** The groups ticked in the Workbench (#534); default: status and maintenance. */
  groups?(): readonly ExportGroup[];
  /**
   * The rooms this requester may see in this house, or undefined for the
   * whole house. Flats (#499) plug in here.
   */
  roomsFor?(requester: Requester, house: House): ReadonlySet<string> | undefined;
  /** Today; default the server's local date. */
  today?(): string;
}

/** The home a request means, or a reason why there is none. */
async function homeOf(
  url: URL,
  requester: Requester,
  sources: ExportSources,
): Promise<{ id: string } | { error: string; status: number }> {
  const homes = await sources.homes();
  const asked = url.searchParams.get("home") ?? requester.tablet?.start.home;
  if (asked) {
    return homes.includes(asked) ? { id: asked } : { error: "No such home.", status: 404 };
  }
  if (homes.length === 1 && homes[0]) return { id: homes[0] };
  return homes.length === 0
    ? { error: "There is no home on this server yet.", status: 404 }
    : { error: "Name the home: ?home=<id>.", status: 400 };
}

async function entriesFor(
  homeId: string,
  requester: Requester,
  sources: ExportSources,
): Promise<ExportEntry[]> {
  const house = await sources.house(homeId);
  if (!house) return [];
  const rooms = sources.roomsFor?.(requester, house);
  return exportEntries({
    house,
    states: sources.states(),
    today: sources.today?.() ?? dayOf(new Date()),
    ...(rooms && { rooms }),
    ...(sources.groups && { groups: sources.groups() }),
  });
}

/** Answers /api/export and /api/export/events; false for every other path. Call accessGate() first. */
export async function handleExportRequest(
  req: IncomingMessage,
  res: ServerResponse,
  sources: ExportSources,
  requester: Requester,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://domusvox");
  const path = url.pathname;
  if (path !== "/api/export" && path !== "/api/export/events") return false;
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { error: "Not allowed." }, headers);
    return true;
  }
  const home = await homeOf(url, requester, sources);
  if ("error" in home) {
    sendJson(res, home.status, { error: home.error }, headers);
    return true;
  }

  if (path === "/api/export") {
    const entries = await entriesFor(home.id, requester, sources);
    sendJson(res, 200, { home: home.id, entries }, { ...headers, "Cache-Control": "no-store" });
    return true;
  }

  res.writeHead(200, {
    ...headers,
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store",
    Connection: "keep-alive",
  });
  const send = (event: string, data: unknown) =>
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  let last = await entriesFor(home.id, requester, sources);
  send("entries", { home: home.id, entries: last });

  // One check at a time; a change during a check asks for one more.
  const run = { checking: false, again: false };
  // A function, so the check after an await reads the flag as it is then.
  const more = (): boolean => run.again;
  const check = async () => {
    if (run.checking) {
      run.again = true;
      return;
    }
    run.checking = true;
    try {
      do {
        run.again = false;
        const now = await entriesFor(home.id, requester, sources);
        const entries = changedEntries(last, now);
        const removed = removedKeys(last, now);
        last = now;
        if (entries.length > 0 || removed.length > 0) send("changed", { entries, removed });
      } while (more());
    } catch {
      // A house that cannot be read right now: try again on the next change.
    } finally {
      run.checking = false;
    }
  };
  const unsubscribe = sources.subscribe(() => void check());
  const recheck = setInterval(() => void check(), RECHECK_MS);
  const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), 25_000);
  req.on("close", () => {
    unsubscribe();
    clearInterval(recheck);
    clearInterval(keepAlive);
  });
  return true;
}

/** Reads the newest house on main of each home, keeping the last one read per home. */
export class NewestHouses {
  readonly #storeFor: (homeId: string) => LayerStore;
  readonly #kept = new Map<string, { readonly id: string; readonly house: House }>();

  constructor(storeFor: (homeId: string) => LayerStore) {
    this.#storeFor = storeFor;
  }

  async house(homeId: string): Promise<House | undefined> {
    const store = this.#storeFor(homeId);
    const id = (await store.history(MAIN_BRANCH))[0]?.id;
    if (!id) return undefined;
    const kept = this.#kept.get(homeId);
    if (kept?.id === id) return kept.house;
    const layers = await store.layers(id);
    if (layers.length === 0) return undefined;
    const house = ifcxToHouse(layers.map((l) => l.file));
    this.#kept.set(homeId, { id, house });
    return house;
  }
}
