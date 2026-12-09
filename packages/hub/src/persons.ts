/**
 * Person accounts (#683, D73): people who sign in on their own device, beside
 * the tablets on the wall (D61). Borrowed from Ablago: scrypt for passwords,
 * TOTP and recovery codes as the second factor, setup links instead of typed
 * passwords, sessions as HttpOnly cookies, lockout after wrong tries.
 *
 * Everything lies in the data folder (persons/persons.json and
 * persons/sessions.json), sealed with the server's key (#582). Of secrets the
 * person types or gets shown (password, recovery codes, setup links, session
 * tokens) only hashes are kept; the TOTP secret is needed to check codes and
 * is kept sealed with the rest.
 */
/* The file names are the configured data folder plus a fixed name, never text from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { readSealed, seal } from "./sealed.ts";
import {
  isRole,
  parseHome,
  parseScope,
  scopeRole,
  type Role,
  type TabletScope,
} from "./tablets.ts";
import { checkTotp, newTotpSecret } from "./totp.ts";

export const SESSION_PREFIX = "dvxs_";
export const LINK_PREFIX = "dvxl_";
/** A session lasts at most this long. */
export const SESSION_MS = 30 * 24 * 3600_000;
/** A session started on a shared tablet ends after this long without a request. */
export const SHARED_IDLE_MS = 15 * 60_000;
/** A setup link works once and this long. */
export const LINK_MS = 24 * 3600_000;
/** After the password, the second factor must follow within this time. */
export const SECOND_FACTOR_MS = 5 * 60_000;
export const MIN_PASSWORD = 10;
const MAX_PASSWORD = 200;
export const RECOVERY_CODES = 10;
/** Wrong tries per name and address, and per address over all names, within LOCK_MS. */
export const MAX_WRONG_PER_NAME = 5;
export const MAX_WRONG_PER_ADDRESS = 20;
export const LOCK_MS = 15 * 60_000;
/** "Last seen" of a session is written at most this often. */
const SEEN_WRITE_MS = 3600_000;

/** scrypt values for new hashes; each hash names its own, so older ones stay checkable. */
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, keylen: 32 } as const;

/** A passkey of a person (WebAuthn); only public parts. Filled in by passkeys.ts. */
export interface StoredPasskey {
  readonly id: string;
  readonly publicKey: string;
  /** COSE algorithm: -7 ES256, -8 EdDSA, -257 RS256. */
  readonly alg?: number | undefined;
  readonly counter: number;
  readonly rpId: string;
  readonly name: string;
  readonly created: string;
  readonly lastUsed?: string | undefined;
}

/** What the views learn about a person: never a hash, secret or key. */
export interface PersonInfo {
  readonly id: string;
  readonly name: string;
  readonly role: Role;
  /** The home the person belongs to; missing: every home (set up only). */
  readonly home?: string | undefined;
  /** Rights per zone, as for tablets (#500); missing: the whole house. */
  readonly scope?: TabletScope | undefined;
  readonly created: string;
  readonly lastSignIn?: string | undefined;
  /** How the person can sign in. */
  readonly password: boolean;
  readonly totp: boolean;
  readonly recoveryLeft: number;
  readonly passkeys: readonly { id: string; name: string; created: string; lastUsed?: string }[];
  /** A setup link is open until then. */
  readonly linkUntil?: string | undefined;
}

interface StoredPerson {
  readonly id: string;
  readonly name: string;
  readonly role: Role;
  readonly home?: string | undefined;
  readonly scope?: TabletScope | undefined;
  readonly created: string;
  readonly lastSignIn?: string | undefined;
  readonly passwordHash?: string | undefined;
  readonly totpSecret?: string | undefined;
  /** The last TOTP step used, so a code works once. */
  readonly totpStep?: number | undefined;
  /** A secret shown for scanning, not yet confirmed with a code. */
  readonly totpPending?: string | undefined;
  readonly recoveryHashes?: readonly string[] | undefined;
  readonly passkeys?: readonly StoredPasskey[] | undefined;
  readonly linkHash?: string | undefined;
  readonly linkUntil?: number | undefined;
}

