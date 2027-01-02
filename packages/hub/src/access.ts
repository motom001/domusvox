/**
 * Who may do what on the DomusVox server (#413, #414, D61).
 *
 *   GET    /api/me                  { open, role, tablet? }: what this browser may do
 *   POST   /api/pair                { code, start? }: pairs this browser, sets its key as cookie
 *   POST   /api/pair/hub            { code, home? }: pairs a smart home hub, its key in the answer (#533)
 *   POST   /api/pair/hub/request    { name }: a hub asks to be let in, no code (#749);
 *                                   answers { id, token, expires }
 *   POST   /api/pair/hub/request/<id>  { token }: what became of it: 202 pending,
 *                                   201 { tablet, key } once, 403 denied, 410 expired
 *   GET    /api/tablets             the paired tablets                       (set up)
 *   GET    /api/tablets/requests    hubs that wait to be let in              (set up)
 *   POST   /api/tablets/requests/<id>  { role, home? }: lets a hub in       (set up)
 *   DELETE /api/tablets/requests/<id>  turns a hub away                    (set up)
 *   POST   /api/tablets/pairings    { name, role, kind?, home? }: a code for a new tablet or hub (set up)
 *                                   home: the home it will belong to, needed unless it sets up
 *   DELETE /api/tablets/pairings/<code>  drops a code that was not used     (set up)
 *   PATCH  /api/tablets/<id>        { name?, role?, home?, start?, scope? } (set up)
 *                                   home: a home id, or null for every home (set up only)
 *                                   scope: { home, zones: [{ zone, role }] } or null (#500)
 *
 * A tablet that belongs to a home (its home, or the home of its flats) sees
 * and pairs only the tablets of that home here; homeFence() keeps it out of
 * every other home.
 *   DELETE /api/tablets/<id>        removes a tablet, its key stops working  (set up)
 *
 * accessGate() runs before every other handler: while no tablet is paired
 * everyone may do everything, as before; from the first tablet on, every
 * request under /api/ and /plan/ needs a tablet whose role allows it.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { docRole } from "./docs-names.ts";
import { readJson, sameOrigin, sendJson } from "./server.ts";
import {
  allows,
  cleanName,
  homeOfTablet,
  isRole,
  KEY_PREFIX,
  parseHome,
  parseScope,
  parseStart,
  setsUpZones,
  type Role,
  type TabletInfo,
  type TabletRegistry,
  type TabletScope,
  type TabletStart,
} from "./tablets.ts";
import type { PersonInfo, PersonRegistry, SessionInfo } from "./persons.ts";

/** The cookie that carries a browser's device key; page scripts cannot read it. */
export const KEY_COOKIE = "domusvox_tablet";
/** Ten years: a tablet stays paired until it is removed. */
const COOKIE_SECONDS = 10 * 365 * 24 * 3600;

/**
 * Who makes a request (#683, D73): a paired tablet, or a signed-in person.
 * Other parts of the server key what belongs to someone by `id` within `kind`.
 */
export interface Principal {
  readonly kind: "tablet" | "person";
  readonly id: string;
}

/** What this request is allowed: the role, and the tablet if it is a paired one. */
export interface Requester {
  /** No tablet paired yet: everyone may do everything. */
  readonly open: boolean;
  readonly role: Role | undefined;
  readonly tablet?: TabletInfo | undefined;
  /** Who makes the request; missing for an unknown browser while the server is open. */
  readonly principal?: Principal | undefined;
  /** The signed-in person (#683); their role, home and zones count, not the tablet's. */
  readonly person?: PersonInfo | undefined;
  readonly session?: SessionInfo | undefined;
  /** A PIN unlocks the Workbench on the wall (#129). */
  readonly pinSet?: boolean;
  /** This tablet was unlocked with the PIN and may set up until then. */
  readonly unlockedUntil?: string;
}

/** The device key of a request: "Authorization: Bearer dvx_…" or the cookie. */
export function tabletKey(req: IncomingMessage): string | undefined {
  const auth = req.headers.authorization;
  if (auth?.startsWith(`Bearer ${KEY_PREFIX}`)) return auth.slice("Bearer ".length).trim();
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === KEY_COOKIE) return value.join("=");
  }
  return undefined;
}

/**
 * The one home a request may reach, or undefined for every home: a tablet
 * that belongs to a home stays in it, also while unlocked with the PIN.
 */
export function fenceOf(requester: Requester): string | undefined {
  if (requester.person) return requester.person.scope?.home ?? requester.person.home;
  return homeOfTablet(requester.tablet);
}

