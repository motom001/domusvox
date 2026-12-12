/**
 * The device hub in the DomusVox server (D53): every smart home integration
 * (Homey first) feeds it, every view talks only to it.
 *
 *   GET  /api/devices          { sources, devices }
 *   GET  /api/devices/events   Server-Sent Events: "status" on every change,
 *                              "command" when a command failed
 *   POST /api/devices/command  { deviceId, action, position? } → 202 { id }
 *   GET  /api/devices/<id>/picture  a camera's picture, passed through (#438)
 *   GET  /api/devices/<id>/live     its live picture (MJPEG), at most five minutes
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
  SourceLocation,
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
  /** Where the system says the house is (#366); kept out of status(), see location(). */
  readonly location?: SourceLocation | undefined;
}

export interface Source {
  /** "homey"; device ids of this source start with it. */
  readonly id: string;
  readonly name: string;
  /**
   * How close the system is to its devices (#48): 0 talks to the radio
   * itself (zigbee2mqtt), 1 (the default) goes through a smart home hub.
   * When two systems report the same hardware, the closer one is shown.
   */
  readonly nearness?: number;
  status(): SourceStatus;
  subscribe(listener: (status: SourceStatus) => void): () => void;
  start(): void;
  stop(): void;
  /** Resolves when the system accepted the command; rejects if it refused it. */
  execute(command: Command): Promise<void>;
  /**
   * A camera's picture from the system, as its answer (#438): a still one, or
   * the live one. Undefined if the device has none. The address and key stay
   * here; the server only passes the picture on and keeps nothing.
   */
  picture?(deviceId: string, live: boolean, signal: AbortSignal): Promise<Response | undefined>;
}

export type HubEvent =
  | { readonly type: "status"; readonly status: HubStatus }
  | { readonly type: "command"; readonly failed: CommandFailed };

type HubListener = (event: HubEvent) => void;

/**
 * The device hub: every smart home system of every home, each kept with the
 * home it belongs to (#47, D51). A system without a home yet (set up before
 * there were homes, or before the first home) counts for every home until a
 * home takes it over.
 */
export class DeviceHub {
  private readonly sources = new Map<
    string,
    { source: Source; home: string | undefined; unsubscribe: () => void }
  >();
  private readonly listeners = new Set<HubListener>();

  /** Adds an integration for a home (or replaces the one with the same id there) and starts it. */
  add(source: Source, home?: string): void {
    this.remove(source.id, home, false);
    const unsubscribe = source.subscribe(() => {
      this.emit({ type: "status", status: this.status() });
    });
    this.sources.set(hubKey(source.id, home), { source, home, unsubscribe });
    source.start();
    this.emit({ type: "status", status: this.status() });
  }

  /** Stops and removes an integration of a home; its devices leave with it. */
  remove(id: string, home?: string, announce = true): void {
    const key = hubKey(id, home);
    const entry = this.sources.get(key);
    if (!entry) return;
    entry.unsubscribe();
    entry.source.stop();
    this.sources.delete(key);
    if (announce) this.emit({ type: "status", status: this.status() });
  }

  /** Gives a running integration to another home, without connecting again. */
  move(id: string, from: string | undefined, to: string): void {
    const entry = this.sources.get(hubKey(id, from));
    if (!entry || from === to) return;
    this.remove(id, to, false);
    this.sources.delete(hubKey(id, from));
    this.sources.set(hubKey(id, to), { ...entry, home: to });
    this.emit({ type: "status", status: this.status() });
  }

  has(id: string, home?: string): boolean {
    return this.sources.has(hubKey(id, home));
  }

  stop(): void {
    for (const entry of [...this.sources.values()]) this.remove(entry.source.id, entry.home, false);
  }

  /**
   * Systems, devices and places: of one home (and the systems without a home
   * yet), or of every home when none is named.
   */
  status(home?: string): HubStatus {
    const sources: SourceInfo[] = [];
    const devices: HubDevice[] = [];
    const places: (SourcePlace & { source: string })[] = [];
    for (const entry of this.sources.values()) {
      if (home !== undefined && entry.home !== undefined && entry.home !== home) continue;
      const { source } = entry;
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
      devices: onePerDevice(devices, (id) => this.nearness(id)).sort((a, b) =>
        a.id.localeCompare(b.id),
      ),
      ...(places.length > 0 ? { places } : {}),
    };
  }

  /**
   * Where a system of this home says the house is (#366), for the Workbench to
   * suggest the address. Never part of status(), which every tablet sees.
   */
  location(id: string, home?: string): SourceLocation | undefined {
    const entry = this.sources.get(hubKey(id, home)) ?? this.sources.get(hubKey(id, undefined));
    return entry?.source.status().location;
  }

