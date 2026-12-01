/**
 * The Homey bridge inside the DomusVox server (feature F9, issue #47).
 *
 * The server on the home network (container on a NAS, mini PC, `npx domusvox`)
 * talks to the Homey Pro through its local Web API with an API key. The key
 * stays on that server: the Hallway View on the wall tablet only talks to the
 * DomusVox server, under /api/homey/.
 *
 * Configuration, deliberately simple until DomusVox has its own settings store:
 *   HOMEY_ADDRESS       address of the Homey Pro on the home network, e.g. 192.168.1.20
 *   HOMEY_API_KEY       an API key made in Homey (Settings, API Keys), or
 *   HOMEY_API_KEY_FILE  a file holding it (Docker secrets)
 *   HOMEY_POLL_MS       how often states are read, default 1000
 *
 * States are read by asking Homey every second. Homey's realtime channel
 * (socket.io) can replace that later without changing what the view sees.
 */
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Command } from "@domusvox/core";
import {
  bridge,
  domusvoxId,
  writeFor,
  type BridgedDevice,
  type HomeyDevice,
  type HomeyZone,
} from "./homey.ts";

export interface HomeyConfig {
  /** Base URL of the Homey Pro, e.g. "http://192.168.1.20". */
  readonly address: string;
  readonly apiKey: string;
  readonly pollMs?: number;
  /** For tests: a fetch that answers like a Homey. */
  readonly fetch?: typeof fetch;
}

/** Reads the configuration from the environment; undefined if Homey is not set up. */
export function homeyConfigFromEnv(env: NodeJS.ProcessEnv = process.env): HomeyConfig | undefined {
  const address = env.HOMEY_ADDRESS?.trim();
  let apiKey = env.HOMEY_API_KEY?.trim();
  if (!apiKey && env.HOMEY_API_KEY_FILE) {
    // The path comes from the person running the server, not from a request.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    apiKey = readFileSync(env.HOMEY_API_KEY_FILE, "utf8").trim();
  }
  if (!address || !apiKey) return undefined;
  const pollMs = Number(env.HOMEY_POLL_MS);
  return {
    address: normalizeAddress(address),
    apiKey,
    ...(Number.isFinite(pollMs) && pollMs >= 250 ? { pollMs } : {}),
  };
}

/** "192.168.1.20" and "http://192.168.1.20/" both become "http://192.168.1.20". */
export function normalizeAddress(address: string): string {
  const withScheme = /^https?:\/\//iu.test(address) ? address : `http://${address}`;
  const url = new URL(withScheme);
  return `${url.protocol}//${url.host}`;
}

/** What the Hallway View learns about the connection; never the key or the address. */
export interface HomeyStatus {
  readonly configured: true;
  readonly connected: boolean;
  /** A plain reason when not connected: "unauthorized", "unreachable" or "error". */
  readonly problem?: "unauthorized" | "unreachable" | "error";
  readonly devices: readonly BridgedDevice[];
}

class HomeyHttpError extends Error {
  constructor(readonly status: number) {
    super(`Homey answered HTTP ${status}`);
  }
}

/** Talks to the Homey Pro's local Web API. Never puts the key into errors or logs. */
export class HomeyClient {
  private readonly fetch: typeof fetch;

  constructor(private readonly config: HomeyConfig) {
    this.fetch = config.fetch ?? globalThis.fetch.bind(globalThis);
  }

  private async request(path: string, init: RequestInit = {}): Promise<unknown> {
    const response = await this.fetch(`${this.config.address}/api/manager/${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.config.apiKey}`,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new HomeyHttpError(response.status);
    const text = await response.text();
    return text ? (JSON.parse(text) as unknown) : undefined;
  }

  async devices(): Promise<HomeyDevice[]> {
    return Object.values(asRecord(await this.request("devices/device/"))).filter(isHomeyDevice);
  }

  async zones(): Promise<HomeyZone[]> {
    return Object.values(asRecord(await this.request("zones/zone/"))).filter(isHomeyZone);
  }

  async setCapability(deviceId: string, capability: string, value: boolean | number) {
    await this.request(
      `devices/device/${encodeURIComponent(deviceId)}/capability/${encodeURIComponent(capability)}`,
      { method: "PUT", body: JSON.stringify({ value }) },
    );
  }
}

function asRecord(data: unknown): Record<string, unknown> {
  return data && typeof data === "object" ? (data as Record<string, unknown>) : {};
}

function isHomeyDevice(item: unknown): item is HomeyDevice {
  const d = item as Partial<HomeyDevice> | null;
  return (
    !!d &&
    typeof d.id === "string" &&
    typeof d.name === "string" &&
    typeof d.zone === "string" &&
    typeof d.class === "string" &&
    Array.isArray(d.capabilities)
  );
}

function isHomeyZone(item: unknown): item is HomeyZone {
  const z = item as Partial<HomeyZone> | null;
  return !!z && typeof z.id === "string" && typeof z.name === "string";
}

function problemOf(error: unknown): NonNullable<HomeyStatus["problem"]> {
  if (error instanceof HomeyHttpError) {
    return error.status === 401 || error.status === 403 ? "unauthorized" : "error";
  }
  return "unreachable";
}

type Listener = (status: HomeyStatus) => void;

/**
 * Keeps the states of all Homey devices, asks Homey again every second and
 * tells listeners when something changed. When Homey does not answer, every
 * device becomes "unavailable" and the bridge keeps trying, waiting longer
 * each time (up to 30 seconds), so it reconnects by itself.
 */
export class HomeyBridge {
  private readonly client: HomeyClient;
  private readonly pollMs: number;
  private homeyDevices = new Map<string, HomeyDevice>();
  private zones = new Map<string, HomeyZone>();
  private zonesReadAt = 0;
  private current: HomeyStatus = { configured: true, connected: false, devices: [] };
  private fingerprint = "";
  private readonly listeners = new Set<Listener>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private stopped = true;

