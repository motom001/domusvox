/**
 * Tablets paired with the DomusVox server (#413, #414, D61). Until there are
 * user accounts the tablet is the unit: it has a name, a role and a start.
 *
 * A tablet joins with a pairing code that works once and for 10 minutes and
 * gets its own device key (`dvx_…`, 32 random bytes). Only the key's SHA-256
 * hash is kept, in the data folder (tablets/tablets.json). The server stays
 * open, as before, until the first tablet is paired; from then on it denies
 * what it does not know.
 */
/* The file name is the configured data folder plus a fixed name, never text from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { readSealed, seal } from "./sealed.ts";

/** What a tablet may do; each role includes the ones before it. */
export const ROLES = ["view", "switch", "setup"] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** True if `role` includes `needed`. */
export function allows(role: Role | undefined, needed: Role): boolean {
  return role !== undefined && ROLES.indexOf(role) >= ROLES.indexOf(needed);
}

/** The views a tablet can open with (#415, #850). */
export const START_VIEWS = ["glance", "plan", "3d", "list"] as const;
export type StartView = (typeof START_VIEWS)[number];

/** Where a tablet opens (#415); every part is optional. */
export interface TabletStart {
  readonly home?: string;
  readonly floor?: string;
  readonly room?: string;
  readonly view?: StartView;
}

/**
 * What a tablet with rights per zone may do in one zone (#500): view or
 * switch, and in a flat also set up (#506): furniture, devices and notes in
 * its rooms. Walls, doors, zones and tablets stay with a tablet for the
 * whole house.
 */
export type ZoneRole = Role;

export interface ZoneGrant {
  /** A zone of the home (#499); "house" for the whole house. */
  readonly zone: string;
  readonly role: ZoneRole;
}

/**
 * Rights per zone (#500, D69): the tablet sees one home and in it only the
 * rooms of these zones, an allow list. Missing: the whole of every home, with
 * the tablet's role.
 */
export interface TabletScope {
  readonly home: string;
  readonly zones: readonly ZoneGrant[];
}

/** At most this many zones per tablet. */
const MAX_GRANTS = 50;

/** A scope from a request or the file; null removes it; undefined if it is not one. */
export function parseScope(value: unknown): TabletScope | null | undefined {
  if (value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v.home !== "string" || !ID.test(v.home)) return undefined;
  if (!Array.isArray(v.zones) || v.zones.length === 0 || v.zones.length > MAX_GRANTS) {
    return undefined;
  }
  const zones: ZoneGrant[] = [];
  for (const grant of v.zones as unknown[]) {
    const g = grant as { zone?: unknown; role?: unknown } | null;
    if (!g || typeof g.zone !== "string" || !ID.test(g.zone)) return undefined;
    if (!isRole(g.role)) return undefined;
    if (zones.some((z) => z.zone === g.zone)) return undefined;
    zones.push({ zone: g.zone, role: g.role });
  }
  return { home: v.home, zones };
}

/**
 * The tablet's role in the house: the highest role among its zones, but at
 * most switch. Setting up a flat (#506) is checked per request on the server
 * (zones-access.ts) and never counts as setting up the house: such a tablet
 * cannot pair tablets, change settings or be the last tablet that sets up.
 */
export function scopeRole(scope: TabletScope): Exclude<Role, "setup"> {
  return scope.zones.some((z) => z.role !== "view") ? "switch" : "view";
}

/** True if the scope may set up some zone (#506). */
export function setsUpZones(scope: TabletScope | undefined): boolean {
  return scope?.zones.some((z) => z.role === "setup") ?? false;
}
/**
 * A tablet, or a smart home hub (Home Assistant, Homey) that reads what
 * DomusVox works out (#533). A hub pairs with the same code, role and rights,
 * but takes its key in the answer instead of a cookie.
 */
export const DEVICE_KINDS = ["tablet", "hub"] as const;
export type PairedKind = (typeof DEVICE_KINDS)[number];