export interface SessionInfo {
  readonly id: string;
  readonly person: string;
  readonly created: string;
  readonly lastSeen: string;
  /** 2 after a passkey or password and a second factor; 1 after a password alone. */
  readonly factors: 1 | 2;
  /** Started on a shared tablet: ends after 15 minutes without a request. */
  readonly shared: boolean;
  /** A short line about the device ("Firefox · Linux"), never the full user agent. */
  readonly device: string;
}

interface StoredSession extends SessionInfo {
  readonly tokenHash: string;
  readonly until: number;
  readonly seen: number;
}

/** What a request learns from a session: the person, and what they may do now. */
export interface SignedIn {
  readonly person: PersonInfo;
  readonly session: SessionInfo;
  /** The role in effect: "set up" needs two factors, else "switch" at most. */
  readonly role: Role;
}

export type SignInResult =
  | { readonly ok: true; readonly token: string; readonly signedIn: SignedIn }
  | { readonly ok: "second"; readonly pending: string }
  | { readonly ok: false; readonly reason: "wrong" | "locked" };

export interface PersonRegistryOptions {
  /** The data folder's persons/ directory; leave out to keep persons in memory only. */
  readonly dir?: string | undefined;
  readonly now?: () => number;
}

const NAME_MAX = 60;

/** A person's name from a request: 1 to 60 characters, spaces folded; undefined if none. */
export function cleanPersonName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.normalize("NFC").replace(/\s+/gu, " ").trim().slice(0, NAME_MAX);
  return name === "" ? undefined : name;
}

/** True for a password DomusVox takes: 10 to 200 characters. */
export function isPassword(value: unknown): value is string {
  return (
    typeof value === "string" &&
    // Code points, so an emoji counts once.
    Array.from(value).length >= MIN_PASSWORD &&
    value.length <= MAX_PASSWORD
  );
}

/** A copy without the named fields. */
function omit<T extends object, K extends keyof T>(value: T, ...keys: K[]): Omit<T, K> {
  const dropped = new Set<PropertyKey>(keys);
  return Object.fromEntries(Object.entries(value).filter(([key]) => !dropped.has(key))) as Omit<
    T,
    K
  >;
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("base64url");
}

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function scryptAsync(
  password: string,
  salt: Buffer,
  params: { N: number; r: number; p: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password.normalize("NFC"),
      salt,
      SCRYPT.keylen,
      { ...params, maxmem: 256 * params.N * params.r },
      (error, key) => {
        if (error) reject(error);
        else resolve(key);
      },
    );
  });
}

/** A hash that names its values: scrypt$N$r$p$salt$hash. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, SCRYPT);
  return [
    "scrypt",
    SCRYPT.N,
    SCRYPT.r,
    SCRYPT.p,
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join("$");
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const params = { N: Number(n), r: Number(r), p: Number(p) };
  if (![params.N, params.r, params.p].every((v) => Number.isInteger(v) && v > 0)) return false;
  if (params.N > 2 ** 20 || params.r > 32 || params.p > 16) return false;
  const key = await scryptAsync(password, Buffer.from(salt, "base64url"), params);
  const expected = Buffer.from(hash, "base64url");
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** A hash to compare a failed try against, so an unknown name takes as long as a known one. */
let dummyHash: Promise<string> | undefined;

/** Ten recovery codes like "k7m2-q9xa-3fpd"; letters and digits that cannot be confused. */
export function newRecoveryCodes(): string[] {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: RECOVERY_CODES }, () => {
    // randomInt draws without the bias of a modulo.
    const chars = Array.from({ length: 12 }, () =>
      alphabet.charAt(randomInt(alphabet.length)),
    ).join("");
    return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
  });
}

function recoveryHash(code: string): string {
  return sha256(`recovery:${code.toLowerCase().replace(/[^a-z0-9]/gu, "")}`);
}

