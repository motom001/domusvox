/**
 * What DomusVox works out, for the smart home (#533, epic #540): Home
 * Assistant, Homey and MQTT read it here. A hub pairs like a tablet
 * (POST /api/pair/hub) and gets the same rights: its role, and later its flats.
 *
 *   GET /api/export?home=<id>          { home, entries }                      (view)
 *   GET /api/export/events?home=<id>   Server-Sent Events: "entries" first,
 *                                      then "changed" { entries, removed }    (view)
 *   GET /api/export/settings?home=<id> { groups, kept }                       (set up)
 *   PUT /api/export/settings?home=<id> { groups }: what goes out (#534, #600) (set up)
 *   POST /api/export/actions?home=<id> what a hub may do (#537, #538)        (switch)
 *     { action: "maintenance_done", entry, date? }         → 200 { done, date }
 *     { action: "tablet_command", tablet, command }        → 202 { sent }
 *     { action: "tablet_start_view", tablet, view }        → 200 { view }    (set up)
 *
 * A hub acts only on what it reads: a maintenance entry or a tablet that is
 * not in its export (another flat, a group not ticked) is unknown to it.
 *
 * Without ?home the server's only home is meant; with several it must be
 * named, or the hub's start home is used. Only DomusVox's own results go
 * out, never a raw device value (exportEntries in the core).
 */
/* The settings file is the configured data folder plus a fixed name, never text from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdir, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname } from "node:path";
import {
  changedEntries,
  dayOf,
  houseToIfcx,
  isDay,
  markMaintenanceDone,
  TABLET_VIEWS,
  type ClimateHistory,
  type ExportTablet,
  type TabletView,
  DEFAULT_EXPORT_GROUPS,
  EXPORT_GROUPS,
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
import { tabletKey, type Requester } from "./access.ts";
import { readJson, sameOrigin, sendJson } from "./server.ts";
import { readSealed, seal } from "./sealed.ts";
import { TABLET_ACTIONS, type TabletAction } from "./tablet-care.ts";
import { allows } from "./tablets.ts";
import { SAVE_ORDER, type ZoneGuard } from "./zones-access.ts";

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
  /** The groups ticked in the Workbench for a home (#534, #600); default: status and maintenance. */
  groups?(homeId: string): readonly ExportGroup[];
  /**
   * The rooms this requester may see in this house, or undefined for the
   * whole house. Flats (#499) plug in here.
   */
  roomsFor?(requester: Requester, house: House): ReadonlySet<string> | undefined;
  /** Today; default the server's local date. */
  today?(): string;
  /** The paired tablets, not the hubs (#537, #538). */
  tablets?(): readonly ExportTablet[];
  /** The humidity of the last hours, for airing trends and the mould estimate. */
  readonly history?: ClimateHistory;
  /** What a hub may do; without it /api/export/actions answers 404. */
  readonly actions?: ExportActions;
}

/** What hubs may do in DomusVox (#537, #538): never more than a tablet with the same role. */
export interface ExportActions {
  /** Notes a maintenance as done on main; false if the home has no such entry. */
  maintenanceDone(homeId: string, entryId: string, date: string, by: string): Promise<boolean>;
  /** Sends a command to a tablet; false if it is not online. */
  tabletCommand(tabletId: string, command: TabletAction): boolean;
  /** Sets where a tablet opens. */
  tabletStartView(tabletId: string, view: TabletView): Promise<void>;
}

/** Notes a maintenance as done in the newest house on main, as a new version from this hub. */
export async function maintenanceDoneOnMain(
  guard: ZoneGuard,
  homeId: string,
  entryId: string,
  date: string,
  by: string,
): Promise<boolean> {
  let found = false;
  await guard.commit(homeId, (house) => {
    const entry = house?.memory?.find((e) => e.id === entryId && e.kind === "maintenance");
    if (!house || !entry) return Promise.resolve(undefined);
    found = true;
    const layers = houseToIfcx(markMaintenanceDone(house, entryId, { date }), { id: homeId });
    return Promise.resolve({
      origin: by,
      message: `Maintenance done: ${entryId}`,
      layers: SAVE_ORDER.map((name) => ({ name, file: layers[name] })),
    });
  });
  return found;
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
    ...(sources.groups && { groups: sources.groups(homeId) }),
    ...(sources.tablets && { tablets: sources.tablets() }),
    ...(sources.history && { history: sources.history }),
  });
}