  constructor(config: HomeyConfig) {
    this.client = new HomeyClient(config);
    this.pollMs = config.pollMs ?? 1000;
  }

  status(): HomeyStatus {
    return this.current;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.tick();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  /** Reads everything once; used by start() and by tests. */
  async refresh(): Promise<void> {
    try {
      if (Date.now() - this.zonesReadAt > 5 * 60_000 || this.zones.size === 0) {
        this.zones = new Map((await this.client.zones()).map((z) => [z.id, z]));
        this.zonesReadAt = Date.now();
      }
      this.homeyDevices = new Map((await this.client.devices()).map((d) => [d.id, d]));
      this.failures = 0;
      this.publish({
        configured: true,
        connected: true,
        devices: bridge(this.homeyDevices.values(), this.zones),
      });
    } catch (error) {
      this.failures += 1;
      this.publish({
        configured: true,
        connected: false,
        problem: problemOf(error),
        // Known devices stay, but nobody can say how they are now.
        devices: this.current.devices.map((d) => ({ ...d, state: { kind: "unavailable" } })),
      });
    }
  }

  /** Asks Homey to carry out a command for one of its devices. */
  async execute(command: Command): Promise<void> {
    const device = [...this.homeyDevices.values()].find(
      (d) => domusvoxId(d.id) === command.deviceId,
    );
    const write = device && writeFor(command, device);
    if (!write) throw new Error("This device cannot do that.");
    await this.client.setCapability(write.homeyId, write.capability, write.value);
    // Show the result soon instead of waiting for the next round.
    void this.refresh();
  }

  private async tick(): Promise<void> {
    await this.refresh();
    if (this.stopped) return;
    const wait =
      this.failures === 0 ? this.pollMs : Math.min(30_000, this.pollMs * 2 ** this.failures);
    this.timer = setTimeout(() => void this.tick(), wait);
  }

  private publish(status: HomeyStatus): void {
    const fingerprint = JSON.stringify(status);
    this.current = status;
    if (fingerprint === this.fingerprint) return;
    this.fingerprint = fingerprint;
    for (const listener of this.listeners) listener(status);
  }
}

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

function sendJson(res: ServerResponse, status: number, body: unknown, headers = {}) {
  res.writeHead(status, { ...headers, ...JSON_HEADERS }).end(JSON.stringify(body));
}

/** True if a browser request comes from a page of this same server. */
function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // not sent by a browser page (curl, tests)
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

async function readBody(req: IncomingMessage, limit = 2048): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new Error("too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parseCommand(text: string): Command | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  const c = data as { deviceId?: unknown; action?: unknown; position?: unknown } | null;
  if (!c || typeof c.deviceId !== "string") return undefined;
  if (c.action === "turn_on" || c.action === "turn_off") {
    return { deviceId: c.deviceId, action: c.action };
  }
  if (c.action === "set_position" && typeof c.position === "number") {
    return { deviceId: c.deviceId, action: "set_position", position: c.position };
  }
  return undefined;
}

/**
 * Answers the requests under /api/homey/. Returns false for every other path,
 * so the server can serve its files.
 *
 *   GET  /api/homey/status   { configured, connected, problem?, devices }
 *   GET  /api/homey/events   the same as Server-Sent Events, on every change
 *   POST /api/homey/command  { deviceId, action, position? } (JSON, same origin only)
 *
 * Without a bridge (Homey not set up), status answers { configured: false }.
 */
export async function handleHomeyRequest(
  req: IncomingMessage,
  res: ServerResponse,
  homey: HomeyBridge | undefined,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const path = (req.url ?? "/").split("?")[0];
  if (!path?.startsWith("/api/homey/")) return false;

  if (path === "/api/homey/status" && req.method === "GET") {
    sendJson(res, 200, homey ? homey.status() : { configured: false }, headers);
    return true;
  }
  if (!homey) {
    sendJson(res, 404, { error: "Homey is not set up on this server." }, headers);
    return true;
  }

  if (path === "/api/homey/events" && req.method === "GET") {
    res.writeHead(200, {
      ...headers,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    const send = (status: HomeyStatus) => res.write(`data: ${JSON.stringify(status)}\n\n`);
    send(homey.status());
    const unsubscribe = homey.subscribe(send);
    // A comment line every 25 seconds keeps proxies from closing a quiet stream.
    const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), 25_000);
    req.on("close", () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
    return true;
  }

  if (path === "/api/homey/command" && req.method === "POST") {
    const type = req.headers["content-type"] ?? "";
    if (!sameOrigin(req) || !type.startsWith("application/json")) {
      sendJson(res, 403, { error: "Commands are only accepted from DomusVox itself." }, headers);
      return true;
    }
    let command: Command | undefined;
    try {
      command = parseCommand(await readBody(req));
    } catch {
      command = undefined;
    }
    if (!command) {
      sendJson(res, 400, { error: "Not a command DomusVox understands." }, headers);
      return true;
    }
    try {
      await homey.execute(command);
      sendJson(res, 200, { ok: true }, headers);
    } catch {
      sendJson(res, 502, { error: "Homey did not carry out the command." }, headers);
    }
    return true;
  }

  sendJson(res, 405, { error: "Not allowed." }, headers);
  return true;
}