/** "Firefox · Linux" from a user agent; never more than that. */
export function deviceLine(userAgent: string | undefined): string {
  const ua = userAgent ?? "";
  const first = (names: readonly (readonly [string, string])[]): string | undefined =>
    names.find(([mark]) => ua.includes(mark))?.[1];
  const browser =
    first([
      ["Edg/", "Edge"],
      ["Firefox/", "Firefox"],
      ["Chrome/", "Chrome"],
      ["Safari/", "Safari"],
    ]) ?? "Browser";
  const system = first([
    ["Android", "Android"],
    ["iPhone", "iOS"],
    ["iPad", "iOS"],
    ["Mac OS X", "macOS"],
    ["Windows", "Windows"],
    ["Linux", "Linux"],
  ]);
  // Names only, no words: the line reads the same in every language.
  return system ? `${browser} · ${system}` : browser;
}

function info(p: StoredPerson, now: number): PersonInfo {
  return {
    id: p.id,
    name: p.name,
    role: p.role,
    ...(p.home !== undefined && { home: p.home }),
    ...(p.scope !== undefined && { scope: p.scope }),
    created: p.created,
    ...(p.lastSignIn !== undefined && { lastSignIn: p.lastSignIn }),
    password: p.passwordHash !== undefined,
    totp: p.totpSecret !== undefined,
    recoveryLeft: p.recoveryHashes?.length ?? 0,
    passkeys: (p.passkeys ?? []).map((k) => ({
      id: k.id,
      name: k.name,
      created: k.created,
      ...(k.lastUsed !== undefined && { lastUsed: k.lastUsed }),
    })),
    ...(p.linkUntil !== undefined &&
      p.linkUntil > now && { linkUntil: new Date(p.linkUntil).toISOString() }),
  };
}

function sessionInfo(s: StoredSession): SessionInfo {
  return {
    id: s.id,
    person: s.person,
    created: s.created,
    lastSeen: new Date(s.seen).toISOString(),
    factors: s.factors,
    shared: s.shared,
    device: s.device,
  };
}

/** True if the person has a second factor: an authenticator app or a passkey. */
function hasSecondFactor(p: StoredPerson): boolean {
  return p.totpSecret !== undefined || (p.passkeys?.length ?? 0) > 0;
}

/** The role in effect: "set up" only with two factors at sign-in. */
export function effectiveRole(role: Role, factors: 1 | 2): Role {
  return role === "setup" && factors < 2 ? "switch" : role;
}

export class PersonRegistry {
  private persons: StoredPerson[] = [];
  private sessions: StoredSession[] = [];
  private readonly pending = new Map<
    string,
    { person: string; until: number; shared: boolean; device: string }
  >();
  private readonly wrong = new Map<string, number[]>();
  private kept: "disk" | "memory" = "memory";
  private saving: Promise<void> = Promise.resolve();
  private savingSessions: Promise<void> = Promise.resolve();
  private readonly now: () => number;

  constructor(private readonly options: PersonRegistryOptions = {}) {
    this.now = options.now ?? Date.now;
  }

  /** Reads persons and sessions; call once at start. */
  async load(): Promise<"disk" | "memory"> {
    const dir = this.options.dir;
    if (!dir) return this.kept;
    try {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      this.kept = "disk";
    } catch {
      return this.kept;
    }
    try {
      const data = JSON.parse(await readSealed(join(dir, "persons.json"))) as { persons?: unknown };
      if (Array.isArray(data.persons)) {
        this.persons = (data.persons as StoredPerson[]).flatMap((p): StoredPerson[] => {
          if (typeof p.id !== "string" || typeof p.name !== "string" || !isRole(p.role)) return [];
          // A home or scope that cannot be read gives no rights at all, never every home.
          if (p.home !== undefined && parseHome(p.home) === undefined) return [];
          if (p.scope === undefined) return [p];
          const scope = parseScope(p.scope);
          return scope ? [{ ...p, scope, home: scope.home, role: scopeRole(scope) }] : [];
        });
      }
    } catch {
      // No person yet.
    }
    try {
      const data = JSON.parse(await readSealed(join(dir, "sessions.json"))) as {
        sessions?: unknown;
      };
      if (Array.isArray(data.sessions)) {
        const now = this.now();
        this.sessions = (data.sessions as StoredSession[]).filter(
          (s) =>
            typeof s.tokenHash === "string" &&
            typeof s.person === "string" &&
            s.until > now &&
            this.persons.some((p) => p.id === s.person),
        );
      }
    } catch {
      // No session yet.
    }
    return this.kept;
  }

