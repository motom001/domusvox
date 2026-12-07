/**
 * Rights per zone on the server (#500, D68). A tablet with a scope sees one
 * home and in it only the rooms of its zones, an allow list: what is in none
 * of its zones, it does not see, so a new room or device stays hidden until
 * someone puts it into a zone. The pages hide the rest too, but the check is
 * here, on every request:
 *
 *   GET /api/homes                        only the tablet's home
 *   GET /api/homes/<home>/versions/<id>   the house cut down to the zones' rooms
 *   other homes, export.ifcx              refused
 *   GET /api/devices, events              only devices placed in the zones' rooms
 *   commands, camera pictures             only devices in a zone it may switch in
 *
 * Call it after accessGate() and before the other handlers. A tablet unlocked
 * with the PIN may set up the whole house for that time, so no scope applies.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  MAIN_BRANCH,
  houseForRooms,
  houseToIfcx,
  ifcxToHouse,
  roomsInZones,
  type House,
  type HouseLayers,
  type LayerStore,
  type LayerVersion,
} from "@domusvox/core";
import type { Requester } from "./access.ts";
import type { HomeDirectory } from "./home-directory.ts";
import type { HubStatus } from "./messages.ts";
import {
  parseCommand,
  readJson,
  sameOrigin,
  sendJson,
  sendPicture,
  type DeviceHub,
} from "./server.ts";
import type { TabletScope } from "./tablets.ts";

/** The layers in stack order, as the pages send them: built first, the DomusVox layer last. */
const LAYER_ORDER: readonly (keyof HouseLayers)[] = [
  "built",
  "furnishing",
  "smartHome",
  "memory",
  "electrical",
  "network",
  "domusvox",
];

/** How often an open event stream looks again which devices its tablet may see. */
export const RECHECK_MS = 30_000;

/** The devices a tablet may see and switch, by DomusVox device id. */
export interface DeviceRights {
  readonly see: ReadonlySet<string>;
  readonly switch: ReadonlySet<string>;
}

const NONE: DeviceRights = { see: new Set(), switch: new Set() };

/** The rooms a scope covers in a house: to see, and to switch in. */
export function roomsOfScope(
  house: House,
  scope: TabletScope,
): { see: Set<string>; switch: Set<string> } {
  return {
    see: roomsInZones(
      house,
      scope.zones.map((z) => z.zone),
    ),
    switch: roomsInZones(
      house,
      scope.zones.filter((z) => z.role === "switch").map((z) => z.zone),
    ),
  };
}

/** The devices of a house in these rooms. */
function devicesIn(house: House, rooms: ReadonlySet<string>): Set<string> {
  return new Set(house.household.devices.filter((d) => rooms.has(d.roomId)).map((d) => d.id));
}

/** Only the devices a tablet may see; the systems' own floors and rooms stay out. */
export function statusFor(status: HubStatus, rights: DeviceRights): HubStatus {
  return {
    sources: status.sources,
    devices: status.devices.filter((d) => rights.see.has(d.id)),
  };
}

/** Reads the houses of the server's homes, the newest one of each kept in memory. */
export class ZoneGuard {
  readonly #storeFor: (homeId: string) => LayerStore;
  readonly #newest = new Map<string, { readonly id: string; readonly house: House }>();

  constructor(storeFor: (homeId: string) => LayerStore) {
    this.#storeFor = storeFor;
  }

  /** The house of a version, or of the newest version on main; undefined if there is none. */
  async house(homeId: string, versionId?: string): Promise<House | undefined> {
    const store = this.#storeFor(homeId);
    const id = versionId ?? (await store.history(MAIN_BRANCH))[0]?.id;
    if (!id) return undefined;
    const kept = this.#newest.get(homeId);
    if (kept?.id === id) return kept.house;
    const layers = await store.layers(id);
    if (layers.length === 0) return undefined;
    const house = ifcxToHouse(layers.map((l) => l.file));
    if (!versionId) this.#newest.set(homeId, { id, house });
    return house;
  }

  /** What the store knows about a version: when, from where. */
  version(homeId: string, versionId: string): Promise<LayerVersion | undefined> {
    return this.#storeFor(homeId).version(versionId);
  }

  /** The devices a scope may see and switch, in the newest house of its home. */
  async rights(scope: TabletScope): Promise<DeviceRights> {
    const house = await this.house(scope.home).catch(() => undefined);
    if (!house) return NONE;
    const rooms = roomsOfScope(house, scope);
    return { see: devicesIn(house, rooms.see), switch: devicesIn(house, rooms.switch) };
  }
}

/** The scope that limits this request, or undefined for the whole house. */
export function scopeOf(requester: Requester): TabletScope | undefined {
  return requester.unlockedUntil ? undefined : requester.tablet?.scope;
}

/**
 * Answers what a tablet with rights per zone asks under /api/homes and
 * /api/devices. Returns false for everything else and for every request
 * without a scope, so the usual handlers answer it.
 */
