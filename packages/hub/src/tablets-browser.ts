/**
 * The views' side of tablets (#413, #414, D61): what this browser may do,
 * pairing it, and the list of tablets in the Workbench. No Node.js here.
 */
import type { KioskAction, KioskView } from "./kiosk.ts";
import type { TabletAction, TabletStatus } from "./tablet-care.ts";
import type { ExportEntry, ExportGroup } from "@domusvox/core";
import type { PairedKind, Role, TabletInfo, TabletScope, TabletStart } from "./tablets.ts";
import type { PersonInfo } from "./persons.ts";

export type {
  PairedKind,
  Role,
  TabletInfo,
  TabletScope,
  TabletStart,
  ZoneGrant,
  ZoneRole,
} from "./tablets.ts";
export type { TabletAction, TabletReport, TabletStatus } from "./tablet-care.ts";
export type { KioskAction, KioskInfo, KioskProblem, KioskView } from "./kiosk.ts";

/** What this browser may do on the DomusVox server. */
export interface Me {
  /** False for a static copy without server (the online demo): everything stays in the browser. */
  readonly server: boolean;
  /** No tablet paired yet: everyone may do everything. */
  readonly open: boolean;
  /** Undefined: this browser is not paired and may see nothing. */
  readonly role: Role | undefined;
  readonly tablet?: TabletInfo | undefined;
  /** The person signed in on this browser (#683); their role counts, not the tablet's. */
  readonly person?: PersonInfo | undefined;
  /** A PIN can unlock the Workbench on this tablet (#129). */
  readonly pin?: boolean;
  /** Unlocked with the PIN until then. */
  readonly unlockedUntil?: string;
}

export interface Pairing {
  readonly code: string;
  readonly expires: string;
  readonly name: string;
  readonly role: Role;
  readonly kind?: "hub";
  readonly home?: string;
}

interface FetchOptions {
  readonly base?: string;
  readonly fetch?: typeof fetch;
}

const NO_SERVER: Me = { server: false, open: true, role: "setup" };

function doFetch(options: FetchOptions): typeof fetch {
  return options.fetch ?? globalThis.fetch.bind(globalThis);
}

/** Asks the server what this browser may do; without a server, everything. */
export async function whoAmI(options: FetchOptions = {}): Promise<Me> {
  try {
    const response = await doFetch(options)(`${options.base ?? ""}/api/me`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(3000),
    });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.includes("json")) return NO_SERVER;
    const me = (await response.json()) as {
      open?: unknown;
      role?: Role | null;
      tablet?: TabletInfo;
      person?: PersonInfo;
      pin?: boolean;
      unlockedUntil?: string;
    };
    if (typeof me.open !== "boolean") return NO_SERVER;
    return {
      server: true,
      open: me.open,
      role: me.role ?? undefined,
      ...(me.tablet && { tablet: me.tablet }),
      ...(me.person && { person: me.person }),
      ...(typeof me.pin === "boolean" && { pin: me.pin }),
      ...(typeof me.unlockedUntil === "string" && { unlockedUntil: me.unlockedUntil }),
    };
  } catch {
    // A server that does not answer: nothing is shown as forbidden; its requests fail on their own.
    return NO_SERVER;
  }
}

/** Thrown with the server's reason ("unknown", "expired", "blocked", "lastSetup" …). */
export class TabletError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string | undefined,
  ) {
    super(`Tablet request failed (${String(status)}${reason ? `, ${reason}` : ""})`);
  }
}