  keptOn(): "disk" | "memory" {
    return this.kept;
  }

  /** True while no person exists. */
  isEmpty(): boolean {
    return this.persons.length === 0;
  }

  /** True if at least one person may set up. */
  hasSetup(): boolean {
    return this.persons.some((p) => p.role === "setup");
  }

  list(): PersonInfo[] {
    const now = this.now();
    return this.persons.map((p) => info(p, now));
  }

  get(id: string): PersonInfo | undefined {
    const p = this.persons.find((x) => x.id === id);
    return p && info(p, this.now());
  }

  /** The stored passkeys of a person, for passkeys.ts. */
  passkeysOf(id: string): readonly StoredPasskey[] {
    return this.persons.find((p) => p.id === id)?.passkeys ?? [];
  }

  /** The person with a passkey of this credential id. */
  byPasskey(credentialId: string): PersonInfo | undefined {
    const p = this.persons.find((x) => x.passkeys?.some((k) => k.id === credentialId));
    return p && info(p, this.now());
  }

  /**
   * A new person with a setup link (once, 24 hours). Throws "taken" if the
   * name is in use (case ignored) and "homeNeeded" if a person who does not
   * set up would belong to every home.
   */
  async create(change: {
    readonly name: string;
    readonly role: Role;
    readonly home?: string | undefined;
    readonly scope?: TabletScope | undefined;
  }): Promise<{ person: PersonInfo; link: string }> {
    if (this.nameTaken(change.name)) throw new Error("taken");
    const home = change.scope?.home ?? change.home;
    const role = change.scope ? scopeRole(change.scope) : change.role;
    if (home === undefined && role !== "setup") throw new Error("homeNeeded");
    const now = this.now();
    const link = LINK_PREFIX + randomBytes(32).toString("base64url");
    const person: StoredPerson = {
      id: randomUUID(),
      name: change.name,
      role,
      ...(home !== undefined && { home }),
      ...(change.scope && { scope: change.scope }),
      created: new Date(now).toISOString(),
      linkHash: sha256(link),
      linkUntil: now + LINK_MS,
    };
    this.persons = [...this.persons, person];
    await this.save();
    return { person: info(person, now), link };
  }

  /**
   * Changes name, role, home or zones, like a tablet. Throws "unknown",
   * "taken", "homeNeeded" and "lastSetup" (no person could set up afterwards).
   */
  async update(
    id: string,
    change: {
      readonly name?: string;
      readonly role?: Role;
      readonly home?: string | null;
      readonly scope?: TabletScope | null;
    },
  ): Promise<PersonInfo> {
    const person = this.persons.find((p) => p.id === id);
    if (!person) throw new Error("unknown");
    if (change.name !== undefined && this.nameTaken(change.name, id)) throw new Error("taken");
    const home =
      change.scope?.home ?? (change.home === undefined ? person.home : (change.home ?? undefined));
    const rest = omit(person, "home", "scope");
    let next: StoredPerson = {
      ...rest,
      ...(home !== undefined && { home }),
      ...(change.name !== undefined && { name: change.name }),
    };
    if (change.scope) next = { ...next, scope: change.scope, role: scopeRole(change.scope) };
    else if (change.scope === null || change.role !== undefined) {
      next = { ...next, role: change.role ?? person.role };
    } else if (person.scope && person.scope.home === home) {
      next = { ...next, scope: person.scope };
    } else if (person.scope) {
      next = { ...next, role: "view" };
    }
    if (next.home === undefined && next.role !== "setup") throw new Error("homeNeeded");
    const after = this.persons.map((p) => (p.id === id ? next : p));
    if (person.role === "setup" && !after.some((p) => p.role === "setup")) {
      throw new Error("lastSetup");
    }
    this.persons = after;
    await this.save();
    return info(next, this.now());
  }