  subscribe(listener: HubListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private nearness(sourceId: string): number {
    for (const { source } of this.sources.values()) {
      if (source.id === sourceId) return source.nearness ?? 1;
    }
    return 1;
  }

  /**
   * Hands a command to the integration of its device. Returns the command id
   * at once, or undefined if no integration knows the device.
   */
  execute(command: Command): string | undefined {
    // A device shown once for two systems goes to the one shown (#48), also by its other id.
    const shown = this.status().devices.find(
      (d) => d.id === command.deviceId || d.aliases?.includes(command.deviceId),
    );
    const deviceId = shown?.id ?? command.deviceId;
    const entry = [...this.sources.values()].find(
      ({ source }) =>
        (!shown || source.id === shown.source) &&
        source.status().devices.some((d) => d.id === deviceId),
    );
    if (!entry) return undefined;
    command = { ...command, deviceId };
    const id = randomUUID();
    entry.source.execute(command).catch(() => {
      this.emit({
        type: "command",
        failed: { id, deviceId: command.deviceId, source: entry.source.name },
      });
    });
    return id;
  }

  /** A camera's picture from the system it belongs to; undefined if none has one. */
  async picture(
    deviceId: string,
    live: boolean,
    signal: AbortSignal,
  ): Promise<Response | undefined> {
    for (const { source } of this.sources.values()) {
      const device = source.status().devices.find((d) => d.id === deviceId);
      if (!device) continue;
      if (!device.picture || (live && device.picture !== "live") || !source.picture) {
        return undefined;
      }
      return source.picture(deviceId, live, signal);
    }
    return undefined;
  }

  private emit(event: HubEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

/**
 * One device has one source (D53, #48): a device that two systems report
 * (the same hardware and kind) is kept once, from the closest system; the
 * ids it has elsewhere go with it as aliases.
 */
export function onePerDevice(
  devices: readonly HubDevice[],
  nearness: (sourceId: string) => number,
): HubDevice[] {
  const best = new Map<string, HubDevice>();
  for (const device of devices) {
    if (!device.hardware) continue;
    const key = `${device.hardware}|${device.kind}`;
    const other = best.get(key);
    if (!other || nearness(device.source) < nearness(other.source)) best.set(key, device);
  }
  const aliases = new Map<string, string[]>();
  const kept: HubDevice[] = [];
  for (const device of devices) {
    const winner = device.hardware ? best.get(`${device.hardware}|${device.kind}`) : undefined;
    if (!winner || winner === device || winner.source === device.source) {
      kept.push(device);
      continue;
    }
    aliases.set(winner.id, [...(aliases.get(winner.id) ?? []), device.id]);
  }
  return kept.map((d) => {
    const more = aliases.get(d.id);
    return more ? { ...d, aliases: more.sort() } : d;
  });
}

function hubKey(id: string, home: string | undefined): string {
  return `${home ?? ""}/${id}`;
}

/** The home a request names with ?home=<id>; undefined if none (or not a home id). */
export function askedHome(url: string | undefined): string | undefined {
  const query = (url ?? "").split("?")[1];
  if (!query) return undefined;
  const home = new URLSearchParams(query).get("home");
  return home !== null && /^[a-z0-9-]{1,40}$/u.test(home) ? home : undefined;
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
  const c = data as {
    deviceId?: unknown;
    action?: unknown;
    position?: unknown;
    celsius?: unknown;
  } | null;
  if (!c || typeof c !== "object" || typeof c.deviceId !== "string") return undefined;
  if (c.action === "turn_on" || c.action === "turn_off") {
    return { deviceId: c.deviceId, action: c.action };
  }
  if (c.action === "set_position" && typeof c.position === "number") {
    return { deviceId: c.deviceId, action: "set_position", position: c.position };
  }
  // Thermostats (#479): a set temperature in a range any heating takes.
  if (
    c.action === "set_temperature" &&
    typeof c.celsius === "number" &&
    c.celsius >= 5 &&
    c.celsius <= 30
  ) {
    return { deviceId: c.deviceId, action: "set_temperature", celsius: c.celsius };
  }
  return undefined;
}

/** Answers the requests under /api/devices. Returns false for every other path. */
/**
 * True for a command that unlocks a door (#236): turn_off on a lock. Only a
 * tablet that may set up may do it; locking stays with "switch".
 */
export function unlocksDoor(hub: DeviceHub, command: Command): boolean {
  if (command.action !== "turn_off") return false;
  const device = hub
    .status()
    .devices.find((d) => d.id === command.deviceId || d.aliases?.includes(command.deviceId));
  return device?.kind === "lock";
}

export async function handleHubRequest(
  req: IncomingMessage,
  res: ServerResponse,
  hub: DeviceHub,
  headers: Readonly<Record<string, string>> = {},
  /** Whether this requester may unlock doors (role "setup"); see unlocksDoor. */
  mayUnlock = true,
): Promise<boolean> {
  const path = (req.url ?? "/").split("?")[0];
  if (path !== "/api/devices" && !path?.startsWith("/api/devices/")) return false;

  // With ?home=<id>, only the systems of that home (#47); without, every one.
  const home = askedHome(req.url);

  if (path === "/api/devices" && req.method === "GET") {
    sendJson(res, 200, hub.status(home), headers);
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
      if (event.type === "command" && home !== undefined) {
        // Only failures of this home's devices.
        if (!hub.status(home).devices.some((d) => d.id === event.failed.deviceId)) return;
      }
      const body = event.type === "status" ? hub.status(home) : event.failed;
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(body)}\n\n`);
    };
    send({ type: "status", status: hub.status(home) });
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
    if (!mayUnlock && unlocksDoor(hub, command)) {
      sendJson(res, 403, { error: "Only a tablet that may set up can unlock a door." }, headers);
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

  const picture = /^\/api\/devices\/([a-z0-9-]+)\/(picture|live)$/u.exec(path);
  if (picture && req.method === "GET") {
    await sendPicture(res, hub, picture[1] ?? "", picture[2] === "live", headers);
    return true;
  }

  sendJson(res, 405, { error: "Not allowed." }, headers);
  return true;
}

/** A still picture larger than this is not a camera picture. */
const PICTURE_LIMIT = 10 * 1024 * 1024;
/** The server ends a live picture after this, even if the tablet forgot it. */
export const LIVE_LIMIT_MS = 5 * 60_000;

/** What a camera picture may be: an image, or MJPEG for the live one. */
function pictureType(type: string, live: boolean): string | undefined {
  const plain = type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (["image/jpeg", "image/png", "image/webp", "image/gif"].includes(plain)) return plain;
  if (live && plain === "multipart/x-mixed-replace") return type;
  return undefined;
}

/**
 * Passes a camera's picture through (#438). Nothing is written to disk; the
 * request to the system ends when the tablet goes away or the time is up.
 */
export async function sendPicture(
  res: ServerResponse,
  hub: DeviceHub,
  deviceId: string,
  live: boolean,
  headers: Readonly<Record<string, string>> = {},
  liveLimitMs = LIVE_LIMIT_MS,
): Promise<void> {
  const abort = new AbortController();
  const end = () => {
    abort.abort();
  };
  // The response closes when the tablet goes away (the request may close earlier: it has no body).
  res.on("close", end);
  const timer = setTimeout(end, live ? liveLimitMs : 15_000);
  try {
    let answer: Response | undefined;
    try {
      answer = await hub.picture(deviceId, live, abort.signal);
    } catch {
      sendJson(res, 502, { error: "The smart home system did not send the picture." }, headers);
      return;
    }
    if (!answer) {
      sendJson(res, 404, { error: "This device has no picture." }, headers);
      return;
    }
    const type = pictureType(answer.headers.get("content-type") ?? "", live);
    if (!answer.ok || !answer.body || !type) {
      await answer.body?.cancel().catch(() => undefined);
      sendJson(res, 502, { error: "The smart home system did not send the picture." }, headers);
      return;
    }
    res.writeHead(200, {
      ...headers,
      "Content-Type": type,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    let size = 0;
    const reader = answer.body.getReader();
    // Time is up or the tablet left: stop reading, whatever the system does.
    const stopReading = () => {
      reader.cancel().catch(() => undefined);
    };
    abort.signal.addEventListener("abort", stopReading);
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done || res.destroyed) break;
        size += value.byteLength;
        if (!live && size > PICTURE_LIMIT) break;
        if (!res.write(value)) {
          await new Promise<void>((resolve) => {
            res.once("drain", resolve);
            res.once("close", resolve);
          });
        }
      }
    } catch {
      // The camera or the tablet went away; what came so far was passed on.
    } finally {
      abort.signal.removeEventListener("abort", stopReading);
      await reader.cancel().catch(() => undefined);
    }
    res.end();
  } finally {
    clearTimeout(timer);
    res.off("close", end);
  }
}

/**
 * The answer of GET /healthz (#583): "ok" first, so the container stays
 * healthy, then one line per smart home connection. Names only, never an
 * address or a key: the answer is open to everyone in the network.
 */
export function healthText(connections: readonly Pick<SourceInfo, "name" | "connected">[]): string {
  return ["ok", ...connections.map((c) => `${c.name}: ${c.connected ? "up" : "down"}`)].join("\n");
}