/** What the views learn about a tablet: never its key or the key's hash. */
export interface TabletInfo {
  readonly id: string;
  readonly name: string;
  readonly role: Role;
  /** Left out for tablets. */
  readonly kind?: "hub";
  /**
   * The home the tablet hangs in: it sees and changes that home only, even
   * when unlocked with the PIN. Missing: every home, for a tablet that sets
   * up DomusVox as a whole (and tablets paired before homes were asked for).
   */
  readonly home?: string | undefined;
  readonly start: TabletStart;
  /** Rights per zone (#500); missing: the whole house. */
  readonly scope?: TabletScope | undefined;
  readonly created: string;
  readonly lastSeen?: string | undefined;
}

interface StoredTablet extends TabletInfo {
  readonly keyHash: string;
}

export interface Pairing {
  readonly code: string;
  readonly expires: string;
  readonly name: string;
  readonly role: Role;
  /** Left out for tablets. */
  readonly kind?: "hub";
  /** The home the new tablet will belong to; missing: every home. */
  readonly home?: string;
}

export type PairResult =
  | { readonly ok: true; readonly tablet: TabletInfo; readonly key: string }
  | { readonly ok: false; readonly reason: "unknown" | "expired" | "blocked" };

/**
 * A smart home hub that asks to be paired, found DomusVox by itself (mDNS)
 * and waits for someone who sets up to let it in (#749). No code to type:
 * the Workbench shows the request, and whoever approves chooses its role
 * and home. The hub learns the answer by asking with its token.
 */
export interface PairingRequest {
  readonly id: string;
  readonly name: string;
  /** The address the request came from, to tell two hubs apart. */
  readonly from: string;
  readonly expires: string;
}

export type RequestState =
  | { readonly state: "pending" }
  | { readonly state: "approved"; readonly tablet: TabletInfo; readonly key: string }
  | { readonly state: "denied" | "expired" | "unknown" };

/** At most this many requests wait at once; more are refused until one is answered. */
export const MAX_REQUESTS = 5;

export const KEY_PREFIX = "dvx_";
/** A pairing code is valid this long. */
export const PAIRING_MS = 10 * 60_000;
/** After this many wrong codes within PAIRING_MS every open code is dropped. */
export const MAX_WRONG_CODES = 10;
/** Last seen is written to disk at most this often per tablet. */
const SEEN_WRITE_MS = 5 * 60_000;

/** Letters and digits that cannot be mixed up when typed (no 0/O, 1/I/L, U). */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 8;

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

/** Upper case, without spaces and dashes: "abcd-efgh" and "ABCDEFGH" are the same code. */
export function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[\s-]/gu, "");
}

function newCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++)
    code += CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length));
  return code;
}

/** A tablet's name: trimmed, at most 60 characters, never empty. */
export function cleanName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.replace(/\s+/gu, " ").trim().slice(0, 60);
  return name === "" ? undefined : name;
}

const ID = /^[\w-]{1,64}$/u;

/** A home id from a request; undefined if it is not one. */
export function parseHome(value: unknown): string | undefined {
  return typeof value === "string" && ID.test(value) ? value : undefined;
}

/** The home a tablet belongs to: the one of its flats, or the one it hangs in. */
export function homeOfTablet(tablet: TabletInfo | undefined): string | undefined {
  return tablet?.scope?.home ?? tablet?.home;
}

/** A start in another home loses its floor and room, which belong to that home. */
function startIn(start: TabletStart, home: string | undefined): TabletStart {
  if (home === undefined || start.home === home) return start;
  return { home, ...(start.view && { view: start.view }) };
}

/** A start from a request; undefined if it is not one. */
export function parseStart(value: unknown): TabletStart | undefined {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  const start: {
    home?: string;
    floor?: string;
    room?: string;
    view?: StartView;
  } = {};
  for (const part of ["home", "floor", "room"] as const) {
    const given = v[part];
    if (given === undefined || given === "") continue;
    if (typeof given !== "string" || !ID.test(given)) return undefined;
    start[part] = given;
  }
  if (v.view !== undefined) {
    const view = START_VIEWS.find((known) => known === v.view);
    if (!view) return undefined;
    start.view = view;
  }
  return start;
}

export interface TabletRegistryOptions {
  /** The JSON file; leave out to keep tablets in memory only. */
  readonly file?: string | undefined;
  readonly now?: () => number;
}