  /** Removes a person and ends their sessions. Throws "unknown" and "lastSetup". */
  async remove(id: string): Promise<void> {
    const person = this.persons.find((p) => p.id === id);
    if (!person) throw new Error("unknown");
    const after = this.persons.filter((p) => p.id !== id);
    if (person.role === "setup" && after.length > 0 && !after.some((p) => p.role === "setup")) {
      throw new Error("lastSetup");
    }
    this.persons = after;
    this.sessions = this.sessions.filter((s) => s.person !== id);
    await Promise.all([this.save(), this.saveSessions()]);
  }

  /**
   * Takes away password, authenticator app, recovery codes and passkeys, ends
   * the sessions and gives a new setup link.
   */
  async reset(id: string): Promise<string> {
    const person = this.persons.find((p) => p.id === id);
    if (!person) throw new Error("unknown");
    const link = LINK_PREFIX + randomBytes(32).toString("base64url");
    const next: StoredPerson = {
      id: person.id,
      name: person.name,
      role: person.role,
      ...(person.home !== undefined && { home: person.home }),
      ...(person.scope !== undefined && { scope: person.scope }),
      created: person.created,
      ...(person.lastSignIn !== undefined && { lastSignIn: person.lastSignIn }),
      linkHash: sha256(link),
      linkUntil: this.now() + LINK_MS,
    };
    this.persons = this.persons.map((p) => (p.id === id ? next : p));
    this.sessions = this.sessions.filter((s) => s.person !== id);
    await Promise.all([this.save(), this.saveSessions()]);
    return link;
  }

  /** The person a setup link is for, while it is open. */
  linkFor(link: string): PersonInfo | undefined {
    const p = this.byLink(link);
    return p && info(p, this.now());
  }

  /**
   * Redeems a setup link with a password and signs the person in (one
   * factor). A person who sets up then adds an authenticator app or passkey.
   * Undefined if the link is not open.
   */
  async redeemLink(
    link: string,
    password: string,
    device: { shared: boolean; device: string },
  ): Promise<{ token: string; signedIn: SignedIn } | undefined> {
    const person = this.byLink(link);
    if (!person) return undefined;
    const rest = omit(person, "linkHash", "linkUntil");
    const next: StoredPerson = { ...rest, passwordHash: await hashPassword(password) };
    this.persons = this.persons.map((p) => (p.id === person.id ? next : p));
    await this.save();
    return this.startSession(next.id, 1, device);
  }

  /**
   * Redeems a setup link without a password, for a person who adds a passkey
   * right away: returns the person and drops the link. passkeys.ts then adds
   * the passkey and starts the session.
   */
  async takeLink(link: string): Promise<PersonInfo | undefined> {
    const person = this.byLink(link);
    if (!person) return undefined;
    const rest = omit(person, "linkHash", "linkUntil");
    this.persons = this.persons.map((p) => (p.id === person.id ? rest : p));
    await this.save();
    return info(rest, this.now());
  }

