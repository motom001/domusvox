/**
 * The Overpass cache in the DomusVox server (#209, decision D52).
 *
 * The setup assistant asks the DomusVox server instead of the public Overpass
 * servers. The server asks them in turn, keeps every good answer in its data
 * folder and gives the kept answer again for the same place, even when all
 * Overpass servers are busy or down.
 *
 * - Only DomusVox's own question is accepted (buildings and roads around a
 *   point, query.ts); the server is no open proxy.
 * - The position is rounded to about 10 metres before it is asked or kept;
 *   no address and nothing about the person is stored, only the area.
 * - Without a writable data folder the answers are kept in memory only.
 *
 * Configuration: DOMUSVOX_DATA (the data folder, /data in the container).
 */
/* File names here are the configured data folder plus a SHA-256 hex digest,
   never text from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { overpassQuery, readOverpassQuery } from "./query.ts";

const PUBLIC_SERVERS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

export interface OverpassCacheOptions {
  /** Folder for kept answers; leave out to keep them in memory only. */
  readonly dir?: string | undefined;
  /** Overpass servers, asked in turn. */
  readonly servers?: readonly string[];
  /** How long an answer counts as fresh, in ms (default 30 days). Older ones are used only when Overpass fails. */
  readonly maxAgeMs?: number;
  /** How long to wait for one Overpass server, in ms (default 20000). */
  readonly timeoutMs?: number;
  /** Sent as User-Agent, as the Overpass usage rules ask. */
  readonly userAgent?: string;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
}

interface Kept {
  readonly at: number;
  readonly body: string;
}

/** Digits after the decimal point that are kept: 4 is about 10 metres. */
const ROUND = 4;

/** The same question for a rounded position: what is asked upstream and kept. */
export function roundedQuery(query: string): string | undefined {
  const read = readOverpassQuery(query);
  if (!read) return undefined;
  const round = (n: number) => Number(n.toFixed(ROUND));
  return overpassQuery(
    { lat: round(read.location.lat), lon: round(read.location.lon) },
    read.radius,
  );
}

export type CacheAnswer =
  | { readonly status: "fresh" | "asked" | "stale"; readonly body: string }
  | { readonly status: "busy" | "failed" };

export class OverpassCache {
  private readonly memory = new Map<string, Kept>();
  private readonly running = new Map<string, Promise<CacheAnswer>>();
  private readonly servers: readonly string[];
  private readonly fetch: typeof fetch;
  private readonly now: () => number;
  private dirReady: Promise<boolean> | undefined;

  constructor(private readonly options: OverpassCacheOptions = {}) {
    this.servers = options.servers ?? PUBLIC_SERVERS;
    this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.now = options.now ?? Date.now;
  }

  /** Answers a DomusVox Overpass question; undefined if it is not one. */
  answer(query: string): Promise<CacheAnswer> | undefined {
    const rounded = roundedQuery(query);
    if (!rounded) return undefined;
    const key = createHash("sha256").update(rounded).digest("hex");
    // Two tablets asking for the same place at once share one request.
    let pending = this.running.get(key);
    if (!pending) {
      pending = this.resolve(key, rounded).finally(() => this.running.delete(key));
      this.running.set(key, pending);
    }
    return pending;
  }

  private async resolve(key: string, query: string): Promise<CacheAnswer> {
    const kept = await this.read(key);
    if (kept && this.now() - kept.at < (this.options.maxAgeMs ?? 30 * 24 * 3600_000)) {
      return { status: "fresh", body: kept.body };
    }
    const asked = await this.ask(query);
    if ("body" in asked) {
      await this.keep(key, { at: this.now(), body: asked.body });
      return { status: "asked", body: asked.body };
    }
    // Overpass failed: an older answer is better than none.
    if (kept) return { status: "stale", body: kept.body };
    return asked;
  }

