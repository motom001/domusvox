/**
 * The Homey bridge inside the DomusVox server (feature F9, issue #47).
 *
 * The server on the home network (container on a NAS, mini PC, `npx domusvox`)
 * talks to the Homey Pro through its local Web API with an API key. The key
 * stays on that server. The bridge feeds the device hub (D53); the views only
 * talk to the hub, under /api/devices.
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
import type { Command } from "@domusvox/core";
import type { Source, SourceStatus } from "@domusvox/hub/server";
import type { SourceKind } from "@domusvox/hub/settings";
import {
  bridge,
  domusvoxId,
  placesOf,
  writeFor,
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

/**
 * Homey as a system that can be added in the Workbench (D53): the address on
 * the home network and an API key, kept on the server.
 */
export function homeySourceKind(pollMs?: number): SourceKind {
  return {
    id: "homey",
    name: "Homey",
    fields: ["address", "apiKey"],
    secret: ["apiKey"],
    create: (values) =>
      new HomeyBridge({
        address: normalizeAddress(values.address ?? ""),
        apiKey: values.apiKey ?? "",
        ...(pollMs ? { pollMs } : {}),
      }),
  };
}

/** "192.168.1.20" and "http://192.168.1.20/" both become "http://192.168.1.20". */
export function normalizeAddress(address: string): string {
  const withScheme = /^https?:\/\//iu.test(address) ? address : `http://${address}`;
  const url = new URL(withScheme);
  return `${url.protocol}//${url.host}`;
}

/** What the hub learns about the connection; never the key or the address. */
export type HomeyStatus = SourceStatus;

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

  /** One device only: much smaller than the whole list, for a quick look after a command. */
  async device(deviceId: string): Promise<HomeyDevice | undefined> {
    const device = await this.request(`devices/device/${encodeURIComponent(deviceId)}`);
    return isHomeyDevice(device) ? device : undefined;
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
/** When to look at a device again after a command, in ms. */
const FOLLOW_UP_MS = [150, 600, 1500, 3000];

export class HomeyBridge implements Source {
  readonly id = "homey";
  readonly name = "Homey";
  private readonly client: HomeyClient;
  private readonly pollMs: number;
  private homeyDevices = new Map<string, HomeyDevice>();
  private zones = new Map<string, HomeyZone>();
  private zonesReadAt = 0;
  /** When each device was last read on its own (after a command). */
  private readonly lookedAt = new Map<string, number>();
  private current: HomeyStatus = { connected: false, devices: [] };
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
    const started = Date.now();
    try {
      if (Date.now() - this.zonesReadAt > 5 * 60_000 || this.zones.size === 0) {
        this.zones = new Map((await this.client.zones()).map((z) => [z.id, z]));
        this.zonesReadAt = Date.now();
      }
      const read = new Map((await this.client.devices()).map((d) => [d.id, d]));
      // A device looked at on its own after this list was asked for is newer:
      // an older list must not switch a lamp back on that was just turned off.
      for (const [id, at] of this.lookedAt) {
        const newer = this.homeyDevices.get(id);
        if (at > started && newer && read.has(id)) read.set(id, newer);
      }
      this.homeyDevices = read;
      this.failures = 0;
      this.publish({
        connected: true,
        devices: bridge(this.homeyDevices.values(), this.zones),
        places: placesOf(this.zones),
      });
    } catch (error) {
      this.failures += 1;
      this.publish({
        connected: false,
        problem: problemOf(error),
        // Known devices stay, but nobody can say how they are now.
        devices: this.current.devices.map((d) => ({ ...d, state: { kind: "unavailable" } })),
        places: this.current.places,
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
    // Show the result soon: look at this one device a few times instead of
    // waiting for the next round over all devices, which can take a while.
    for (const ms of FOLLOW_UP_MS) {
      setTimeout(() => void this.lookAt(write.homeyId), ms);
    }
  }

  /** Reads one device and passes its state on at once. */
  private async lookAt(homeyId: string): Promise<void> {
    if (this.stopped) return;
    try {
      const device = await this.client.device(homeyId);
      if (!device || !this.current.connected) return;
      this.homeyDevices.set(homeyId, device);
      this.lookedAt.set(homeyId, Date.now());
      this.publish({
        connected: true,
        devices: bridge(this.homeyDevices.values(), this.zones),
        places: placesOf(this.zones),
      });
    } catch {
      // The next round over all devices will tell.
    }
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
