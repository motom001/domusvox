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
 *   HOMEY_POLL_MS       how often states are read while the realtime channel is down, default 1000
 *   HOMEY_REALTIME      "off" to only ask, never listen
 *
 * States come over Homey's realtime channel (socket.io, #402) the moment they
 * change. Asking for every device each second is the fallback while that
 * channel is down; with it up, a slow round every minute keeps names, zones
 * and new devices current.
 */
import { readFileSync } from "node:fs";
import type { Command } from "@domusvox/core";
import { locationFrom, type Source, type SourceStatus } from "@domusvox/hub/server";
import type { SourceKind } from "@domusvox/hub/settings";
import { HomeyRealtime, type CapabilityChange, type WebSocketLike } from "./realtime.ts";
import {
  bridge,
  domusvoxId,
  kindOf,
  picturePathOf,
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
  /** Listen to Homey's realtime channel (default true). */
  readonly realtime?: boolean;
  /** How often everything is read while the realtime channel is up, in ms (default 60000). */
  readonly slowPollMs?: number;
  /** For tests: a fetch that answers like a Homey. */
  readonly fetch?: typeof fetch;
  /** For tests: opens a fake WebSocket. */
  readonly webSocket?: (url: string) => WebSocketLike;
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
    ...(env.HOMEY_REALTIME?.trim().toLowerCase() === "off" ? { realtime: false } : {}),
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

  /** Homey's id, which the realtime handshake asks for; undefined if Homey does not say. */
  async homeyId(): Promise<string | undefined> {
    const response = await this.fetch(`${this.config.address}/api/manager/system/ping`, {
      headers: { Authorization: `Bearer ${this.config.apiKey}` },
      signal: AbortSignal.timeout(5000),
    });
    return response.headers.get("x-homey-id") ?? undefined;
  }

  async devices(): Promise<HomeyDevice[]> {
    return Object.values(asRecord(await this.request("devices/device/"))).filter(isHomeyDevice);
  }

  /** One device only: much smaller than the whole list, for a quick look after a command. */
  async device(deviceId: string): Promise<HomeyDevice | undefined> {
    const device = await this.request(`devices/device/${encodeURIComponent(deviceId)}`);
    return isHomeyDevice(device) ? device : undefined;
  }

  /** A picture Homey keeps (#438), at a path from picturePathOf; passed on, never kept. */
  picture(path: string, signal: AbortSignal): Promise<Response> {
    return this.fetch(`${this.config.address}${path}`, {
      headers: { Authorization: `Bearer ${this.config.apiKey}` },
      signal,
      redirect: "error",
    });
  }

  async zones(): Promise<HomeyZone[]> {
    return Object.values(asRecord(await this.request("zones/zone/"))).filter(isHomeyZone);
  }

  /**
   * Where Homey says the home is (#366), to suggest the address. Undefined if
   * the key may not read it or Homey has none set.
   */
  async location(): Promise<SourceStatus["location"]> {
    try {
      const option = asRecord(await this.request("geolocation/option/location"));
      // Homey wraps an option's value in { value }; take it bare too.
      const value = asRecord("value" in option ? option.value : option);
      return locationFrom(value.latitude, value.longitude);
    } catch {
      return undefined;
    }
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
  private readonly slowPollMs: number;
  private realtime: HomeyRealtime | undefined;
  private realtimeUp = false;
  private realtimeFailures = 0;
  private realtimeTimer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private wantSoon = false;
  private homeyDevices = new Map<string, HomeyDevice>();
  private zones = new Map<string, HomeyZone>();
  /** Where Homey says the home is (#366); read with the zones. */
  private location: SourceStatus["location"];
  private zonesReadAt = 0;
  /** When each device was last read on its own (after a command). */
  private readonly lookedAt = new Map<string, number>();
  private current: HomeyStatus = { connected: false, devices: [] };
  private fingerprint = "";
  private readonly listeners = new Set<Listener>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private stopped = true;

  constructor(private readonly config: HomeyConfig) {
    this.client = new HomeyClient(config);
    this.pollMs = config.pollMs ?? 1000;
    this.slowPollMs = config.slowPollMs ?? 60_000;
  }

  /** True while Homey tells about changes by itself. */
  get live(): boolean {
    return this.realtimeUp;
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
    if (this.config.realtime !== false) void this.listen();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.realtimeTimer);
    this.realtime?.close();
    this.realtime = undefined;
    this.realtimeUp = false;
  }

  /** Opens Homey's realtime channel; when it goes, tries again, waiting longer each time. */
  private async listen(): Promise<void> {
    if (this.stopped) return;
    let homeyId: string | undefined;
    try {
      homeyId = await this.client.homeyId();
    } catch {
      // Homey is not there; the channel will not open either, and says so.
    }
    // stop() may have come while waiting for Homey.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (this.stopped) return;
    const realtime = new HomeyRealtime({
      address: this.config.address,
      apiKey: this.config.apiKey,
      homeyId,
      ...(this.config.webSocket ? { webSocket: this.config.webSocket } : {}),
      onCapability: (change) => {
        this.onCapability(change);
      },
      onDevices: () => {
        this.soon();
      },
      onConnected: (up) => {
        if (this.realtime !== realtime) return;
        this.realtimeUp = up;
        if (up) {
          this.realtimeFailures = 0;
          realtime.watch(this.shownIds());
          // Read everything once more: what changed while nobody listened.
          this.soon();
          return;
        }
        this.realtime = undefined;
        this.realtimeFailures += 1;
        // Ask every second again until the channel is back.
        this.soon();
        if (this.stopped) return;
        const wait = Math.min(60_000, 2000 * 2 ** (this.realtimeFailures - 1));
        this.realtimeTimer = setTimeout(() => void this.listen(), wait);
      },
    });
    this.realtime = realtime;
    realtime.open();
  }

  /** The Homey ids of the devices DomusVox shows. */
  private shownIds(): string[] {
    return [...this.homeyDevices.values()].filter((d) => kindOf(d)).map((d) => d.id);
  }

  /** A capability changed in Homey: pass the new state on at once. */
  private onCapability({ deviceId, capabilityId, value }: CapabilityChange): void {
    const device = this.homeyDevices.get(deviceId);
    if (!device || !this.current.connected) return;
    if (typeof value !== "boolean" && typeof value !== "number" && value !== null) return;
    const capability = device.capabilitiesObj?.[capabilityId];
    this.homeyDevices.set(deviceId, {
      ...device,
      capabilitiesObj: {
        ...device.capabilitiesObj,
        [capabilityId]: { ...capability, value },
      },
    });
    this.lookedAt.set(deviceId, Date.now());
    this.publishDevices();
  }

  /** Reads everything again shortly, e.g. after Homey said a device was added. */
  private soon(): void {
    if (this.stopped) return;
    if (this.running) {
      this.wantSoon = true;
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), 200);
  }

  private publishDevices(): void {
    this.publish({
      connected: true,
      devices: bridge(this.homeyDevices.values(), this.zones),
      places: placesOf(this.zones),
      ...(this.location ? { location: this.location } : {}),
    });
  }

  /** Reads everything once; used by start() and by tests. */
  async refresh(): Promise<void> {
    const started = Date.now();
    try {
      if (Date.now() - this.zonesReadAt > 5 * 60_000 || this.zones.size === 0) {
        this.zones = new Map((await this.client.zones()).map((z) => [z.id, z]));
        this.location = await this.client.location();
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
      this.publishDevices();
      this.realtime?.watch(this.shownIds());
    } catch (error) {
      this.failures += 1;
      this.publish({
        connected: false,
        problem: problemOf(error),
        // Known devices stay, but nobody can say how they are now.
        devices: this.current.devices.map((d) => ({ ...d, state: { kind: "unavailable" } })),
        places: this.current.places,
        ...(this.current.location ? { location: this.current.location } : {}),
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
    // With the realtime channel up, Homey tells by itself; one look later is enough.
    for (const ms of this.realtimeUp ? FOLLOW_UP_MS.slice(-1) : FOLLOW_UP_MS) {
      setTimeout(() => void this.lookAt(write.homeyId), ms);
    }
  }

  /** A camera's picture as Homey keeps it (#438); Homey has no live picture. */
  async picture(
    deviceId: string,
    live: boolean,
    signal: AbortSignal,
  ): Promise<Response | undefined> {
    if (live) return undefined;
    const device = [...this.homeyDevices.values()].find((d) => domusvoxId(d.id) === deviceId);
    const path = device && picturePathOf(device);
    return path ? this.client.picture(path, signal) : undefined;
  }

  /** Reads one device and passes its state on at once. */
  private async lookAt(homeyId: string): Promise<void> {
    if (this.stopped) return;
    try {
      const device = await this.client.device(homeyId);
      if (!device || !this.current.connected) return;
      this.homeyDevices.set(homeyId, device);
      this.lookedAt.set(homeyId, Date.now());
      this.publishDevices();
    } catch {
      // The next round over all devices will tell.
    }
  }

  private async tick(): Promise<void> {
    if (this.running) {
      this.wantSoon = true;
      return;
    }
    this.running = true;
    this.wantSoon = false;
    await this.refresh();
    this.running = false;
    if (this.stopped) return;
    const steady = this.realtimeUp ? this.slowPollMs : this.pollMs;
    // soon() may have asked for another round while this one ran.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    const wait = this.wantSoon
      ? 0
      : this.failures === 0
        ? steady
        : Math.min(30_000, this.pollMs * 2 ** this.failures);
    clearTimeout(this.timer);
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