async function send<T>(
  path: string,
  init: RequestInit,
  options: FetchOptions,
): Promise<T | undefined> {
  const response = await doFetch(options)(`${options.base ?? ""}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { reason?: string };
    throw new TabletError(response.status, body.reason);
  }
  if (response.status === 204) return undefined;
  return (await response.json()) as T;
}

/** Pairs this browser with a code from the Workbench; the server keeps its key in a cookie. */
export async function pairThisDevice(
  code: string,
  start: TabletStart = {},
  options: FetchOptions = {},
): Promise<TabletInfo> {
  const answer = await send<{ tablet: TabletInfo }>(
    "/api/pair",
    { method: "POST", body: JSON.stringify({ code, start }) },
    options,
  );
  if (!answer) throw new TabletError(500, undefined);
  return answer.tablet;
}

export async function listTablets(
  options: FetchOptions = {},
): Promise<{ readonly tablets: readonly TabletInfo[]; readonly kept: "disk" | "memory" }> {
  const answer = await send<{ tablets: TabletInfo[]; kept: "disk" | "memory" }>(
    "/api/tablets",
    { method: "GET" },
    options,
  );
  return answer ?? { tablets: [], kept: "memory" };
}

/**
 * A code that pairs one tablet with this name and role within 10 minutes. It
 * belongs to `home`; without one, to every home, which only a tablet that
 * sets up may.
 */
export async function createPairing(
  name: string,
  role: Role,
  options: FetchOptions = {},
  kind: PairedKind = "tablet",
  home?: string,
): Promise<Pairing> {
  const body = { name, role, ...(kind === "hub" && { kind }), ...(home !== undefined && { home }) };
  const answer = await send<Pairing>(
    "/api/tablets/pairings",
    { method: "POST", body: JSON.stringify(body) },
    options,
  );
  if (!answer) throw new TabletError(500, undefined);
  return answer;
}

export async function cancelPairing(code: string, options: FetchOptions = {}): Promise<void> {
  await send(`/api/tablets/pairings/${encodeURIComponent(code)}`, { method: "DELETE" }, options);
}

export async function changeTablet(
  id: string,
  change: {
    readonly name?: string;
    readonly role?: Role;
    /** The home it belongs to; null: every home (only for a tablet that sets up). */
    readonly home?: string | null;
    readonly start?: TabletStart;
    /** Rights per zone (#500); null gives the whole house back. */
    readonly scope?: TabletScope | null;
  },
  options: FetchOptions = {},
): Promise<TabletInfo> {
  const answer = await send<{ tablet: TabletInfo }>(
    `/api/tablets/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(change) },
    options,
  );
  if (!answer) throw new TabletError(500, undefined);
  return answer.tablet;
}

/** A hub that found DomusVox by itself and waits to be let in (#749). */
export interface PairingRequest {
  readonly id: string;
  readonly name: string;
  readonly from: string;
  readonly expires: string;
}

export async function pairingRequests(
  options: FetchOptions = {},
): Promise<readonly PairingRequest[]> {
  const answer = await send<{ requests: PairingRequest[] }>(
    "/api/tablets/requests",
    { method: "GET" },
    options,
  );
  return answer?.requests ?? [];
}

/** Lets a waiting hub in: it may view, or also switch, in this home. */
export async function approveRequest(
  id: string,
  role: "view" | "switch",
  home: string | undefined,
  options: FetchOptions = {},
): Promise<TabletInfo> {
  const answer = await send<{ tablet: TabletInfo }>(
    `/api/tablets/requests/${encodeURIComponent(id)}`,
    { method: "POST", body: JSON.stringify({ role, ...(home !== undefined && { home }) }) },
    options,
  );
  if (!answer) throw new TabletError(500, undefined);
  return answer.tablet;
}

export async function denyRequest(id: string, options: FetchOptions = {}): Promise<void> {
  await send(`/api/tablets/requests/${encodeURIComponent(id)}`, { method: "DELETE" }, options);
}

/** Removes a tablet; its key stops working at once. */
export async function removeTablet(id: string, options: FetchOptions = {}): Promise<void> {
  await send(`/api/tablets/${encodeURIComponent(id)}`, { method: "DELETE" }, options);
}

/** True if `role` includes `needed` (view < switch < setup). */
export function roleAllows(role: Role | undefined, needed: Role): boolean {
  const order: readonly Role[] = ["view", "switch", "setup"];
  return role !== undefined && order.indexOf(role) >= order.indexOf(needed);
}

/** Which tablets are online and what they reported (#416). */
export async function tabletStatus(
  options: FetchOptions = {},
): Promise<Readonly<Record<string, TabletStatus>>> {
  return (
    (await send<Record<string, TabletStatus>>("/api/tablets/status", { method: "GET" }, options)) ??
    {}
  );
}

/** Sends a command to a tablet that is online; TabletError "offline" if it is not. */
export async function sendTabletCommand(
  id: string,
  action: TabletAction,
  options: FetchOptions = {},
): Promise<void> {
  await send(
    `/api/tablets/${encodeURIComponent(id)}/command`,
    { method: "POST", body: JSON.stringify({ action }) },
    options,
  );
}

/** Tells the server what this tablet runs; never throws. */
export async function reportThisTablet(
  report: {
    readonly version?: string;
    readonly page?: string;
    readonly wall?: boolean;
    readonly battery?: { readonly level: number; readonly charging: boolean };
  },
  options: FetchOptions = {},
): Promise<void> {
  try {
    await send("/api/me/report", { method: "POST", body: JSON.stringify(report) }, options);
  } catch {
    // Only for the Workbench's overview; the tablet works without it.
  }
}

