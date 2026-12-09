/**
 * The Workbench on the wall (#129, D61): a tablet that may only switch can be
 * unlocked for setting up with a PIN, for 15 minutes. Five wrong PINs lock
 * it for five minutes. Any device that may set up sets, changes or switches
 * off the PIN, so a forgotten PIN is reset there. Only a scrypt hash is kept
 * (tablets/pin.json in the data folder).
 *
 *   GET    /api/pin          { set, unlockedUntil? }                     (view)
 *   POST   /api/pin/unlock   { pin }: "set up" on this tablet for 15 min  (view)
 *   POST   /api/pin/lock     ends it now                                  (view)
 *   PUT    /api/pin          { pin }: set or change                       (set up)
 *   DELETE /api/pin          switch the PIN off                           (set up)
 */
/* The file name is the configured data folder plus a fixed name, never text from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname } from "node:path";
import type { Requester } from "./access.ts";
import { readJson, sameOrigin, sendJson } from "./server.ts";
import { readSealed, seal } from "./sealed.ts";

export const UNLOCK_MS = 15 * 60_000;
export const MAX_WRONG_PINS = 5;
export const LOCKOUT_MS = 5 * 60_000;

/** 4 to 8 digits. */
export function isPin(value: unknown): value is string {
  return typeof value === "string" && /^\d{4,8}$/u.test(value);
}

const derive = (pin: string, salt: Buffer) => scryptSync(pin, salt, 32);

export type UnlockResult =
  | { readonly ok: true; readonly until: string }
  | {
      readonly ok: false;
      readonly reason: "wrong" | "locked" | "noPin";
      readonly retryAt?: string;
    };

export class PinLock {
  private stored: { salt: string; hash: string } | undefined;
  private readonly unlocked = new Map<string, number>();
  private wrong: number[] = [];
  private lockedUntil = 0;
  private readonly now: () => number;

  constructor(private readonly options: { file?: string | undefined; now?: () => number } = {}) {
    this.now = options.now ?? Date.now;
  }

  async load(): Promise<void> {
    if (!this.options.file) return;
    try {
      const data = JSON.parse(await readSealed(this.options.file)) as {
        salt?: unknown;
        hash?: unknown;
      };
      if (typeof data.salt === "string" && typeof data.hash === "string") {
        this.stored = { salt: data.salt, hash: data.hash };
      }
    } catch {
      // No PIN set.
    }
  }

  isSet(): boolean {
    return this.stored !== undefined;
  }

  /** Until when this tablet may set up, if it was unlocked. */
  unlockedUntil(tabletId: string | undefined): number | undefined {
    if (!tabletId) return undefined;
    const until = this.unlocked.get(tabletId);
    if (until === undefined) return undefined;
    if (until <= this.now()) {
      this.unlocked.delete(tabletId);
      return undefined;
    }
    return until;
  }

  unlock(tabletId: string, pin: string): UnlockResult {
    const now = this.now();
    if (!this.stored) return { ok: false, reason: "noPin" };
    if (this.lockedUntil > now) {
      return { ok: false, reason: "locked", retryAt: new Date(this.lockedUntil).toISOString() };
    }
    const expected = Buffer.from(this.stored.hash, "hex");
    const given = derive(pin, Buffer.from(this.stored.salt, "hex"));
    if (!timingSafeEqual(expected, given)) {
      this.wrong = [...this.wrong.filter((at) => now - at < LOCKOUT_MS), now];
      if (this.wrong.length >= MAX_WRONG_PINS) {
        this.wrong = [];
        this.lockedUntil = now + LOCKOUT_MS;
        return { ok: false, reason: "locked", retryAt: new Date(this.lockedUntil).toISOString() };
      }
      return { ok: false, reason: "wrong" };
    }
    this.wrong = [];
    const until = now + UNLOCK_MS;
    this.unlocked.set(tabletId, until);
    return { ok: true, until: new Date(until).toISOString() };
  }

  lock(tabletId: string): void {
    this.unlocked.delete(tabletId);
  }

  async set(pin: string): Promise<void> {
    const salt = randomBytes(16);
    this.stored = { salt: salt.toString("hex"), hash: derive(pin, salt).toString("hex") };
    this.lockedUntil = 0;
    this.wrong = [];
    await this.write();
  }

  /** Switches the PIN off; every unlocked tablet is locked again. */
  async clear(): Promise<void> {
    this.stored = undefined;
    this.unlocked.clear();
    await this.write();
  }

  private async write(): Promise<void> {
    const file = this.options.file;
    if (!file) return;
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    const temp = `${file}.tmp`;
    await writeFile(temp, seal(`${JSON.stringify(this.stored ?? {})}\n`), { mode: 0o600 });
    await rename(temp, file);
  }
}

/**
 * The requester as the PIN makes it: a paired tablet unlocked with the PIN
 * may set up until the time runs out.
 */
export function withPin(requester: Requester, pin: PinLock): Requester {
  const until = pin.unlockedUntil(requester.tablet?.id);
  if (until === undefined) return { ...requester, pinSet: pin.isSet() };
  return {
    ...requester,
    role: "setup",
    pinSet: pin.isSet(),
    unlockedUntil: new Date(until).toISOString(),
  };
}

/** Answers /api/pin…; returns false for every other path. Call accessGate() first. */
export async function handlePinRequest(
  req: IncomingMessage,
  res: ServerResponse,
  pin: PinLock,
  requester: Requester,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const path = (req.url ?? "/").split("?")[0] ?? "/";
  if (path !== "/api/pin" && !path.startsWith("/api/pin/")) return false;
  const method = req.method ?? "GET";
  if (method !== "GET" && !sameOrigin(req)) {
    sendJson(res, 403, { error: "Only from DomusVox itself." }, headers);
    return true;
  }
  const tabletId = requester.tablet?.id;

  if (path === "/api/pin" && method === "GET") {
    const until = pin.unlockedUntil(tabletId);
    sendJson(
      res,
      200,
      {
        set: pin.isSet(),
        ...(until !== undefined && { unlockedUntil: new Date(until).toISOString() }),
      },
      headers,
    );
    return true;
  }
  if (path === "/api/pin/unlock" && method === "POST") {
    const data = (await readJson(req)) as { pin?: unknown } | undefined;
    if (!tabletId || !isPin(data?.pin)) {
      sendJson(res, 400, { error: "Enter the PIN.", reason: "wrong" }, headers);
      return true;
    }
    const result = pin.unlock(tabletId, data.pin);
    if (result.ok) sendJson(res, 200, { unlockedUntil: result.until }, headers);
    else
      sendJson(
        res,
        result.reason === "locked" ? 429 : 400,
        { error: "Not unlocked.", ...result },
        headers,
      );
    return true;
  }
  if (path === "/api/pin/lock" && method === "POST") {
    if (tabletId) pin.lock(tabletId);
    res.writeHead(204, headers).end();
    return true;
  }
  if (path === "/api/pin" && method === "PUT") {
    const data = (await readJson(req)) as { pin?: unknown } | undefined;
    if (!isPin(data?.pin)) {
      sendJson(res, 400, { error: "A PIN has 4 to 8 digits.", reason: "format" }, headers);
      return true;
    }
    await pin.set(data.pin);
    res.writeHead(204, headers).end();
    return true;
  }
  if (path === "/api/pin" && method === "DELETE") {
    await pin.clear();
    res.writeHead(204, headers).end();
    return true;
  }
  sendJson(res, 405, { error: "Not allowed." }, headers);
  return true;
}