  /**
   * First step of signing in: name and password. With an authenticator app
   * the answer asks for the second factor. Too many wrong tries lock the name
   * at this address, and the address as a whole.
   */
  async signIn(
    name: string,
    password: string,
    address: string,
    device: { shared: boolean; device: string },
  ): Promise<SignInResult> {
    const nameKey = `n:${name.toLowerCase()}|${address}`;
    const addressKey = `a:${address}`;
    if (
      this.locked(nameKey, MAX_WRONG_PER_NAME) ||
      this.locked(addressKey, MAX_WRONG_PER_ADDRESS)
    ) {
      return { ok: false, reason: "locked" };
    }
    const person = this.byName(name);
    const hash = person?.passwordHash ?? (await (dummyHash ??= hashPassword(randomUUID())));
    const right = (await checkPassword(password, hash)) && person?.passwordHash !== undefined;
    if (!person || !right) {
      this.noteWrong(nameKey);
      this.noteWrong(addressKey);
      return { ok: false, reason: "wrong" };
    }
    this.wrong.delete(nameKey);
    if (person.totpSecret !== undefined) {
      const pending = randomBytes(24).toString("base64url");
      this.pending.set(sha256(pending), {
        person: person.id,
        until: this.now() + SECOND_FACTOR_MS,
        ...device,
      });
      return { ok: "second", pending };
    }
    const started = await this.startSession(person.id, 1, device);
    return { ok: true, ...started };
  }

  /** Second step: a code from the authenticator app, or a recovery code. */
  async secondFactor(
    pending: string,
    answer: { readonly code?: string; readonly recovery?: string },
    address: string,
  ): Promise<SignInResult> {
    const addressKey = `a:${address}`;
    const key = sha256(pending);
    const open = this.pending.get(key);
    if (!open || open.until < this.now()) {
      this.pending.delete(key);
      return { ok: false, reason: "wrong" };
    }
    const nameKey = `t:${open.person}|${address}`;
    if (
      this.locked(nameKey, MAX_WRONG_PER_NAME) ||
      this.locked(addressKey, MAX_WRONG_PER_ADDRESS)
    ) {
      return { ok: false, reason: "locked" };
    }
    const person = this.persons.find((p) => p.id === open.person);
    let next: StoredPerson | undefined;
    if (person && answer.code !== undefined && person.totpSecret !== undefined) {
      const step = checkTotp(person.totpSecret, answer.code, this.now(), person.totpStep);
      if (step !== undefined) next = { ...person, totpStep: step };
    } else if (person && answer.recovery !== undefined) {
      const wanted = recoveryHash(answer.recovery);
      const left = (person.recoveryHashes ?? []).filter((h) => !sameText(h, wanted));
      if (left.length < (person.recoveryHashes ?? []).length) {
        next = { ...person, recoveryHashes: left };
      }
    }
    if (!next) {
      this.noteWrong(nameKey);
      this.noteWrong(addressKey);
      return { ok: false, reason: "wrong" };
    }
    this.pending.delete(key);
    this.wrong.delete(nameKey);
    const updated = next;
    this.persons = this.persons.map((p) => (p.id === updated.id ? updated : p));
    await this.save();
    const started = await this.startSession(updated.id, 2, open);
    return { ok: true, ...started };
  }

  /** Starts a session; passkeys.ts calls it with two factors. */
  async startSession(
    personId: string,
    factors: 1 | 2,
    device: { readonly shared: boolean; readonly device: string },
  ): Promise<{ token: string; signedIn: SignedIn }> {
    const person = this.persons.find((p) => p.id === personId);
    if (!person) throw new Error("unknown");
    const now = this.now();
    const token = SESSION_PREFIX + randomBytes(32).toString("base64url");
    const session: StoredSession = {
      id: randomUUID(),
      person: personId,
      created: new Date(now).toISOString(),
      lastSeen: new Date(now).toISOString(),
      factors,
      shared: device.shared,
      device: device.device.slice(0, 60),
      tokenHash: sha256(token),
      until: now + SESSION_MS,
      seen: now,
    };
    const signedInPerson: StoredPerson = { ...person, lastSignIn: new Date(now).toISOString() };
    this.persons = this.persons.map((p) => (p.id === personId ? signedInPerson : p));
    this.sessions = [...this.sessions.filter((s) => s.until > now), session];
    await Promise.all([this.save(), this.saveSessions()]);
    return {
      token,
      signedIn: {
        person: info(signedInPerson, now),
        session: sessionInfo(session),
        role: effectiveRole(person.role, factors),
      },
    };
  }