export class TabletRegistry {
  private tablets: StoredTablet[] = [];
  private readonly pairings = new Map<string, Pairing & { readonly until: number }>();
  private wrong: number[] = [];
  private requests: (PairingRequest & {
    readonly tokenHash: string;
    readonly until: number;
    answer?: { readonly tablet: TabletInfo; readonly key: string } | "denied";
  })[] = [];
  private readonly written = new Map<string, number>();
  private kept: "disk" | "memory" = "memory";
  private saving: Promise<void> = Promise.resolve();
  private readonly now: () => number;

  constructor(private readonly options: TabletRegistryOptions = {}) {
    this.now = options.now ?? Date.now;
  }

  /** Reads the paired tablets; call once at start. */
  async load(): Promise<"disk" | "memory"> {
    const file = this.options.file;
    if (!file) return this.kept;
    try {
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      this.kept = "disk";
    } catch {
      return this.kept;
    }
    try {
      const data = JSON.parse(await readSealed(file)) as { tablets?: unknown };
      if (Array.isArray(data.tablets)) {
        this.tablets = (data.tablets as StoredTablet[])
          .filter(
            (t) =>
              typeof t.id === "string" &&
              typeof t.keyHash === "string" &&
              isRole(t.role) &&
              typeof t.name === "string",
          )
          .flatMap((t): StoredTablet[] => {
            // A home that cannot be read gives no rights at all, never every home.
            if (t.home !== undefined && parseHome(t.home) === undefined) return [];
            if (t.scope === undefined) return [t];
            // A scope that cannot be read gives no rights at all, never the whole house.
            const scope = parseScope(t.scope);
            return scope ? [{ ...t, scope, home: scope.home, role: scopeRole(scope) }] : [];
          });
      }
    } catch {
      // No tablet paired yet, or a file that cannot be read: start open.
    }
    return this.kept;
  }

  /** True while no tablet is paired: everyone may do everything, as before D61. */
  isOpen(): boolean {
    return this.tablets.length === 0;
  }

  /** True if at least one tablet may set up. */
  hasSetup(): boolean {
    return this.tablets.some((t) => t.role === "setup");
  }

  list(): TabletInfo[] {
    return this.tablets.map(info);
  }

  get(id: string): TabletInfo | undefined {
    const tablet = this.tablets.find((t) => t.id === id);
    return tablet && info(tablet);
  }

  /**
   * A code that pairs one tablet with this name and role within 10 minutes;
   * with a home, the tablet belongs to that home.
   */
  createPairing(name: string, role: Role, kind: PairedKind = "tablet", home?: string): Pairing {
    this.dropExpired();
    let code = newCode();
    while (this.pairings.has(code)) code = newCode();
    const until = this.now() + PAIRING_MS;
    const hub = kind === "hub" ? ({ kind: "hub" } as const) : {};
    const where = home === undefined ? {} : { home };
    const expires = new Date(until).toISOString();
    this.pairings.set(code, { code, name, role, ...hub, ...where, expires, until });
    return { code, name, role, ...hub, ...where, expires };
  }

  /** Drops a code before it is used (e.g. the dialog was closed). */
  cancelPairing(code: string): void {
    this.pairings.delete(normalizeCode(code));
  }

  /**
   * Pairs a tablet (or, with kind "hub", a smart home hub) with a code; the
   * key in the answer is never shown again. A tablet's code does not pair a
   * hub, nor the other way round.
   */
  async pair(
    code: string,
    start: TabletStart = {},
    kind: PairedKind = "tablet",
  ): Promise<PairResult> {
    const now = this.now();
    this.wrong = this.wrong.filter((at) => now - at < PAIRING_MS);
    if (this.wrong.length >= MAX_WRONG_CODES) return { ok: false, reason: "blocked" };
    const wanted = normalizeCode(code);
    const pairing = [...this.pairings.values()].find(
      (p) => sameText(p.code, wanted) && (p.kind ?? "tablet") === kind,
    );
    if (!pairing) {
      this.wrong.push(now);
      // Too many wrong guesses: no open code can be guessed any more.
      if (this.wrong.length >= MAX_WRONG_CODES) this.pairings.clear();
      return { ok: false, reason: "unknown" };
    }
    this.pairings.delete(pairing.code);
    if (pairing.until < now) return { ok: false, reason: "expired" };
    const key = KEY_PREFIX + randomBytes(32).toString("base64url");
    const tablet: StoredTablet = {
      id: randomUUID(),
      name: pairing.name,
      role: pairing.role,
      ...(pairing.kind && { kind: pairing.kind }),
      ...(pairing.home !== undefined && { home: pairing.home }),
      start: startIn(start, pairing.home),
      created: new Date(now).toISOString(),
      lastSeen: new Date(now).toISOString(),
      keyHash: hash(key),
    };
    this.tablets = [...this.tablets, tablet];
    this.written.set(tablet.id, now);
    await this.save();
    return { ok: true, tablet: info(tablet), key };
  }