/** Answers POST /api/export/actions; the requester may switch (accessGate). */
async function handleAction(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  sources: ExportSources,
  requester: Requester,
  headers: Readonly<Record<string, string>>,
): Promise<true> {
  const answer = (status: number, body: unknown): true => {
    sendJson(res, status, body, headers);
    return true;
  };
  const actions = sources.actions;
  if (!actions) return answer(404, { error: "Not here." });
  if (req.method !== "POST") return answer(405, { error: "Not allowed." });
  // Only a hub's own key counts, never a browser's cookie: no page can make a tablet act.
  if (!requester.open && !req.headers.authorization?.startsWith("Bearer ")) {
    return answer(403, { error: "Only with the hub's key." });
  }
  if (requester.open && !tabletKey(req) && !sameOrigin(req)) {
    return answer(403, { error: "Only from DomusVox itself." });
  }
  const home = await homeOf(url, requester, sources);
  if ("error" in home) return answer(home.status, { error: home.error });
  const data = (await readJson(req)) as Record<string, unknown> | undefined;
  const seen = new Set((await entriesFor(home.id, requester, sources)).map((e) => e.key));
  const id = (value: unknown) =>
    typeof value === "string" && /^[\w-]{1,64}$/u.test(value) ? value : undefined;

  if (data?.action === "maintenance_done") {
    const entry = id(data.entry);
    const date = data.date === undefined ? (sources.today?.() ?? dayOf(new Date())) : data.date;
    if (!entry || !isDay(date))
      return answer(400, { error: "Not an action DomusVox understands." });
    if (!seen.has(`maintenance.${entry}.status`)) return answer(404, { error: "No such entry." });
    const by = requester.person?.name ?? requester.tablet?.name ?? "hub";
    if (!(await actions.maintenanceDone(home.id, entry, date, by))) {
      return answer(404, { error: "No such entry." });
    }
    return answer(200, { done: entry, date });
  }
  if (data?.action === "tablet_command" || data?.action === "tablet_start_view") {
    const tablet = id(data.tablet);
    if (!tablet) return answer(400, { error: "Not an action DomusVox understands." });
    if (!seen.has(`tablet.${tablet}.online`)) return answer(404, { error: "No such tablet." });
    if (data.action === "tablet_command") {
      if (!TABLET_ACTIONS.includes(data.command as TabletAction)) {
        return answer(400, { error: "Not a command DomusVox understands." });
      }
      if (!actions.tabletCommand(tablet, data.command as TabletAction)) {
        return answer(409, { error: "This tablet is not online.", reason: "offline" });
      }
      return answer(202, { sent: data.command });
    }
    // Where a tablet opens is set up, as in the Workbench.
    if (!allows(requester.role, "setup")) {
      return answer(403, { error: "Only a hub that may set up changes this." });
    }
    if (!TABLET_VIEWS.includes(data.view as TabletView)) {
      return answer(400, { error: "Not a view DomusVox knows." });
    }
    await actions.tabletStartView(tablet, data.view as TabletView);
    return answer(200, { view: data.view });
  }
  return answer(400, { error: "Not an action DomusVox understands." });
}

/**
 * Which groups go to the smart home (#534), chosen in the Workbench for each
 * home (#600) and kept in the data folder (integrations/export.json); in
 * memory without one. A home without a choice of its own takes the one made
 * before there was a choice per home, or the default.
 */
export class ExportSettings {
  #groups: readonly ExportGroup[] = DEFAULT_EXPORT_GROUPS;
  readonly #homes = new Map<string, readonly ExportGroup[]>();
  #kept: "disk" | "memory" = "memory";
  #saving: Promise<void> = Promise.resolve();