/** The zones a request is limited to: the person's, else the tablet's; none while unlocked by PIN. */
export function scopeOfRequester(requester: Requester): TabletScope | undefined {
  if (requester.unlockedUntil) return undefined;
  return requester.person ? requester.person.scope : requester.tablet?.scope;
}

/** The cookie that carries a person's session token (#683). */
export const SESSION_COOKIE = "domusvox_session";

/** The value of one cookie of a request. */
export function cookieOf(req: IncomingMessage, wanted: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === wanted) return value.join("=");
  }
  return undefined;
}

/**
 * Who makes a request: a signed-in person (#683) wins over the tablet the
 * browser is; the server stays open while there is neither a tablet nor a person.
 */
export function whoIs(
  req: IncomingMessage,
  registry: TabletRegistry,
  persons?: PersonRegistry,
): Requester {
  const open = registry.isOpen() && (persons?.isEmpty() ?? true);
  const tablet = registry.authenticate(tabletKey(req));
  const signedIn = persons?.authenticate(cookieOf(req, SESSION_COOKIE));
  if (signedIn) {
    return {
      open,
      role: signedIn.role,
      ...(tablet && { tablet }),
      principal: { kind: "person", id: signedIn.person.id },
      person: signedIn.person,
      session: signedIn.session,
    };
  }
  return whoIsTablet(tablet, open);
}

function whoIsTablet(tablet: TabletInfo | undefined, open: boolean): Requester {
  if (tablet) {
    return { open, role: tablet.role, tablet, principal: { kind: "tablet", id: tablet.id } };
  }
  return { open, role: open ? "setup" : undefined };
}

/**
 * The role a request needs, or undefined if anyone may make it (the pages
 * themselves, pairing, health check). Paths not named here under /api/ need
 * "setup", so a new interface is closed until it is listed.
 */
export function neededRole(method: string, url: string): Role | undefined {
  const path = url.split("?")[0] ?? "/";
  if (path === "/api/me" || path === "/api/pair" || path === "/api/pair/hub") return undefined;
  // A hub that asks to be let in has no key yet; someone who sets up answers (#749).
  if (path === "/api/pair/hub/request" || path.startsWith("/api/pair/hub/request/")) {
    return undefined;
  }
  // Signing in is how one gets a role; the routes check the session themselves (#683).
  if (path === "/api/auth" || path.startsWith("/api/auth/")) return undefined;
  // What DomusVox works out, for Home Assistant, Homey and MQTT (#533).
  if (path === "/api/export" || path === "/api/export/events") return "view";
  // A hub marks maintenance done and wakes tablets like a tablet that may switch (#537, #538).
  if (path === "/api/export/actions") return "switch";
  // What goes out at all is chosen in the Workbench: set up only (#534).
  // A tablet's own event stream and its reports (#416).
  if (path === "/api/me/events" || path === "/api/me/report") return "view";
  // The PIN for the Workbench on the wall (#129): asked and used by any paired tablet.
  if (path === "/api/pin" && method !== "GET" && method !== "HEAD") return "setup";
  if (path === "/api/pin" || path === "/api/pin/unlock" || path === "/api/pin/lock") return "view";
  if (path === "/plan" || path.startsWith("/plan/")) return "view";
  if (!path.startsWith("/api/")) return undefined;
  if (path === "/api/devices/command") return "switch";
  // Camera pictures show people: only tablets that may switch see them (#438).
  if (/^\/api\/devices\/[^/]+\/(picture|live)$/u.test(path)) return "switch";
  if (path === "/api/devices" || path.startsWith("/api/devices/")) return "view";
  if (path === "/api/overpass") return "view";
  // Where Ablago is, so every tablet can open a linked document; searching and connecting need "setup".
  if (path === "/api/ablago" && (method === "GET" || method === "HEAD")) return "view";
  // Deadlines of a linked folder show at the device like the rest of the house memory (#412).
  if (
    /^\/api\/ablago\/folders\/[^/]+\/deadlines$/u.test(path) &&
    (method === "GET" || method === "HEAD")
  ) {
    return "view";
  }
  // Documents the pages keep on the server (#685): most need "setup" to change.
  const doc = docRole(method, path);
  if (doc) return doc;
  if (path === "/api/homes" || path.startsWith("/api/homes/")) {
    return method === "GET" || method === "HEAD" ? "view" : "setup";
  }
  return "setup";
}

/**
 * True if the path of a request is written plainly: it starts with a single slash and has
 * no "." or ".." steps, no backslash and no fragment. Browsers, apps and hubs always send it
 * like this, and then every part of the server reads the same path from it.
 */