  /**
   * A hub asks to be paired. The same name from the same address replaces
   * its earlier request, so asking again never adds a second one. Undefined
   * while MAX_REQUESTS others wait.
   */
  requestPairing(
    name: string,
    from: string,
  ): (PairingRequest & { readonly token: string }) | undefined {
    this.dropExpired();
    this.requests = this.requests.filter(
      (r) => r.answer !== undefined || r.name !== name || r.from !== from,
    );
    if (this.requests.filter((r) => r.answer === undefined).length >= MAX_REQUESTS)
      return undefined;
    const token = randomBytes(24).toString("base64url");
    const until = this.now() + PAIRING_MS;
    const request = {
      id: randomUUID(),
      name,
      from,
      expires: new Date(until).toISOString(),
      tokenHash: hash(token),
      until,
    };
    this.requests = [...this.requests, request];
    return { id: request.id, name, from, expires: request.expires, token };
  }

  /** The requests that wait for an answer, oldest first. */
  pendingRequests(): PairingRequest[] {
    this.dropExpired();
    return this.requests
      .filter((r) => r.answer === undefined)
      .map(({ id, name, from, expires }) => ({ id, name, from, expires }));
  }

  /**
   * Lets a waiting hub in with this role and home; its key waits for the hub
   * to fetch it, once. Throws "unknown" if the request is gone or answered.
   */
  async approveRequest(id: string, role: Role, home?: string): Promise<TabletInfo> {
    this.dropExpired();
    const request = this.requests.find((r) => r.id === id && r.answer === undefined);
    if (!request) throw new Error("unknown");
    const now = this.now();
    const key = KEY_PREFIX + randomBytes(32).toString("base64url");
    const tablet: StoredTablet = {
      id: randomUUID(),
      name: request.name,
      role,
      kind: "hub",
      ...(home !== undefined && { home }),
      start: startIn(home === undefined ? {} : { home }, home),
      created: new Date(now).toISOString(),
      keyHash: hash(key),
    };
    this.tablets = [...this.tablets, tablet];
    await this.save();
    request.answer = { tablet: info(tablet), key };
    return info(tablet);
  }

  /** Turns a waiting hub away. Throws "unknown" if the request is gone or answered. */
  denyRequest(id: string): void {
    const request = this.requests.find((r) => r.id === id && r.answer === undefined);
    if (!request) throw new Error("unknown");
    request.answer = "denied";
  }

  /**
   * What became of a request, asked by the hub with its token. The key is
   * handed out once; after that, and after a "denied", the request is gone.
   */
  requestState(id: string, token: string): RequestState {
    const request = this.requests.find((r) => r.id === id);
    if (!request || !sameText(request.tokenHash, hash(token))) return { state: "unknown" };
    if (request.answer === undefined && request.until < this.now()) {
      this.requests = this.requests.filter((r) => r !== request);
      return { state: "expired" };
    }
    if (request.answer === undefined) return { state: "pending" };
    this.requests = this.requests.filter((r) => r !== request);
    if (request.answer === "denied") return { state: "denied" };
    return { state: "approved", ...request.answer };
  }

  /** The tablet with this key, or undefined. Notes when it was last seen. */
  authenticate(key: string | undefined): TabletInfo | undefined {
    if (!key?.startsWith(KEY_PREFIX)) return undefined;
    const wanted = hash(key);
    const index = this.tablets.findIndex((t) => sameText(t.keyHash, wanted));
    if (index < 0) return undefined;
    const now = this.now();
    const found = this.tablets[index];
    if (!found) return undefined;
    const tablet: StoredTablet = { ...found, lastSeen: new Date(now).toISOString() };
    this.tablets = this.tablets.map((t, i) => (i === index ? tablet : t));
    if (now - (this.written.get(tablet.id) ?? 0) > SEEN_WRITE_MS) {
      this.written.set(tablet.id, now);
      void this.save();
    }
    return info(tablet);
  }

