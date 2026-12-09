/**
 * Reading the home network from the system that runs it (#467): FRITZ!Box,
 * TP-Link Omada, UniFi. Each is a reader set up on this server (address and
 * password, secret or key stay here, never in a browser); a view asks this
 * server, this server asks the system and answers the reading, which the
 * view merges into the house (`applyNetworkReading` in the core).
 *
 *   GET    /api/network/sources?home=<id>     the readers set up: [{ id, name, home? }]
 *   POST   /api/network/<id>/read?home=<id>   read now: the reading, or { error, reason }
 *   PUT    /api/network/<id>/home?home=<id>   the reader belongs to this home from now on
 *   DELETE /api/network/<id>/home?home=<id>   it belongs to no home any more
 *
 * A home network lies in one home: a reader that belongs to a home is listed
 * and read for that home only. A reader that belongs to no home yet (as all
 * did before) shows in every home until one takes it.
 *
 * Only counts of clients ever leave the reader; their names and addresses
 * are dropped inside the integration packages.
 */
/* The file name is the configured data folder plus a fixed name, never text from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname } from "node:path";
import type { NetworkReading } from "@domusvox/core";
import { askedHome, sameOrigin, sendJson } from "./server.ts";

export interface NetworkReader {
  /** "fritzbox", "omada", "unifi". */
  readonly id: string;
  /** What people know it as: "FRITZ!Box". */
  readonly name: string;
  readonly read: () => Promise<NetworkReading>;
}

/**
 * Which home each reader belongs to, kept in the data folder
 * (integrations/network.json); in memory only without one.
 */
export class NetworkHomes {
  private homes = new Map<string, string>();
  private saving: Promise<void> = Promise.resolve();

  constructor(private readonly file?: string) {}

  async load(): Promise<void> {
    if (!this.file) return;
    try {
      const data = JSON.parse(await readFile(this.file, "utf8")) as { homes?: unknown };
      if (typeof data.homes !== "object" || data.homes === null) return;
      for (const [reader, home] of Object.entries(data.homes)) {
        if (typeof home === "string" && HOME.test(home)) this.homes.set(reader, home);
      }
    } catch {
      // Nothing kept yet: every reader belongs to no home.
    }
  }

  homeOf(reader: string): string | undefined {
    return this.homes.get(reader);
  }

  /** Gives a reader to a home, or to none. */
  set(reader: string, home: string | undefined): Promise<void> {
    if (home === undefined) this.homes.delete(reader);
    else this.homes.set(reader, home);
    const file = this.file;
    if (!file) return Promise.resolve();
    const text = `${JSON.stringify({ homes: Object.fromEntries(this.homes) }, null, 2)}\n`;
    this.saving = this.saving
      .catch(() => undefined)
      .then(async () => {
        await mkdir(dirname(file), { recursive: true, mode: 0o700 });
        const temp = `${file}.tmp`;
        await writeFile(temp, text, { mode: 0o600 });
        await rename(temp, file);
      });
    return this.saving;
  }
}

const HOME = /^[a-z0-9-]{1,40}$/u;

/** An error a reader throws carries one of these reasons. */
const STATUS: Record<string, number> = { login: 502, answer: 502, unreachable: 504 };

export async function handleNetworkRequest(
  req: IncomingMessage,
  res: ServerResponse,
  readers: readonly NetworkReader[],
  headers: Readonly<Record<string, string>> = {},
  homes: NetworkHomes = new NetworkHomes(),
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://domusvox");
  const path = url.pathname;
  if (!path.startsWith("/api/network/")) return false;
  // With ?home=<id>, the readers of that home and those of no home; without, every one.
  const home = askedHome(req.url);
  const belongs = (reader: NetworkReader) => {
    const own = homes.homeOf(reader.id);
    return home === undefined || own === undefined || own === home;
  };

  if (path === "/api/network/sources") {
    if (req.method !== "GET") {
      sendJson(res, 405, { error: "Not allowed." }, headers);
      return true;
    }
    sendJson(
      res,
      200,
      readers.filter(belongs).map((r) => {
        const own = homes.homeOf(r.id);
        return { id: r.id, name: r.name, ...(own !== undefined && { home: own }) };
      }),
      headers,
    );
    return true;
  }

  const match = /^\/api\/network\/([a-z0-9-]{1,32})\/(read|home)$/u.exec(path);
  const reader = match ? readers.find((r) => r.id === match[1]) : undefined;
  if (!reader || !belongs(reader)) {
    sendJson(res, 404, { error: "No such network source." }, headers);
    return true;
  }
  if (match?.[2] === "home") {
    if (req.method !== "PUT" && req.method !== "DELETE") {
      sendJson(res, 405, { error: "Not allowed." }, headers);
      return true;
    }
    if (!sameOrigin(req)) {
      sendJson(res, 403, { error: "Not from this server." }, headers);
      return true;
    }
    if (home === undefined) {
      sendJson(res, 400, { error: "Name the home: ?home=<id>." }, headers);
      return true;
    }
    await homes.set(reader.id, req.method === "PUT" ? home : undefined);
    res.writeHead(204, headers).end();
    return true;
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Not allowed." }, headers);
    return true;
  }
  if (!sameOrigin(req)) {
    sendJson(res, 403, { error: "Not from this server." }, headers);
    return true;
  }
  try {
    sendJson(res, 200, await reader.read(), headers);
  } catch (error) {
    const reason =
      error instanceof Error && "reason" in error && typeof error.reason === "string"
        ? error.reason
        : "answer";
    sendJson(
      res,
      STATUS[reason] ?? 502,
      { error: error instanceof Error ? error.message : "Reading failed.", reason },
      headers,
    );
  }
  return true;
}