export function isPlainPath(url: string): boolean {
  const path = url.split("?")[0] ?? "";
  if (!path.startsWith("/") || path.startsWith("//") || /[\\#]/u.test(path)) return false;
  return !path.split("/").some((step) => /^(?:\.|%2e){1,2}$/iu.test(step));
}

/**
 * True for the one request that needs "setup" and a tablet that sets up a
 * flat (#506) may still make: saving a version of its own home. It goes on
 * to handleScopedRequest(), which takes from it only what lies in the flat.
 */
export function savesOwnFlat(method: string, url: string, requester: Requester): boolean {
  const scope = scopeOfRequester(requester);
  if (!scope || !setsUpZones(scope) || method !== "POST") return false;
  const path = url.split("?")[0] ?? "/";
  return path === `/api/homes/${encodeURIComponent(scope.home)}/versions`;
}

/** Whether this requester may unlock a door (#236): only with the role "setup". */
export function mayUnlock(requester: Requester): boolean {
  return requester.open || allows(requester.role, "setup");
}

/**
 * Answers a request the requester may not make (401 without a tablet, 403
 * with too small a role) or whose path is not plain (400) and returns true;
 * returns false if it may go on.
 */
export function accessGate(
  req: IncomingMessage,
  res: ServerResponse,
  requester: Requester,
  headers: Readonly<Record<string, string>> = {},
): boolean {
  if (!isPlainPath(req.url ?? "/")) {
    sendJson(res, 400, { error: "Not an address DomusVox understands." }, headers);
    return true;
  }
  const needed = neededRole(req.method ?? "GET", req.url ?? "/");
  if (!needed || allows(requester.role, needed)) return false;
  if (savesOwnFlat(req.method ?? "GET", req.url ?? "/", requester)) return false;
  if (!requester.role) {
    sendJson(res, 401, { error: "This device is not paired with DomusVox.", needed }, headers);
  } else {
    sendJson(res, 403, { error: "This tablet may not do that.", needed }, headers);
  }
  return true;
}

function keyCookie(req: IncomingMessage, key: string): string {
  const encrypted =
    (req.socket as { encrypted?: boolean }).encrypted === true ||
    req.headers["x-forwarded-proto"] === "https";
  return `${KEY_COOKIE}=${key}; Path=/; Max-Age=${COOKIE_SECONDS}; HttpOnly; SameSite=Strict${encrypted ? "; Secure" : ""}`;
}

interface Change {
  name?: string;
  role?: Role;
  home?: string | null;
  start?: TabletStart;
  scope?: TabletScope | null;
}

function parseChange(data: unknown): Change | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const d = data as Record<string, unknown>;
  const change: Change = {};
  if (d.name !== undefined) {
    const name = cleanName(d.name);
    if (!name) return undefined;
    change.name = name;
  }
  if (d.role !== undefined) {
    if (!isRole(d.role)) return undefined;
    change.role = d.role;
  }
  if (d.home !== undefined) {
    const home = d.home === null ? null : parseHome(d.home);
    if (home === undefined) return undefined;
    change.home = home;
  }
  if (d.start !== undefined) {
    const start = parseStart(d.start);
    if (!start) return undefined;
    change.start = start;
  }
  // Rights per zone (#500): { home, zones: [{ zone, role }] }, or null for the whole house.
  if (d.scope !== undefined) {
    const scope = parseScope(d.scope);
    if (scope === undefined) return undefined;
    change.scope = scope;
  }
  return change;
}

const PAIR_ERRORS = {
  unknown: "This code is not known. Check it or create a new one in the Workbench.",
  expired: "This code has expired. Create a new one in the Workbench.",
  blocked: "Too many wrong codes. Wait ten minutes and create a new code in the Workbench.",
} as const;

/**
 * Answers /api/me, /api/pair and /api/tablets. Returns false for every other
 * path. Call accessGate() first: /api/tablets needs "setup".
 */
export async function handleTabletRequest(
  req: IncomingMessage,
  res: ServerResponse,
  registry: TabletRegistry,
  requester: Requester,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const path = (req.url ?? "/").split("?")[0] ?? "/";
  const method = req.method ?? "GET";

  if (path === "/api/me") {
    if (method !== "GET") return notAllowed(res, headers);
    sendJson(
      res,
      200,
      {
        open: requester.open,
        role: requester.role ?? null,
        ...(requester.tablet && { tablet: requester.tablet }),
        ...(requester.person && { person: requester.person }),
        ...(requester.pinSet !== undefined && { pin: requester.pinSet }),
        ...(requester.unlockedUntil && { unlockedUntil: requester.unlockedUntil }),
      },
      headers,
    );
    return true;
  }

  if (path === "/api/pair") {
    if (method !== "POST") return notAllowed(res, headers);
    if (!sameOrigin(req)) return foreign(res, headers);
    const data = (await readJson(req)) as { code?: unknown; start?: unknown } | undefined;
    const start = parseStart(data?.start);
    if (typeof data?.code !== "string" || data.code.length > 40 || !start) {
      sendJson(res, 400, { error: "Please enter the code from the Workbench." }, headers);
      return true;
    }
    const result = await registry.pair(data.code, start);
    if (!result.ok) {
      sendJson(
        res,
        result.reason === "blocked" ? 429 : 400,
        {
          error: PAIR_ERRORS[result.reason],
          reason: result.reason,
        },
        headers,
      );
      return true;
    }
    sendJson(
      res,
      201,
      { tablet: result.tablet },
      {
        ...headers,
        "Set-Cookie": keyCookie(req, result.key),
      },
    );
    return true;
  }

  if (path === "/api/pair/hub") {
    // A hub is no browser page: the one-time code is what lets it in, and the
    // key comes back in the answer, once (#533).
    if (method !== "POST") return notAllowed(res, headers);
    const data = (await readJson(req)) as { code?: unknown; home?: unknown } | undefined;
    const start = parseStart(data?.home === undefined ? {} : { home: data.home });
    if (typeof data?.code !== "string" || data.code.length > 40 || !start) {
      sendJson(res, 400, { error: "Please enter the code from the Workbench." }, headers);
      return true;
    }
    const result = await registry.pair(data.code, start, "hub");
    if (!result.ok) {
      sendJson(
        res,
        result.reason === "blocked" ? 429 : 400,
        { error: PAIR_ERRORS[result.reason], reason: result.reason },
        headers,
      );
      return true;
    }
    sendJson(res, 201, { tablet: result.tablet, key: result.key }, headers);
    return true;
  }

  if (path === "/api/pair/hub/request") {
    if (method !== "POST") return notAllowed(res, headers);
    const data = (await readJson(req)) as { name?: unknown } | undefined;
    const name = cleanName(data?.name);
    if (!name) {
      sendJson(res, 400, { error: "A hub needs a name." }, headers);
      return true;
    }
    const request = registry.requestPairing(name, req.socket.remoteAddress ?? "");
    if (!request) {
      sendJson(
        res,
        429,
        { error: "Too many hubs are waiting. Answer them in the Workbench first.", reason: "busy" },
        headers,
      );
      return true;
    }
    sendJson(res, 202, request, headers);
    return true;
  }

  const asked = /^\/api\/pair\/hub\/request\/([\w-]{1,64})$/u.exec(path);
  if (asked?.[1]) {
    if (method !== "POST") return notAllowed(res, headers);
    const data = (await readJson(req)) as { token?: unknown } | undefined;
    const token = typeof data?.token === "string" && data.token.length <= 100 ? data.token : "";
    const answer = registry.requestState(asked[1], token);
    if (answer.state === "approved") {
      sendJson(res, 201, { state: answer.state, tablet: answer.tablet, key: answer.key }, headers);
    } else {
      const status = { pending: 202, denied: 403, expired: 410, unknown: 404 }[answer.state];
      sendJson(res, status, { state: answer.state }, headers);
    }
    return true;
  }

  if (path !== "/api/tablets" && !path.startsWith("/api/tablets/")) return false;

  // A tablet of one home looks after the tablets of that home only.
  const fence = fenceOf(requester);
  const inFence = (tablet: TabletInfo | undefined) =>
    tablet !== undefined && (fence === undefined || homeOfTablet(tablet) === fence);

  if (path === "/api/tablets") {
    if (method !== "GET") return notAllowed(res, headers);
    const tablets = registry.list().filter(inFence);
    sendJson(res, 200, { tablets, kept: registry.keptOn() }, headers);
    return true;
  }
  if (path === "/api/tablets/requests") {
    if (method !== "GET") return notAllowed(res, headers);
    sendJson(res, 200, { requests: registry.pendingRequests() }, headers);
    return true;
  }
  if (!sameOrigin(req)) return foreign(res, headers);

  const request = /^\/api\/tablets\/requests\/([\w-]{1,64})$/u.exec(path);
  if (request?.[1]) {
    try {
      if (method === "DELETE") {
        registry.denyRequest(request[1]);
        res.writeHead(204, headers).end();
        return true;
      }
      if (method !== "POST") return notAllowed(res, headers);
      const data = (await readJson(req)) as { role?: unknown; home?: unknown } | undefined;
      const home = data?.home === undefined ? fence : parseHome(data.home);
      // A hub reads, or also acts like a tablet that may switch; it never sets up.
      if (!isRole(data?.role) || data.role === "setup" || (data.home !== undefined && !home)) {
        sendJson(res, 400, { error: "Choose what the hub may do." }, headers);
        return true;
      }
      if (fence !== undefined && home !== fence) return otherHome(res, headers);
      if (home === undefined) {
        sendJson(
          res,
          400,
          { error: "Choose the home the hub belongs to.", reason: "homeNeeded" },
          headers,
        );
        return true;
      }
      sendJson(
        res,
        201,
        { tablet: await registry.approveRequest(request[1], data.role, home) },
        headers,
      );
    } catch (error) {
      if ((error as Error).message !== "unknown") throw error;
      sendJson(res, 404, { error: "This request is no longer waiting." }, headers);
    }
    return true;
  }

  if (path === "/api/tablets/pairings" && method === "POST") {
    const data = (await readJson(req)) as
      { name?: unknown; role?: unknown; kind?: unknown; home?: unknown } | undefined;
    const name = cleanName(data?.name);
    const kind = data?.kind ?? "tablet";
    const home = data?.home === undefined ? fence : parseHome(data.home);
    if (
      !name ||
      !isRole(data?.role) ||
      (kind !== "tablet" && kind !== "hub") ||
      (data.home !== undefined && !home)
    ) {
      sendJson(res, 400, { error: "A tablet needs a name and a role." }, headers);
      return true;
    }
    if (fence !== undefined && home !== fence) return otherHome(res, headers);
    // Only a tablet that sets up DomusVox as a whole belongs to every home.
    if (home === undefined && data.role !== "setup") {
      sendJson(
        res,
        400,
        { error: "Choose the home the tablet belongs to.", reason: "homeNeeded" },
        headers,
      );
      return true;
    }
    sendJson(res, 201, registry.createPairing(name, data.role, kind, home), headers);
    return true;
  }

  const pairing = /^\/api\/tablets\/pairings\/([\w-]{1,40})$/u.exec(path);
  if (pairing?.[1] && method === "DELETE") {
    registry.cancelPairing(pairing[1]);
    res.writeHead(204, headers).end();
    return true;
  }

  const one = /^\/api\/tablets\/([\w-]{1,64})$/u.exec(path);
  const id = one?.[1];
  if (!id) return notAllowed(res, headers);
  if (!inFence(registry.get(id))) {
    sendJson(res, 404, { error: "No such tablet." }, headers);
    return true;
  }
  try {
    if (method === "PATCH") {
      const change = parseChange(await readJson(req));
      if (!change) {
        sendJson(res, 400, { error: "Not a change DomusVox understands." }, headers);
        return true;
      }
      const moved = change.scope?.home ?? change.home;
      if (fence !== undefined && moved !== undefined && moved !== fence) {
        return otherHome(res, headers);
      }
      sendJson(res, 200, { tablet: await registry.update(id, change) }, headers);
      return true;
    }
    if (method === "DELETE") {
      await registry.remove(id);
      res.writeHead(204, headers).end();
      return true;
    }
  } catch (error) {
    const reason = (error as Error).message;
    if (reason === "unknown") {
      sendJson(res, 404, { error: "No such tablet." }, headers);
      return true;
    }
    if (reason === "homeNeeded") {
      sendJson(
        res,
        400,
        { error: "Only a tablet that sets up belongs to every home.", reason },
        headers,
      );
      return true;
    }
    if (reason === "lastSetup") {
      sendJson(
        res,
        409,
        {
          error: "At least one tablet must still be able to set up DomusVox.",
          reason,
        },
        headers,
      );
      return true;
    }
    throw error;
  }
  return notAllowed(res, headers);
}

function notAllowed(res: ServerResponse, headers: Readonly<Record<string, string>>): true {
  sendJson(res, 405, { error: "Not allowed." }, headers);
  return true;
}

function otherHome(res: ServerResponse, headers: Readonly<Record<string, string>>): true {
  sendJson(
    res,
    403,
    { error: "This tablet belongs to another home.", reason: "otherHome" },
    headers,
  );
  return true;
}

function foreign(res: ServerResponse, headers: Readonly<Record<string, string>>): true {
  sendJson(res, 403, { error: "Changes are only accepted from DomusVox itself." }, headers);
  return true;
}