  /**
   * Changes a tablet's name, role, home, start or zones. With zones its role
   * is the highest of theirs and its home theirs; a role given without zones
   * means the whole house again. Another home drops the zones (they belong to
   * the old one; the tablet may then only view) and the start's floor and
   * room. Throws "unknown" for an unknown id, "lastSetup" if no tablet could
   * set up afterwards and "homeNeeded" when a tablet that does not set up
   * would belong to every home.
   */
  async update(
    id: string,
    change: {
      readonly name?: string;
      readonly role?: Role;
      readonly start?: TabletStart;
      readonly scope?: TabletScope | null;
      /** null: every home. */
      readonly home?: string | null;
    },
  ): Promise<TabletInfo> {
    const tablet = this.tablets.find((t) => t.id === id);
    if (!tablet) throw new Error("unknown");
    const home =
      change.scope?.home ?? (change.home === undefined ? tablet.home : (change.home ?? undefined));
    const base: StoredTablet = {
      ...without(tablet, "home"),
      ...(home !== undefined && { home }),
      ...(change.name !== undefined && { name: change.name }),
      start: startIn(change.start ?? tablet.start, home),
    };
    let next = base;
    if (change.scope) next = { ...base, scope: change.scope, role: scopeRole(change.scope) };
    else if (change.scope === null || change.role !== undefined) {
      // The whole house again, with the role given or the one it had.
      next = { ...without(base, "scope"), role: change.role ?? tablet.role };
    } else if (base.scope && base.scope.home !== home) {
      next = { ...without(base, "scope"), role: "view" };
    }
    if (change.home === null && next.home === undefined && next.role !== "setup") {
      throw new Error("homeNeeded");
    }
    const after = this.tablets.map((t) => (t.id === id ? next : t));
    if (tablet.role === "setup" && !after.some((t) => t.role === "setup")) {
      throw new Error("lastSetup");
    }
    this.tablets = after;
    await this.save();
    return info(next);
  }

  /** Removes a tablet; its key stops working at once. Throws like update(). */
  async remove(id: string): Promise<void> {
    const tablet = this.tablets.find((t) => t.id === id);
    if (!tablet) throw new Error("unknown");
    const after = this.tablets.filter((t) => t.id !== id);
    if (tablet.role === "setup" && after.length > 0 && !after.some((t) => t.role === "setup")) {
      throw new Error("lastSetup");
    }
    this.tablets = after;
    this.written.delete(id);
    await this.save();
  }

  keptOn(): "disk" | "memory" {
    return this.kept;
  }

  private dropExpired(): void {
    const now = this.now();
    for (const [code, p] of this.pairings) if (p.until < now) this.pairings.delete(code);
    // An approved key waits as long again for the hub to fetch it.
    this.requests = this.requests.filter(
      (r) => r.until > now || (r.answer !== undefined && r.until + PAIRING_MS > now),
    );
  }

  /** Writes the file through a temporary file, one write after the other. */
  private save(): Promise<void> {
    const file = this.options.file;
    if (!file || this.kept !== "disk") return Promise.resolve();
    const text = `${JSON.stringify({ tablets: this.tablets }, null, 2)}\n`;
    this.saving = this.saving
      .catch(() => undefined)
      .then(async () => {
        const temp = `${file}.tmp`;
        await writeFile(temp, seal(text), { mode: 0o600 });
        await rename(temp, file);
      });
    return this.saving;
  }
}

function info(t: StoredTablet): TabletInfo {
  return {
    id: t.id,
    name: t.name,
    role: t.role,
    ...(t.kind === "hub" && { kind: t.kind }),
    ...(t.home !== undefined && { home: t.home }),
    start: t.start,
    ...(t.scope !== undefined && { scope: t.scope }),
    created: t.created,
    ...(t.lastSeen !== undefined && { lastSeen: t.lastSeen }),
  };
}

/** The tablet without one of its optional parts. */
function without(t: StoredTablet, key: "scope" | "home"): StoredTablet {
  return Object.fromEntries(
    Object.entries(t).filter(([k]) => k !== key),
  ) as unknown as StoredTablet;
}

/** Compares two strings in constant time for equal lengths. */
function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