const kioskPath = (id: string) => `/api/tablets/${encodeURIComponent(id)}/kiosk`;

/** Fully Kiosk on a tablet (#417): set up or not, and what it says now. */
export async function kioskView(id: string, options: FetchOptions = {}): Promise<KioskView> {
  return (await send<KioskView>(kioskPath(id), { method: "GET" }, options)) ?? { set: false };
}

/** Sets up Fully Kiosk for a tablet; an empty password keeps the one the server has. */
export async function saveKiosk(
  id: string,
  address: string,
  password: string,
  options: FetchOptions = {},
): Promise<KioskView> {
  return (
    (await send<KioskView>(
      kioskPath(id),
      { method: "PUT", body: JSON.stringify({ address, password }) },
      options,
    )) ?? { set: false }
  );
}

export async function removeKiosk(id: string, options: FetchOptions = {}): Promise<void> {
  await send(kioskPath(id), { method: "DELETE" }, options);
}

/** Restart the app, screen on or off, restart the tablet, or brightness (0 to 255). */
export async function kioskCommand(
  id: string,
  action: KioskAction,
  value?: number,
  options: FetchOptions = {},
): Promise<void> {
  await send(
    `${kioskPath(id)}/command`,
    { method: "POST", body: JSON.stringify({ action, ...(value !== undefined && { value }) }) },
    options,
  );
}

/** Unlocks the Workbench on this tablet for 15 minutes; TabletError "wrong" or "locked" (#129). */
export async function unlockWithPin(pin: string, options: FetchOptions = {}): Promise<string> {
  const answer = await send<{ unlockedUntil: string }>(
    "/api/pin/unlock",
    { method: "POST", body: JSON.stringify({ pin }) },
    options,
  );
  return answer?.unlockedUntil ?? "";
}

/** Locks the Workbench on this tablet again. */
export async function lockWorkbench(options: FetchOptions = {}): Promise<void> {
  await send("/api/pin/lock", { method: "POST" }, options);
}

/** Sets or changes the PIN (4 to 8 digits). */
export async function setPin(pin: string, options: FetchOptions = {}): Promise<void> {
  await send("/api/pin", { method: "PUT", body: JSON.stringify({ pin }) }, options);
}

/** Switches the PIN off: tablets without "set up" then cannot open the Workbench. */
export async function clearPin(options: FetchOptions = {}): Promise<void> {
  await send("/api/pin", { method: "DELETE" }, options);
}

/** Whether a PIN is set. */
export async function pinIsSet(options: FetchOptions = {}): Promise<boolean> {
  return (await send<{ set: boolean }>("/api/pin", { method: "GET" }, options))?.set ?? false;
}

/** What goes to the smart home (#534), and where the choice is kept. */
export interface ShareSettings {
  readonly groups: readonly ExportGroup[];
  readonly kept: "disk" | "memory";
}

/** "?home=<id>" for a home's own choice (#600), nothing without one. */
const shareQuery = (homeId: string | undefined) =>
  homeId ? `?home=${encodeURIComponent(homeId)}` : "";

export async function shareSettings(
  homeId: string | undefined,
  options: FetchOptions = {},
): Promise<ShareSettings> {
  const answer = await send<ShareSettings>(
    `/api/export/settings${shareQuery(homeId)}`,
    { method: "GET" },
    options,
  );
  if (!answer) throw new TabletError(500, undefined);
  return answer;
}

export async function setShareSettings(
  groups: readonly ExportGroup[],
  homeId: string | undefined,
  options: FetchOptions = {},
): Promise<ShareSettings> {
  const answer = await send<ShareSettings>(
    `/api/export/settings${shareQuery(homeId)}`,
    { method: "PUT", body: JSON.stringify({ groups }) },
    options,
  );
  if (!answer) throw new TabletError(500, undefined);
  return answer;
}

/** What goes out right now (#533), for the preview in the Workbench. */
export async function sharedNow(
  homeId: string | undefined,
  options: FetchOptions = {},
): Promise<readonly ExportEntry[]> {
  const query = homeId ? `?home=${encodeURIComponent(homeId)}` : "";
  const answer = await send<{ entries: ExportEntry[] }>(
    `/api/export${query}`,
    { method: "GET" },
    options,
  );
  return answer?.entries ?? [];
}
