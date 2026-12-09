/**
 * The Home Assistant bridge inside the DomusVox server (feature F9, issue #12).
 *
 * The server on the home network (container on a NAS, mini PC, `npx domusvox`,
 * or the Home Assistant add-on) talks to Home Assistant over its WebSocket API
 * with a long-lived access token. The token stays on that server. The bridge
 * feeds the device hub (D53); the views only talk to the hub, under /api/devices.
 *
 * States come live: Home Assistant sends every change ("state_changed"), so a
 * lamp shows as on as soon as Home Assistant knows it. When the connection
 * breaks, every device becomes "unavailable" and the bridge connects again by
 * itself, waiting longer each time (up to 30 seconds).
 *
 * Configuration through the environment (or in the Workbench):
 *   HOMEASSISTANT_ADDRESS     e.g. http://homeassistant.local:8123
 *   HOMEASSISTANT_TOKEN       a long-lived access token (profile → Security), or
 *   HOMEASSISTANT_TOKEN_FILE  a file holding it (Docker secrets)
 * As a Home Assistant add-on (SUPERVISOR_TOKEN set, homeassistant_api: true),
 * DomusVox connects to the Home Assistant it runs in without any of these.
 */
import { readFileSync } from "node:fs";
import type { Command } from "@domusvox/core";
import { locationFrom, type Source, type SourceStatus } from "@domusvox/hub/server";
import type { SourceKind } from "@domusvox/hub/settings";
import {
  bridge,
  domusvoxId,
  EMPTY_REGISTRY,
  indexRegistry,
  nextRingEnd,
  picturePath,
  placesOf,
  serviceFor,
  type HaArea,
  type HaDeviceEntry,
  type HaEntityEntry,
  type HaFloor,
  type HaRegistry,
  type HaState,
  type RegistryIndex,
} from "./homeassistant.ts";

/** The few parts of a WebSocket the bridge uses (Node.js 22 has one built in). */
export interface SocketLike {
  send(data: string): void;
  close(): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  addEventListener(type: "open" | "close" | "error", listener: () => void): void;
}

export type SocketFactory = (url: string) => SocketLike;

export interface HomeAssistantConfig {
  /** Where Home Assistant is, as people know it: "http://homeassistant.local:8123". */
  readonly address: string;
  readonly token: string;
  /** The WebSocket address; derived from the address if left out. */
  readonly websocketUrl?: string;
  /** Where its HTTP API is (camera pictures); the address if left out. */
  readonly httpUrl?: string;
  /** For tests: a fetch that answers like Home Assistant. */
  readonly fetch?: typeof fetch;
  /** For tests: a socket that answers like Home Assistant. */
  readonly socket?: SocketFactory;
  /** For tests: how long to wait before connecting again, in ms (default 1000, doubling). */
  readonly retryMs?: number;
}

/**
 * "homeassistant.local" becomes "http://homeassistant.local:8123" (Home
 * Assistant's own port when none is given); an address with a scheme keeps
 * its port and path (for Home Assistant behind a reverse proxy).
 */
export function normalizeAddress(address: string): string {
  const trimmed = address.trim();
  const withScheme = /^https?:\/\//iu.test(trimmed) ? trimmed : `http://${trimmed}`;
  const url = new URL(withScheme);
  if (!/^https?:\/\//iu.test(trimmed) && !url.port) url.port = "8123";
  const path = url.pathname.replace(/\/+$/u, "");
  return `${url.protocol}//${url.host}${path}`;
}

/** The WebSocket API of the Home Assistant at an address. */
export function websocketUrlOf(address: string): string {
  return `${normalizeAddress(address).replace(/^http/iu, "ws")}/api/websocket`;
}

/** Reads the configuration from the environment; undefined if Home Assistant is not set up. */
export function homeAssistantConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): HomeAssistantConfig | undefined {
  const address = env.HOMEASSISTANT_ADDRESS?.trim();
  let token = env.HOMEASSISTANT_TOKEN?.trim();
  if (!token && env.HOMEASSISTANT_TOKEN_FILE) {
    // The path comes from the person running the server, not from a request.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    token = readFileSync(env.HOMEASSISTANT_TOKEN_FILE, "utf8").trim();
  }
  if (address && token) return { address: normalizeAddress(address), token };
  // Inside Home Assistant as an add-on: the Supervisor hands out a token for its core.
  const supervisor = env.SUPERVISOR_TOKEN?.trim();
  if (supervisor) {
    return {
      address: "Home Assistant (add-on)",
      token: supervisor,
      websocketUrl: "ws://supervisor/core/websocket",
      httpUrl: "http://supervisor/core",
    };
  }
  return undefined;
}