  constructor(private readonly file?: string) {}

  async load(): Promise<"disk" | "memory"> {
    if (!this.file) return this.#kept;
    try {
      await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
      this.#kept = "disk";
    } catch {
      return this.#kept;
    }
    try {
      const data = JSON.parse(await readSealed(this.file)) as {
        groups?: unknown;
        homes?: unknown;
      };
      const groups = parseGroups(data.groups);
      if (groups) this.#groups = groups;
      if (typeof data.homes === "object" && data.homes !== null) {
        for (const [home, value] of Object.entries(data.homes)) {
          const own = parseGroups(value);
          if (own && HOME_ID.test(home)) this.#homes.set(home, own);
        }
      }
    } catch {
      // Nothing chosen yet: the default.
    }
    return this.#kept;
  }

  /** The groups of a home; without one, the choice for every home without its own. */
  groups(homeId?: string): readonly ExportGroup[] {
    return (homeId !== undefined ? this.#homes.get(homeId) : undefined) ?? this.#groups;
  }

  keptOn(): "disk" | "memory" {
    return this.#kept;
  }

  /** Sets the groups of a home, or without one the choice for every home without its own. */
  async set(groups: readonly ExportGroup[], homeId?: string): Promise<void> {
    if (homeId !== undefined && HOME_ID.test(homeId)) this.#homes.set(homeId, groups);
    else this.#groups = groups;
    const file = this.file;
    if (!file || this.#kept !== "disk") return;
    const homes = Object.fromEntries([...this.#homes].sort(([a], [b]) => a.localeCompare(b)));
    const text = `${JSON.stringify({ groups: this.#groups, homes }, null, 2)}\n`;
    this.#saving = this.#saving
      .catch(() => undefined)
      .then(async () => {
        await writeFile(`${file}.tmp`, seal(text), { mode: 0o600 });
        await rename(`${file}.tmp`, file);
      });
    await this.#saving;
  }
}

const HOME_ID = /^[a-z0-9-]{1,40}$/u;

/** Known groups, each once, in their usual order; undefined if it is not a list of them. */
export function parseGroups(value: unknown): ExportGroup[] | undefined {
  if (!Array.isArray(value)) return undefined;
  if (!value.every((g) => EXPORT_GROUPS.includes(g as ExportGroup))) return undefined;
  return EXPORT_GROUPS.filter((g) => value.includes(g));
}

/** Answers /api/export, /api/export/events and /api/export/settings; false for every other path. Call accessGate() first. */
export async function handleExportRequest(
  req: IncomingMessage,
  res: ServerResponse,
  sources: ExportSources,
  requester: Requester,
  headers: Readonly<Record<string, string>> = {},
  settings?: ExportSettings,
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://domusvox");
  const path = url.pathname;
  if (path === "/api/export/settings" && settings) {
    // Each home has its own choice (#600); ?home=<id> names it.
    const asked = url.searchParams.get("home") ?? undefined;
    const home = asked !== undefined && HOME_ID.test(asked) ? asked : undefined;
    if (req.method === "GET" || req.method === "HEAD") {
      sendJson(res, 200, { groups: settings.groups(home), kept: settings.keptOn() }, headers);
      return true;
    }
    if (req.method !== "PUT") {
      sendJson(res, 405, { error: "Not allowed." }, headers);
      return true;
    }
    if (!sameOrigin(req)) {
      sendJson(res, 403, { error: "Changes are only accepted from DomusVox itself." }, headers);
      return true;
    }
    const groups = parseGroups(((await readJson(req)) as { groups?: unknown } | undefined)?.groups);
    if (!groups) {
      sendJson(res, 400, { error: "Not a choice DomusVox understands." }, headers);
      return true;
    }
    await settings.set(groups, home);
    sendJson(res, 200, { groups, kept: settings.keptOn() }, headers);
    return true;
  }
  if (path === "/api/export/actions") {
    return handleAction(req, res, url, sources, requester, headers);
  }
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