  /** The person signed in with this session token, or undefined. Notes the request. */
  authenticate(token: string | undefined): SignedIn | undefined {
    if (!token?.startsWith(SESSION_PREFIX)) return undefined;
    const wanted = sha256(token);
    const session = this.sessions.find((s) => sameText(s.tokenHash, wanted));
    if (!session) return undefined;
    const now = this.now();
    if (session.until <= now || (session.shared && now - session.seen > SHARED_IDLE_MS)) {
      this.sessions = this.sessions.filter((s) => s !== session);
      void this.saveSessions();
      return undefined;
    }
    const person = this.persons.find((p) => p.id === session.person);
    if (!person) return undefined;
    const write = now - session.seen > SEEN_WRITE_MS;
    const seen: StoredSession = { ...session, seen: now, lastSeen: new Date(now).toISOString() };
    this.sessions = this.sessions.map((s) => (s === session ? seen : s));
    if (write) void this.saveSessions();
    return {
      person: info(person, now),
      session: sessionInfo(seen),
      role: effectiveRole(person.role, seen.factors),
    };
  }

  /** Ends the session of this token (signing out). */
  async signOut(token: string | undefined): Promise<void> {
    if (!token) return;
    const wanted = sha256(token);
    const before = this.sessions.length;
    this.sessions = this.sessions.filter((s) => !sameText(s.tokenHash, wanted));
    if (this.sessions.length !== before) await this.saveSessions();
  }

  sessionsOf(personId: string): SessionInfo[] {
    const now = this.now();
    return this.sessions.filter((s) => s.person === personId && s.until > now).map(sessionInfo);
  }

  /** Ends one session of a person; false if there is none with this id. */
  async endSession(personId: string, sessionId: string): Promise<boolean> {
    const before = this.sessions.length;
    this.sessions = this.sessions.filter((s) => !(s.person === personId && s.id === sessionId));
    if (this.sessions.length === before) return false;
    await this.saveSessions();
    return true;
  }

  /** True if this is the person's password. */
  async checkPasswordOf(personId: string, password: string): Promise<boolean> {
    const hash = this.persons.find((p) => p.id === personId)?.passwordHash;
    return hash !== undefined && (await checkPassword(password, hash));
  }

  /** Changes the password after checking the current one (if there is one). */
  async changePassword(
    personId: string,
    current: string | undefined,
    password: string,
  ): Promise<boolean> {
    const person = this.persons.find((p) => p.id === personId);
    if (!person) return false;
    if (person.passwordHash !== undefined) {
      if (current === undefined || !(await checkPassword(current, person.passwordHash)))
        return false;
    }
    const next: StoredPerson = { ...person, passwordHash: await hashPassword(password) };
    this.persons = this.persons.map((p) => (p.id === personId ? next : p));
    await this.save();
    return true;
  }

  /** A new secret to scan; it counts once confirmed with a code. */
  async beginTotp(personId: string): Promise<string | undefined> {
    const person = this.persons.find((p) => p.id === personId);
    if (!person) return undefined;
    const secret = newTotpSecret();
    this.persons = this.persons.map((p) => (p.id === personId ? { ...p, totpPending: secret } : p));
    await this.save();
    return secret;
  }

  /**
   * Confirms the scanned secret with a code and gives new recovery codes
   * (shown once); undefined if the code is wrong.
   */
  async confirmTotp(personId: string, code: string): Promise<string[] | undefined> {
    const person = this.persons.find((p) => p.id === personId);
    if (!person?.totpPending) return undefined;
    const step = checkTotp(person.totpPending, code, this.now());
    if (step === undefined) return undefined;
    const codes = newRecoveryCodes();
    const { totpPending, ...rest } = person;
    const next: StoredPerson = {
      ...rest,
      totpSecret: totpPending,
      totpStep: step,
      recoveryHashes: codes.map(recoveryHash),
    };
    this.persons = this.persons.map((p) => (p.id === personId ? next : p));
    await this.save();
    return codes;
  }