export async function handleScopedRequest(
  req: IncomingMessage,
  res: ServerResponse,
  requester: Requester,
  guard: ZoneGuard,
  hub: DeviceHub,
  directory: HomeDirectory | undefined,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const scope = scopeOf(requester);
  if (!scope) return false;
  const url = new URL(req.url ?? "/", "http://domusvox");
  const path = url.pathname;
  const method = req.method ?? "GET";
  const reading = method === "GET" || method === "HEAD";

  if (path === "/api/homes" || path === "/api/homes/") {
    if (!reading) return false;
    const listed = (await directory?.list())?.find((h) => h.id === scope.home);
    const house = await guard.house(scope.home).catch(() => undefined);
    const homes = house || listed ? [{ id: scope.home, name: listed?.name ?? scope.home }] : [];
    sendJson(res, 200, { homes }, headers);
    return true;
  }

  if (path === "/api/export" || path.startsWith("/api/export/")) {
    // The export filters rooms itself (roomsFor); here only another home is refused.
    const asked = url.searchParams.get("home");
    if (asked && asked !== scope.home) {
      sendJson(res, 404, { error: "No such home." }, headers);
      return true;
    }
    if (!asked) url.searchParams.set("home", scope.home);
    req.url = `${url.pathname}${url.search}`;
    return false;
  }

  if (path.startsWith("/api/homes/")) {
    const rest = path.slice("/api/homes/".length);
    const homeId = rest.split("/")[0] ?? "";
    if (homeId !== scope.home) {
      sendJson(res, 404, { error: "No such home." }, headers);
      return true;
    }
    if (path.endsWith("/export.ifcx")) {
      sendJson(res, 403, { error: "This tablet may not do that." }, headers);
      return true;
    }
    const version = /^[^/]+\/versions\/([\w-]+)$/u.exec(rest)?.[1];
    if (!version || !reading) return false;
    const info = await guard.version(scope.home, version).catch(() => undefined);
    const house = info && (await guard.house(scope.home, info.id).catch(() => undefined));
    if (!info || !house) {
      sendJson(res, 404, { error: "No such version." }, headers);
      return true;
    }
    const part = houseForRooms(house, roomsOfScope(house, scope).see);
    const layers = houseToIfcx(part, { id: scope.home });
    sendJson(
      res,
      200,
      {
        version: info,
        layers: LAYER_ORDER.map((name) => ({ name, file: layers[name] })),
      },
      headers,
    );
    return true;
  }

  if (path !== "/api/devices" && !path.startsWith("/api/devices/")) return false;

  if (path === "/api/devices" && method === "GET") {
    sendJson(res, 200, statusFor(hub.status(), await guard.rights(scope)), headers);
    return true;
  }

  if (path === "/api/devices/events" && method === "GET") {
    let rights = await guard.rights(scope);
    res.writeHead(200, {
      ...headers,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    const sendStatus = (status: HubStatus) =>
      res.write(`event: status\ndata: ${JSON.stringify(statusFor(status, rights))}\n\n`);
    sendStatus(hub.status());
    const unsubscribe = hub.subscribe((event) => {
      if (event.type === "status") sendStatus(event.status);
      else if (rights.see.has(event.failed.deviceId)) {
        res.write(`event: command\ndata: ${JSON.stringify(event.failed)}\n\n`);
      }
    });
    // A room put into another zone takes effect on open streams too.
    const recheck = setInterval(() => {
      void guard.rights(scope).then((next) => {
        rights = next;
      });
    }, RECHECK_MS);
    const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), 25_000);
    req.on("close", () => {
      clearInterval(recheck);
      clearInterval(keepAlive);
      unsubscribe();
    });
    return true;
  }

  const refuse = () => {
    sendJson(res, 403, { error: "This tablet may not do that." }, headers);
  };

  if (path === "/api/devices/command" && method === "POST") {
    if (!sameOrigin(req)) {
      sendJson(res, 403, { error: "Commands are only accepted from DomusVox itself." }, headers);
      return true;
    }
    const command = parseCommand(await readJson(req));
    if (!command) {
      sendJson(res, 400, { error: "Not a command DomusVox understands." }, headers);
      return true;
    }
    if (!(await guard.rights(scope)).switch.has(command.deviceId)) {
      refuse();
      return true;
    }
    const id = hub.execute(command);
    if (!id) {
      sendJson(res, 404, { error: "No smart home system knows this device." }, headers);
      return true;
    }
    sendJson(res, 202, { id }, headers);
    return true;
  }

  const picture = /^\/api\/devices\/([a-z0-9-]+)\/(picture|live)$/u.exec(path);
  if (picture && method === "GET") {
    const deviceId = picture[1] ?? "";
    if (!(await guard.rights(scope)).switch.has(deviceId)) {
      refuse();
      return true;
    }
    await sendPicture(res, hub, deviceId, picture[2] === "live", headers);
    return true;
  }
  return false;
}