/**
 * Home Assistant as a system that can be added in the Workbench (D53): its
 * address and a long-lived access token, kept on the server.
 */
export function homeAssistantSourceKind(): SourceKind {
  return {
    id: "homeassistant",
    name: "Home Assistant",
    fields: ["address", "token"],
    secret: ["token"],
    create: (values) =>
      new HomeAssistantBridge({
        address: normalizeAddress(values.address ?? ""),
        token: values.token ?? "",
      }),
  };
}

/** A message from Home Assistant, as far as the bridge reads it. */
interface Incoming {
  readonly type?: string;
  readonly id?: number;
  readonly success?: boolean;
  readonly result?: unknown;
  readonly event?: {
    readonly event_type?: string;
    readonly data?: { readonly entity_id?: string; readonly new_state?: HaState | null };
  };
}

/** Registry changes that change names or places: read the registries again. */
const REGISTRY_EVENTS = [
  "area_registry_updated",
  "floor_registry_updated",
  "device_registry_updated",
  "entity_registry_updated",
];

/** How long Home Assistant may take to say who we are, and to answer a ping. */
const AUTH_TIMEOUT_MS = 10_000;
const PING_MS = 30_000;

type Listener = (status: SourceStatus) => void;

class RequestFailed extends Error {}

export class HomeAssistantBridge implements Source {
  readonly id = "homeassistant";
  readonly name = "Home Assistant";
  private readonly url: string;
  private readonly socketFactory: SocketFactory;
  private readonly retryMs: number;
  private socket: SocketLike | undefined;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (result: unknown) => void; reject: (error: Error) => void }
  >();
  private states = new Map<string, HaState>();
  private registry: HaRegistry = EMPTY_REGISTRY;
  /** Where Home Assistant says the home is (core config), to suggest the address (#366). */
  private location: SourceStatus["location"];
  private index: RegistryIndex = indexRegistry(EMPTY_REGISTRY);
  private current: SourceStatus = { connected: false, devices: [] };
  private fingerprint = "";
  private readonly listeners = new Set<Listener>();
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private authTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private registryTimer: ReturnType<typeof setTimeout> | undefined;
  private ringTimer: ReturnType<typeof setTimeout> | undefined;
  private awaitingPong = false;
  private failures = 0;
  private stopped = true;

  constructor(private readonly config: HomeAssistantConfig) {
    this.url = config.websocketUrl ?? websocketUrlOf(config.address);
    this.socketFactory = config.socket ?? ((url) => new WebSocket(url));
    this.retryMs = config.retryMs ?? 1000;
  }

  status(): SourceStatus {
    return this.current;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.dropSocket();
  }

  /**
   * A camera's picture from Home Assistant's camera proxy (#438). The token
   * goes to Home Assistant only; the picture is passed on, never kept.
   */
  async picture(
    deviceId: string,
    live: boolean,
    signal: AbortSignal,
  ): Promise<Response | undefined> {
    const state = [...this.states.values()].find(
      (s) => domusvoxId(s.entity_id) === deviceId && s.entity_id.startsWith("camera."),
    );
    if (!state) return undefined;
    const base = this.config.httpUrl ?? normalizeAddress(this.config.address);
    const doFetch = this.config.fetch ?? globalThis.fetch.bind(globalThis);
    return doFetch(`${base}${picturePath(state.entity_id, live)}`, {
      headers: { Authorization: `Bearer ${this.config.token}` },
      signal,
      redirect: "error",
    });
  }

  /** Asks Home Assistant to carry out a command; the result arrives as a state change. */
  async execute(command: Command): Promise<void> {
    const state = [...this.states.values()].find(
      (s) => domusvoxId(s.entity_id) === command.deviceId,
    );
    const call = state && serviceFor(command, state);
    if (!call) throw new Error("This device cannot do that.");
    if (!this.current.connected) throw new Error("Home Assistant is not connected.");
    await this.request({
      type: "call_service",
      domain: call.domain,
      service: call.service,
      target: { entity_id: call.entityId },
      ...(call.data ? { service_data: call.data } : {}),
    });
  }

  private connect(): void {
    if (this.stopped) return;
    let socket: SocketLike;
    try {
      socket = this.socketFactory(this.url);
    } catch {
      this.lost("unreachable");
      return;
    }
    this.socket = socket;
    // Home Assistant asks who we are first; if it never does, try again later.
    this.authTimer = setTimeout(() => {
      if (this.socket === socket) this.lost("unreachable");
    }, AUTH_TIMEOUT_MS);
    socket.addEventListener("message", (event) => {
      if (this.socket !== socket) return;
      this.receive(typeof event.data === "string" ? event.data : String(event.data));
    });
    const gone = () => {
      if (this.socket === socket) this.lost("unreachable");
    };
    socket.addEventListener("close", gone);
    socket.addEventListener("error", gone);
  }

  private receive(text: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }
    for (const message of Array.isArray(parsed) ? parsed : [parsed]) {
      this.handle(message as Incoming);
    }
  }

  private handle(message: Incoming): void {
    switch (message.type) {
      case "auth_required":
        // The token goes to Home Assistant only, never into a log or an error.
        this.socket?.send(JSON.stringify({ type: "auth", access_token: this.config.token }));
        return;
      case "auth_invalid":
        this.lost("unauthorized");
        return;
      case "auth_ok":
        clearTimeout(this.authTimer);
        void this.begin();
        return;
      case "pong":
        this.awaitingPong = false;
        return;
      case "result": {
        const waiting = message.id === undefined ? undefined : this.pending.get(message.id);
        if (!waiting || message.id === undefined) return;
        this.pending.delete(message.id);
        if (message.success) waiting.resolve(message.result);
        else waiting.reject(new RequestFailed("Home Assistant refused the request."));
        return;
      }
      case "event":
        this.onEvent(message.event);
        return;
      default:
        return;
    }
  }

  /** After logging in: listen to changes first, then read everything once. */
  private async begin(): Promise<void> {
    const socket = this.socket;
    try {
      await this.request({ type: "subscribe_events", event_type: "state_changed" });
      for (const eventType of REGISTRY_EVENTS) {
        await this.request({ type: "subscribe_events", event_type: eventType });
      }
      const [states, registry, config] = await Promise.all([
        this.request({ type: "get_states" }),
        this.readRegistry(),
        // Latitude and longitude of the home; nothing lost if Home Assistant refuses.
        this.request({ type: "get_config" }).catch(() => undefined),
      ]);
      const core = (config ?? {}) as { latitude?: unknown; longitude?: unknown };
      this.location = locationFrom(core.latitude, core.longitude);
      this.states = new Map(
        asArray<HaState>(states)
          .filter(isState)
          .map((s) => [s.entity_id, s]),
      );
      this.setRegistry(registry);
      this.failures = 0;
      this.awaitingPong = false;
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        this.ping();
      }, PING_MS);
      this.publishAll(true);
    } catch {
      // Lost on the way: that was handled already. Refused: say so and try again.
      if (this.socket === socket) this.lost("error");
    }
  }

  private async readRegistry(): Promise<HaRegistry> {
    const [areas, devices, entities, floors] = await Promise.all([
      this.request({ type: "config/area_registry/list" }),
      this.request({ type: "config/device_registry/list" }),
      this.request({ type: "config/entity_registry/list" }),
      // Floors came with Home Assistant 2024.4; older ones simply have none.
      this.request({ type: "config/floor_registry/list" }).catch(() => []),
    ]);
    return {
      areas: entriesWith<HaArea>(areas, "area_id"),
      devices: entriesWith<HaDeviceEntry>(devices, "id"),
      entities: entriesWith<HaEntityEntry>(entities, "entity_id"),
      floors: entriesWith<HaFloor>(floors, "floor_id"),
    };
  }

  private setRegistry(registry: HaRegistry): void {
    this.registry = registry;
    this.index = indexRegistry(registry);
  }

  private onEvent(event: Incoming["event"]): void {
    if (!event?.event_type) return;
    if (event.event_type === "state_changed") {
      const entityId = event.data?.entity_id;
      if (!entityId) return;
      const next = event.data.new_state;
      if (next && isState(next)) this.states.set(entityId, next);
      else this.states.delete(entityId);
      this.publishAll(true);
      return;
    }
    if (REGISTRY_EVENTS.includes(event.event_type)) {
      // Renaming several things at once sends many events: read once they settle.
      clearTimeout(this.registryTimer);
      this.registryTimer = setTimeout(() => {
        this.readRegistry()
          .then((registry) => {
            this.setRegistry(registry);
            this.publishAll(true);
          })
          .catch(() => {
            // The connection is gone or Home Assistant refused; reconnecting reads it again.
          });
      }, 500);
    }
  }

  private ping(): void {
    if (this.awaitingPong) {
      // No answer to the last ping: the connection is dead even if nobody closed it.
      this.lost("unreachable");
      return;
    }
    this.awaitingPong = true;
    this.socket?.send(JSON.stringify({ id: this.nextId++, type: "ping" }));
  }

  private request(message: Record<string, unknown>): Promise<unknown> {
    const socket = this.socket;
    if (!socket) return Promise.reject(new RequestFailed("Home Assistant is not connected."));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        socket.send(JSON.stringify({ id, ...message }));
      } catch {
        this.pending.delete(id);
        reject(new RequestFailed("Home Assistant is not connected."));
      }
    });
  }

  /** The connection is gone (or refused): tell the views, then try again. */
  private lost(problem: NonNullable<SourceStatus["problem"]>): void {
    this.dropSocket();
    this.failures += 1;
    this.publish({
      connected: false,
      problem,
      // Known devices stay, but nobody can say how they are now.
      devices: this.current.devices.map((d) => ({ ...d, state: { kind: "unavailable" } })),
      places: this.current.places,
      ...(this.current.location ? { location: this.current.location } : {}),
    });
    // A wrong token is not tried again and again: Home Assistant would ban this
    // server's address after a few failed logins. It is tried again when the
    // token is changed (in the Workbench) or the server restarts.
    if (this.stopped || problem === "unauthorized") return;
    const wait = Math.min(30_000, this.retryMs * 2 ** (this.failures - 1));
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.connect();
    }, wait);
  }

  private dropSocket(): void {
    clearTimeout(this.authTimer);
    clearTimeout(this.registryTimer);
    clearTimeout(this.ringTimer);
    clearInterval(this.pingTimer);
    const socket = this.socket;
    this.socket = undefined;
    for (const waiting of this.pending.values()) {
      waiting.reject(new RequestFailed("Home Assistant is not connected."));
    }
    this.pending.clear();
    try {
      socket?.close();
    } catch {
      // Already closed.
    }
  }

  private publishAll(connected: boolean): void {
    // A doorbell stops ringing by itself: tell the views when it does (#264).
    clearTimeout(this.ringTimer);
    const ringEnd = nextRingEnd(this.states.values());
    if (ringEnd !== undefined && connected) {
      this.ringTimer = setTimeout(
        () => {
          if (this.current.connected) this.publishAll(true);
        },
        Math.max(0, ringEnd - Date.now()) + 50,
      );
    }
    this.publish({
      connected,
      devices: bridge(this.states.values(), this.index),
      places: placesOf(this.registry),
      ...(this.location ? { location: this.location } : {}),
    });
  }

  private publish(status: SourceStatus): void {
    const fingerprint = JSON.stringify(status);
    this.current = status;
    if (fingerprint === this.fingerprint) return;
    this.fingerprint = fingerprint;
    for (const listener of this.listeners) listener(status);
  }
}

function asArray<T>(data: unknown): T[] {
  return Array.isArray(data) ? (data as T[]) : [];
}

/** The entries of a registry list that have their id as a string. */
function entriesWith<T>(data: unknown, idField: string): T[] {
  return asArray<unknown>(data).filter(
    (item): item is T => !!item && typeof (item as Record<string, unknown>)[idField] === "string",
  );
}

function isState(item: unknown): item is HaState {
  const s = item as Partial<HaState> | null;
  return !!s && typeof s.entity_id === "string" && typeof s.state === "string";
}
