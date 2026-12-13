/**
 * Keys for AI assistants that talk to DomusVox through the MCP server (#497, D68).
 *
 * Like a tablet (D61), every AI gets its own key (`dvxai_…`, 32 random bytes)
 * with a name and a right, created in the Workbench; only the key's SHA-256
 * hash is kept (tablets/ai-keys.json in the data folder). The right is
 * "read" or "suggest", never switching or setting up: an AI suggests, a
 * person accepts. A key can expire and can hide the devices or the live
 * state of the house. The fuse box is never shared unless the person shares
 * it with that key ("electrical"). Every tool call goes into a short log the Workbench
 * shows; the log keeps the tool and a line of what it did, never the
 * conversation.
 */
/* The file name is the configured data folder plus a fixed name, never text from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname } from "node:path";
import { readJson, sameOrigin, sendJson } from "./server.ts";
import { readSealed, seal } from "./sealed.ts";

/** What an AI may do; "suggest" includes "read". */
export const AI_RIGHTS = ["read", "suggest"] as const;
export type AiRight = (typeof AI_RIGHTS)[number];

/** Parts of the house a key can hide from its AI. */
export const AI_HIDDEN = ["devices", "state"] as const;
export type AiHidden = (typeof AI_HIDDEN)[number];

/** Parts of the house a key sees only when the person shares them; off for every key unless chosen. */
export const AI_SHARED = ["electrical"] as const;
export type AiShared = (typeof AI_SHARED)[number];

/** Keeps only known shared parts, each once. */
export function cleanShared(value: unknown): AiShared[] {
  return Array.isArray(value)
    ? [...new Set(value)].filter((s): s is AiShared =>
        (AI_SHARED as readonly unknown[]).includes(s),
      )
    : [];
}

export const AI_KEY_PREFIX = "dvxai_";
/** Log entries kept, newest first. */
export const AI_LOG_SIZE = 200;
/** Last use is written to disk at most this often per key. */
const USED_WRITE_MS = 5 * 60_000;

export interface AiKeyInfo {
  readonly id: string;
  readonly name: string;
  readonly right: AiRight;
  readonly hide: readonly AiHidden[];
  /** Parts shared on top, e.g. the fuse box; missing on keys made before (#497): none. */
  readonly share?: readonly AiShared[];
  readonly created: string;
  /** ISO 8601; the key stops working then. */
  readonly expires?: string | undefined;
  readonly lastUsed?: string | undefined;
}

interface StoredAiKey extends AiKeyInfo {
  readonly keyHash: string;
}

export interface AiLogEntry {
  readonly at: string;
  /** The key's name, as it was then. */
  readonly key: string;
  readonly tool: string;
  readonly ok: boolean;
  /** One line of what happened, e.g. "Flachheizkörper in Bad → Vorschlag 1". */
  readonly summary?: string | undefined;
}

export function isAiRight(value: unknown): value is AiRight {
  return typeof value === "string" && (AI_RIGHTS as readonly string[]).includes(value);
}

/** True if a key with `right` may use a tool that needs `needed`. */
export function aiAllows(right: AiRight, needed: AiRight): boolean {
  return AI_RIGHTS.indexOf(right) >= AI_RIGHTS.indexOf(needed);
}

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

/** A key's name: trimmed, at most 60 characters, never empty. */
export function cleanKeyName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.replace(/\s+/gu, " ").trim().slice(0, 60);
  return name === "" ? undefined : name;
}

export interface NewAiKey {
  readonly name: string;
  readonly right: AiRight;
  readonly hide?: readonly AiHidden[];
  readonly share?: readonly AiShared[];
  /** Days until the key stops working; never if missing. */
  readonly days?: number;
}

export interface AiKeyRegistryOptions {
  /** The JSON file; leave out to keep keys in memory only. */
  readonly file?: string | undefined;
  readonly now?: () => number;
}

export class AiKeyRegistry {
  private keys: StoredAiKey[] = [];
  private log: AiLogEntry[] = [];
  private readonly written = new Map<string, number>();
  private kept: "disk" | "memory" = "memory";
  private saving: Promise<void> = Promise.resolve();
  private readonly now: () => number;

  constructor(private readonly options: AiKeyRegistryOptions = {}) {
    this.now = options.now ?? Date.now;
  }