  /** Switches the authenticator app off; recovery codes go with it unless a passkey remains. */
  async removeTotp(personId: string): Promise<void> {
    const person = this.persons.find((p) => p.id === personId);
    if (!person) return;
    const rest = omit(person, "totpSecret", "totpStep", "totpPending", "recoveryHashes");
    const recoveryHashes = person.recoveryHashes;
    const next: StoredPerson = {
      ...rest,
      ...((person.passkeys?.length ?? 0) > 0 && recoveryHashes && { recoveryHashes }),
    };
    this.persons = this.persons.map((p) => (p.id === personId ? next : p));
    await this.save();
  }

  /** New recovery codes, the old ones stop working; undefined without a second factor. */
  async newRecovery(personId: string): Promise<string[] | undefined> {
    const person = this.persons.find((p) => p.id === personId);
    if (!person || !hasSecondFactor(person)) return undefined;
    const codes = newRecoveryCodes();
    const next: StoredPerson = { ...person, recoveryHashes: codes.map(recoveryHash) };
    this.persons = this.persons.map((p) => (p.id === personId ? next : p));
    await this.save();
    return codes;
  }

  /** Replaces the passkeys of a person (passkeys.ts adds, renames, counts and removes). */
  async setPasskeys(personId: string, passkeys: readonly StoredPasskey[]): Promise<void> {
    this.persons = this.persons.map((p) => (p.id === personId ? { ...p, passkeys } : p));
    await this.save();
  }

  private byLink(link: string): StoredPerson | undefined {
    if (!link.startsWith(LINK_PREFIX)) return undefined;
    const wanted = sha256(link);
    const now = this.now();
    return this.persons.find(
      (p) =>
        p.linkHash !== undefined &&
        p.linkUntil !== undefined &&
        p.linkUntil > now &&
        sameText(p.linkHash, wanted),
    );
  }

  private byName(name: string): StoredPerson | undefined {
    const wanted = name.normalize("NFC").trim().toLowerCase();
    return this.persons.find((p) => p.name.toLowerCase() === wanted);
  }

  private nameTaken(name: string, except?: string): boolean {
    const found = this.byName(name);
    return found !== undefined && found.id !== except;
  }

  private locked(key: string, max: number): boolean {
    const now = this.now();
    const tries = (this.wrong.get(key) ?? []).filter((at) => now - at < LOCK_MS);
    if (tries.length === 0) this.wrong.delete(key);
    else this.wrong.set(key, tries);
    return tries.length >= max;
  }

  private noteWrong(key: string): void {
    this.wrong.set(key, [...(this.wrong.get(key) ?? []), this.now()]);
    // Keep the memory small when many addresses try.
    if (this.wrong.size > 10_000) {
      const oldest = this.wrong.keys().next().value;
      if (oldest !== undefined) this.wrong.delete(oldest);
    }
  }

  private save(): Promise<void> {
    const dir = this.options.dir;
    if (!dir || this.kept !== "disk") return Promise.resolve();
    const text = `${JSON.stringify({ persons: this.persons }, null, 2)}\n`;
    this.saving = this.saving
      .catch(() => undefined)
      .then(() => writeSealed(join(dir, "persons.json"), text));
    return this.saving;
  }

  private saveSessions(): Promise<void> {
    const dir = this.options.dir;
    if (!dir || this.kept !== "disk") return Promise.resolve();
    const text = `${JSON.stringify({ sessions: this.sessions }, null, 2)}\n`;
    this.savingSessions = this.savingSessions
      .catch(() => undefined)
      .then(() => writeSealed(join(dir, "sessions.json"), text));
    return this.savingSessions;
  }
}

async function writeSealed(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.tmp`;
  await writeFile(temp, seal(text), { mode: 0o600 });
  await rename(temp, file);
}