  /** Asks the servers in turn; the first answer that looks like Overpass JSON wins. */
  private async ask(query: string): Promise<{ body: string } | { status: "busy" | "failed" }> {
    let busy = false;
    for (const url of this.servers) {
      try {
        const response = await this.fetch(url, {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/x-www-form-urlencoded",
            ...(this.options.userAgent ? { "User-Agent": this.options.userAgent } : {}),
          },
          body: new URLSearchParams({ data: query }).toString(),
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 20_000),
        });
        if (response.status === 429 || response.status === 502 || response.status === 504) {
          busy = true;
          continue;
        }
        if (!response.ok) continue;
        const body = await response.text();
        const data = JSON.parse(body) as { elements?: unknown };
        if (Array.isArray(data.elements)) return { body };
      } catch {
        busy = true; // no answer in time or no network: try the next one
      }
    }
    return { status: busy ? "busy" : "failed" };
  }

  /** Where answers are kept: "disk" if the data folder is writable, else "memory". */
  async keptOn(): Promise<"disk" | "memory"> {
    if (!(await this.folder()) || !this.options.dir) return "memory";
    const probe = join(this.options.dir, ".write-test");
    try {
      // A fixed name inside the configured folder.
      await writeFile(probe, "");
      await rm(probe, { force: true });
      return "disk";
    } catch {
      return "memory";
    }
  }

  private folder(): Promise<boolean> {
    const dir = this.options.dir;
    if (!dir) return Promise.resolve(false);
    this.dirReady ??= mkdir(dir, { recursive: true }).then(
      () => true,
      () => false,
    );
    return this.dirReady;
  }

  private async read(key: string): Promise<Kept | undefined> {
    const inMemory = this.memory.get(key);
    if (inMemory || !this.options.dir || !(await this.folder())) return inMemory;
    try {
      // The file name is a SHA-256 hex digest, never text from a request.
      const kept = JSON.parse(
        await readFile(join(this.options.dir, `${key}.json`), "utf8"),
      ) as Kept;
      if (typeof kept.at !== "number" || typeof kept.body !== "string") return undefined;
      this.memory.set(key, kept);
      return kept;
    } catch {
      return undefined;
    }
  }

  private async keep(key: string, kept: Kept): Promise<void> {
    this.memory.set(key, kept);
    if (!this.options.dir || !(await this.folder())) return;
    const file = join(this.options.dir, `${key}.json`);
    try {
      // Written next to it first, so a power cut never leaves half a file.
      await writeFile(`${file}.tmp`, JSON.stringify(kept));
      await rename(`${file}.tmp`, file);
    } catch {
      // A read-only or full disk only costs the cache, not the answer.
    }
  }
}

async function readForm(req: IncomingMessage, limit = 4096): Promise<string | undefined> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) return undefined;
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8")).get("data") ?? undefined;
}

/**
 * Answers /api/overpass. Returns false for every other path.
 *
 *   GET  /api/overpass  { cache: true }, so the setup assistant knows to use it
 *   POST /api/overpass  like an Overpass server: form field "data" with the query
 *
 * The answer says where it came from in the header X-DomusVox-Cache
 * (fresh, asked or stale). When Overpass is busy and nothing is kept, it
 * answers 502 like the public servers, so the assistant waits and asks again.
 */
export async function handleOverpassRequest(
  req: IncomingMessage,
  res: ServerResponse,
  cache: OverpassCache,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const path = (req.url ?? "/").split("?")[0];
  if (path !== "/api/overpass") return false;
  const json = { ...headers, "Content-Type": "application/json; charset=utf-8" };

  if (req.method === "GET") {
    res.writeHead(200, { ...json, "Cache-Control": "no-store" }).end('{"cache":true}');
    return true;
  }
  if (req.method !== "POST") {
    res.writeHead(405, { ...json, Allow: "GET, POST" }).end('{"error":"Not allowed."}');
    return true;
  }
  const query = await readForm(req);
  const pending = query === undefined ? undefined : cache.answer(query);
  if (!pending) {
    res.writeHead(400, json).end('{"error":"Only DomusVox\'s own question is answered here."}');
    return true;
  }
  const answer = await pending;
  if ("body" in answer) {
    res
      .writeHead(200, { ...json, "Cache-Control": "no-store", "X-DomusVox-Cache": answer.status })
      .end(answer.body);
  } else if (answer.status === "busy") {
    res
      .writeHead(502, { ...json, "Retry-After": "30" })
      .end('{"error":"Overpass is busy and nothing is kept for this place yet."}');
  } else {
    res.writeHead(503, json).end('{"error":"Overpass did not answer."}');
  }
  return true;
}