  /** Reads the keys and the log; call once at start. */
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
      const data = JSON.parse(await readSealed(file)) as { keys?: unknown; log?: unknown };
      if (Array.isArray(data.keys)) {
        this.keys = (data.keys as StoredAiKey[]).filter(
          (k) =>
            typeof k.id === "string" &&
            typeof k.keyHash === "string" &&
            typeof k.name === "string" &&
            isAiRight(k.right),
        );
      }
      if (Array.isArray(data.log)) this.log = (data.log as AiLogEntry[]).slice(0, AI_LOG_SIZE);
    } catch {
      // No key yet, or a file that cannot be read: no AI may come in.
    }
    return this.kept;
  }

  list(): AiKeyInfo[] {
    return this.keys.map(info);
  }

  entries(): readonly AiLogEntry[] {
    return this.log;
  }

  /** Creates a key; the key in the answer is never shown again. */
  async create(request: NewAiKey): Promise<{ readonly key: string; readonly info: AiKeyInfo }> {
    const now = this.now();
    const key = AI_KEY_PREFIX + randomBytes(32).toString("base64url");
    const days = request.days;
    const stored: StoredAiKey = {
      id: randomUUID(),
      name: request.name,
      right: request.right,
      hide: [...new Set(request.hide ?? [])].filter((h) =>
        (AI_HIDDEN as readonly string[]).includes(h),
      ),
      share: cleanShared(request.share),
      created: new Date(now).toISOString(),
      ...(days !== undefined &&
        Number.isFinite(days) &&
        days > 0 && { expires: new Date(now + days * 86_400_000).toISOString() }),
      keyHash: hash(key),
    };
    this.keys = [...this.keys, stored];
    await this.save();
    return { key, info: info(stored) };
  }

  /** The key's settings, or undefined for an unknown or expired key. Notes its last use. */
  authenticate(key: string | undefined): AiKeyInfo | undefined {
    if (!key?.startsWith(AI_KEY_PREFIX)) return undefined;
    const wanted = hash(key);
    const found = this.keys.find((k) => sameText(k.keyHash, wanted));
    if (!found) return undefined;
    const now = this.now();
    if (found.expires && Date.parse(found.expires) <= now) return undefined;
    const used: StoredAiKey = { ...found, lastUsed: new Date(now).toISOString() };
    this.keys = this.keys.map((k) => (k.id === found.id ? used : k));
    if (now - (this.written.get(found.id) ?? 0) > USED_WRITE_MS) {
      this.written.set(found.id, now);
      void this.save();
    }
    return info(used);
  }

  /** Removes a key; it stops working at once. Throws "unknown" for an unknown id. */
  async remove(id: string): Promise<void> {
    if (!this.keys.some((k) => k.id === id)) throw new Error("unknown");
    this.keys = this.keys.filter((k) => k.id !== id);
    this.written.delete(id);
    await this.save();
  }

  /** Notes a tool call; kept on disk with the next write. */
  record(entry: Omit<AiLogEntry, "at">): void {
    this.log = [{ at: new Date(this.now()).toISOString(), ...entry }, ...this.log].slice(
      0,
      AI_LOG_SIZE,
    );
    void this.save();
  }

  keptOn(): "disk" | "memory" {
    return this.kept;
  }

  /** Writes the file through a temporary file, one write after the other. */
  private save(): Promise<void> {
    const file = this.options.file;
    if (!file || this.kept !== "disk") return Promise.resolve();
    this.saving = this.saving
      .catch(() => undefined)
      .then(async () => {
        const text = `${JSON.stringify({ keys: this.keys, log: this.log }, null, 2)}\n`;
        const temp = `${file}.tmp`;
        await writeFile(temp, seal(text), { mode: 0o600 });
        await rename(temp, file);
      });
    return this.saving;
  }
}

function info(k: StoredAiKey): AiKeyInfo {
  return {
    id: k.id,
    name: k.name,
    right: k.right,
    hide: k.hide,
    share: cleanShared(k.share),
    created: k.created,
    ...(k.expires !== undefined && { expires: k.expires }),
    ...(k.lastUsed !== undefined && { lastUsed: k.lastUsed }),
  };
}

/** Compares two strings in constant time for equal lengths. */
function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Answers /api/ai-keys for the Workbench. Returns false for every other path.
 * Call accessGate() first: everything under /api/ai-keys needs "setup".
 *
 *   GET    /api/ai-keys        { keys, log, kept }
 *   POST   /api/ai-keys        { name, right, hide?, share?, days? } → 201 { key, info }; the key is shown once
 *   DELETE /api/ai-keys/<id>   the key stops working at once
 */
export async function handleAiKeyRequest(
  req: IncomingMessage,
  res: ServerResponse,
  registry: AiKeyRegistry,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const path = (req.url ?? "/").split("?")[0] ?? "/";
  if (path !== "/api/ai-keys" && !path.startsWith("/api/ai-keys/")) return false;
  const method = req.method ?? "GET";
  if (path === "/api/ai-keys" && method === "GET") {
    sendJson(
      res,
      200,
      { keys: registry.list(), log: registry.entries(), kept: registry.keptOn() },
      headers,
    );
    return true;
  }
  if (!sameOrigin(req)) {
    sendJson(res, 403, { error: "Changes are only accepted from DomusVox itself." }, headers);
    return true;
  }
  if (path === "/api/ai-keys" && method === "POST") {
    const data = (await readJson(req)) as
      | { name?: unknown; right?: unknown; hide?: unknown; share?: unknown; days?: unknown }
      | undefined;
    const name = cleanKeyName(data?.name);
    const hide = Array.isArray(data?.hide)
      ? data.hide.filter((h): h is AiHidden => (AI_HIDDEN as readonly unknown[]).includes(h))
      : [];
    const days =
      typeof data?.days === "number" && data.days > 0 && data.days <= 3650 ? data.days : undefined;
    if (!name || !isAiRight(data?.right)) {
      sendJson(res, 400, { error: "An AI key needs a name and a right." }, headers);
      return true;
    }
    sendJson(
      res,
      201,
      await registry.create({
        name,
        right: data.right,
        hide,
        share: cleanShared(data.share),
        ...(days !== undefined && { days }),
      }),
      headers,
    );
    return true;
  }
  const one = /^\/api\/ai-keys\/([\w-]{1,64})$/u.exec(path);
  if (one?.[1] && method === "DELETE") {
    try {
      await registry.remove(one[1]);
    } catch {
      sendJson(res, 404, { error: "No such key." }, headers);
      return true;
    }
    res.writeHead(204, headers).end();
    return true;
  }
  sendJson(res, 405, { error: "Not allowed." }, headers);
  return true;
}
