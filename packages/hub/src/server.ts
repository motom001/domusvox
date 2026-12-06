/**
 * The device hub in the DomusVox server (D53): every smart home integration
 * (Homey first) feeds it, every view talks only to it.
 *
 *   GET  /api/devices          { sources, devices }
 *   GET  /api/devices/events   Server-Sent Events: "status" on every change,
 *                              "command" when a command failed
 *   POST /api/devices/command  { deviceId, action, position? } → 202 { id }
 *
 * A command is answered at once with its id; whether it worked shows in the
 * states that follow. Commands are accepted only from pages of this server.
 */
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Command } from "@domusvox/core";
import type {
  CommandFailed,
  HubDevice,
  HubStatus,
  SourceDevice,
  SourceInfo,
  SourcePlace,
  SourceProblem,
} from "./messages.ts";

/** What an integration's server side offers the hub. */
export interface SourceStatus {
  readonly connected: boolean;
  readonly problem?: SourceProblem | undefined;
  readonly devices: readonly SourceDevice[];
  /** Floors and rooms as the system keeps them (#366). */
  readonly places?: readonly SourcePlace[] | undefined;
}

export interface Source {
  /** "homey"; device ids of this source start with it. */
  readonly id: string;
  readonly name: string;
  status(): SourceStatus;
  subscribe(listener: (status: SourceStatus) => void): () => void;
  start(): void;
  stop(): void;
  /** Resolves when the system accepted the command; rejects if it refused it. */
  execute(command: Command): Promise<void>;
}

export type HubEvent =
  | { readonly type: "status"; readonly status: HubStatus }
  | { readonly type: "command"; readonly failed: CommandFailed };

type HubListener = (event: HubEvent) => void;

export class DeviceHub {
  private readonly sources = new Map<string, { source: Source; unsubscribe: () => void }>();
  private readonly listeners = new Set<HubListener>();

  /** Adds an integration (or replaces the one with the same id) and starts it. */
  add(source: Source): void {
    this.remove(source.id, false);
    const unsubscribe = source.subscribe(() => {
      this.emit({ type: "status", status: this.status() });
    });
    this.sources.set(source.id, { source, unsubscribe });
    source.start();
    this.emit({ type: "status", status: this.status() });
  }

  /** Stops and removes an integration; its devices leave with it. */
  remove(id: string, announce = true): void {
    const entry = this.sources.get(id);
    if (!entry) return;
    entry.unsubscribe();
    entry.source.stop();
    this.sources.delete(id);
    if (announce) this.emit({ type: "status", status: this.status() });
  }

  has(id: string): boolean {
    return this.sources.has(id);
  }

  stop(): void {
    for (const id of [...this.sources.keys()]) this.remove(id, false);
  }

  status(): HubStatus {
    const sources: SourceInfo[] = [];
    const devices: HubDevice[] = [];
    const places: (SourcePlace & { source: string })[] = [];
    for (const { source } of this.sources.values()) {
      const status = source.status();
      for (const place of status.places ?? []) places.push({ ...place, source: source.id });
      sources.push({
        id: source.id,
        name: source.name,
        connected: status.connected,
        ...(status.problem ? { problem: status.problem } : {}),
      });
      for (const device of status.devices) {
        // A system that cannot be reached: its devices say why they are unknown.
        const state =
          status.connected || device.state.kind !== "unavailable"
            ? device.state
            : { kind: "unavailable" as const, offline: source.name };
        devices.push({ ...device, state, source: source.id });
      }
    }
    return {
      sources,
      devices: devices.sort((a, b) => a.id.localeCompare(b.id)),
      ...(places.length > 0 ? { places } : {}),
    };
  }

  subscribe(listener: HubListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Hands a command to the integration of its device. Returns the command id
   * at once, or undefined if no integration knows the device.
   */
  execute(command: Command): string | undefined {
    const entry = [...this.sources.values()].find(({ source }) =>
      source.status().devices.some((d) => d.id === command.deviceId),
    );
    if (!entry) return undefined;
    const id = randomUUID();
    entry.source.execute(command).catch(() => {
      this.emit({
        type: "command",
        failed: { id, deviceId: command.deviceId, source: entry.source.name },
      });
    });
    return id;
  }

  private emit(event: HubEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): void {
  res.writeHead(status, { ...headers, ...JSON_HEADERS }).end(JSON.stringify(body));
}

/** True if a browser request comes from a page of this same server. */
export function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // not sent by a browser page (curl, tests)
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/** Reads a JSON request body of at most `limit` bytes; undefined if it is none. */
export async function readJson(req: IncomingMessage, limit = 2048): Promise<unknown> {
  const type = req.headers["content-type"] ?? "";
  if (!type.startsWith("application/json")) return undefined;
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) return undefined;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    return undefined;
  }
}

export function parseCommand(data: unknown): Command | undefined {
  const c = data as { deviceId?: unknown; action?: unknown; position?: unknown } | null;
  if (!c || typeof c !== "object" || typeof c.deviceId !== "string") return undefined;
  if (c.action === "turn_on" || c.action === "turn_off") {
    return { deviceId: c.deviceId, action: c.action };
  }
  if (c.action === "set_position" && typeof c.position === "number") {
    return { deviceId: c.deviceId, action: "set_position", position: c.position };
  }
  return undefined;
}

/** Answers the requests under /api/devices. Returns false for every other path. */
export async function handleHubRequest(
  req: IncomingMessage,
  res: ServerResponse,
  hub: DeviceHub,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const path = (req.url ?? "/").split("?")[0];
  if (path !== "/api/devices" && !path?.startsWith("/api/devices/")) return false;

  if (path === "/api/devices" && req.method === "GET") {
    sendJson(res, 200, hub.status(), headers);
    return true;
  }

  if (path === "/api/devices/events" && req.method === "GET") {
    res.writeHead(200, {
      ...headers,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    const send = (event: HubEvent) => {
      const body = event.type === "status" ? event.status : event.failed;
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(body)}\n\n`);
    };
    send({ type: "status", status: hub.status() });
    const unsubscribe = hub.subscribe(send);
    // A comment line every 25 seconds keeps proxies from closing a quiet stream.
    const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), 25_000);
    req.on("close", () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
    return true;
  }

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
    const id = hub.execute(command);
    if (!id) {
      sendJson(res, 404, { error: "No smart home system knows this device." }, headers);
      return true;
    }
    sendJson(res, 202, { id }, headers);
    return true;
  }

  sendJson(res, 405, { error: "Not allowed." }, headers);
  return true;
}
