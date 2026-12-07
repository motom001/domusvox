/**
 * Reading the home network from the system that runs it (#467): FRITZ!Box,
 * TP-Link Omada, UniFi. Each is a reader set up on this server (address and
 * password, secret or key stay here, never in a browser); a view asks this
 * server, this server asks the system and answers the reading, which the
 * view merges into the house (`applyNetworkReading` in the core).
 *
 *   GET  /api/network/sources        the readers set up: [{ id, name }]
 *   POST /api/network/<id>/read      read now: the reading, or { error, reason }
 *
 * Only counts of clients ever leave the reader; their names and addresses
 * are dropped inside the integration packages.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { NetworkReading } from "@domusvox/core";
import { sameOrigin, sendJson } from "./server.ts";

export interface NetworkReader {
  /** "fritzbox", "omada", "unifi". */
  readonly id: string;
  /** What people know it as: "FRITZ!Box". */
  readonly name: string;
  readonly read: () => Promise<NetworkReading>;
}

/** An error a reader throws carries one of these reasons. */
const STATUS: Record<string, number> = { login: 502, answer: 502, unreachable: 504 };

export async function handleNetworkRequest(
  req: IncomingMessage,
  res: ServerResponse,
  readers: readonly NetworkReader[],
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://domusvox");
  const path = url.pathname;
  if (!path.startsWith("/api/network/")) return false;

  if (path === "/api/network/sources") {
    if (req.method !== "GET") {
      sendJson(res, 405, { error: "Not allowed." }, headers);
      return true;
    }
    sendJson(
      res,
      200,
      readers.map((r) => ({ id: r.id, name: r.name })),
      headers,
    );
    return true;
  }

  const match = /^\/api\/network\/([a-z0-9-]{1,32})\/read$/u.exec(path);
  const reader = match ? readers.find((r) => r.id === match[1]) : undefined;
  if (!reader) {
    sendJson(res, 404, { error: "No such network source." }, headers);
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
