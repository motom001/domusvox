/**
 * A tablet belongs to the home it hangs in: it sees and changes that
 * home only, whatever its role and also while unlocked with the PIN. A
 * tablet with rights per flat (#500) belongs to the home of its flats; the
 * flats themselves are checked in zones-access.ts.
 *
 * homeFence() runs after accessGate() and before the handlers of the homes,
 * devices, smart home systems, export and network: it refuses another home
 * with 404, as if it did not exist, and names the tablet's own home where a
 * request leaves it out. The tablets of other homes are hidden in access.ts;
 * AI keys, which reach every home, stay with devices for every home.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { fenceOf, type Requester } from "./access.ts";
import type { HomeDirectory } from "./home-directory.ts";
import {
  parseCommand,
  readJson,
  sameOrigin,
  sendJson,
  sendPicture,
  type DeviceHub,
} from "./server.ts";

/** Paths that answer for one home with ?home=<id>, and for every home without it. */
const PER_HOME = ["/api/devices", "/api/sources", "/api/export", "/api/network"];

function perHome(path: string): boolean {
  return PER_HOME.some((p) => path === p || path.startsWith(`${p}/`));
}

/** The home directory as a tablet of one home sees it: that home only. */
export function fencedDirectory(directory: HomeDirectory, home: string | undefined): HomeDirectory {
  if (home === undefined) return directory;
  return {
    list: async () => (await directory.list()).filter((h) => h.id === home),
    put: (id, name) => directory.put(id, name),
    remove: (id) => (id === home ? directory.remove(id) : Promise.resolve()),
  };
}

/**
 * Answers what a tablet of one home may not reach (another home, a device
 * of another home) and returns true; returns false, with ?home= set to the
 * tablet's home where it was left out, for the usual handlers.
 */
export async function homeFence(
  req: IncomingMessage,
  res: ServerResponse,
  requester: Requester,
  hub: DeviceHub,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const home = fenceOf(requester);
  if (home === undefined) return false;
  const url = new URL(req.url ?? "/", "http://domusvox");
  const path = url.pathname;
  const noSuchHome = () => {
    sendJson(res, 404, { error: "No such home." }, headers);
    return true;
  };

  if (path.startsWith("/api/homes/")) {
    const id = path.slice("/api/homes/".length).split("/")[0] ?? "";
    let asked: string;
    try {
      asked = decodeURIComponent(id);
    } catch {
      return noSuchHome();
    }
    return asked === home ? false : noSuchHome();
  }
  // AI keys reach every home (#497), and so do the documents for all homes, such as
  // the contacts (#685): they are set up for DomusVox as a whole.
  if (
    path === "/api/ai-keys" ||
    path.startsWith("/api/ai-keys/") ||
    path.startsWith("/api/docs/")
  ) {
    sendJson(res, 403, { error: "This tablet belongs to one home.", reason: "otherHome" }, headers);
    return true;
  }
  // Creating another home is setting up DomusVox as a whole.
  if (
    (path === "/api/homes" || path === "/api/homes/") &&
    req.method !== "GET" &&
    req.method !== "HEAD"
  ) {
    sendJson(
      res,
      403,
      { error: "This tablet belongs to another home.", reason: "otherHome" },
      headers,
    );
    return true;
  }
  if (!perHome(path)) return false;

  const asked = url.searchParams.getAll("home");
  if (asked.some((h) => h !== home)) return noSuchHome();
  if (asked.length === 0) {
    url.searchParams.set("home", home);
    req.url = `${url.pathname}${url.search}`;
  }

  // Devices are named by their id alone: only those of the tablet's home.
  const ofHome = (deviceId: string) => hub.status(home).devices.some((d) => d.id === deviceId);
  if (path === "/api/devices/command" && req.method === "POST") {
    if (!sameOrigin(req)) {
      sendJson(res, 403, { error: "Commands are only accepted from DomusVox itself." }, headers);
      return true;
    }
    const command = parseCommand(await readJson(req));
    if (!command) {
      sendJson(res, 400, { error: "Not a command DomusVox understands." }, headers);
      return true;
    }
    const id = ofHome(command.deviceId) ? hub.execute(command) : undefined;
    if (!id) {
      sendJson(res, 404, { error: "No smart home system knows this device." }, headers);
      return true;
    }
    sendJson(res, 202, { id }, headers);
    return true;
  }
  const picture = /^\/api\/devices\/([a-z0-9-]+)\/(picture|live)$/u.exec(path);
  if (picture && req.method === "GET") {
    const deviceId = picture[1] ?? "";
    if (!ofHome(deviceId)) {
      sendJson(res, 404, { error: "This device has no picture." }, headers);
      return true;
    }
    await sendPicture(res, hub, deviceId, picture[2] === "live", headers);
    return true;
  }
  return false;
}
