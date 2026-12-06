/**
 * Homey's realtime channel (issue #402): the Homey Pro and the Homey
 * Self-Hosted Server tell about every capability change over socket.io v2.
 * Node brings a WebSocket along, so this speaks the few socket.io messages
 * DomusVox needs itself instead of adding a dependency (Athom's own client is
 * not open source).
 *
 * The talk, in socket.io v2 over Engine.IO v3:
 *   1. open ws(s)://<homey>/socket.io/?EIO=3&transport=websocket
 *   2. on the main namespace: "handshakeClient" { token, homeyId } → { namespace }
 *   3. connect to that namespace (usually "/api")
 *   4. "subscribe" to "homey:manager:devices" (devices added, changed, removed)
 *      and to "homey:device:<id>" for each device shown (its "capability" events)
 *
 * The API key goes only into the handshake and never into an error or a log.
 */

/** The part of a WebSocket this needs; Node's and the browser's both fit. */
export interface WebSocketLike {
  send(data: string): void;
  close(): void;
  addEventListener(type: "open" | "close" | "error", listener: () => void): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
}

export interface CapabilityChange {
  readonly deviceId: string;
  readonly capabilityId: string;
  readonly value: unknown;
}

export interface HomeyRealtimeOptions {
  /** Base URL of the Homey, e.g. "http://192.168.1.20:4859". */
  readonly address: string;
  readonly apiKey: string;
  /** From the X-Homey-ID header of /api/manager/system/ping. */
  readonly homeyId?: string | undefined;
  readonly onCapability: (change: CapabilityChange) => void;
  /** A device was added, changed (name, zone, …) or removed in Homey. */
  readonly onDevices: () => void;
  /** The channel is up (true) or gone (false). */
  readonly onConnected: (connected: boolean) => void;
  /** For tests: opens a fake socket. */
  readonly webSocket?: (url: string) => WebSocketLike;
  /** How long a step may take before the channel counts as gone, in ms (default 10000). */
  readonly timeoutMs?: number;
}

/** One socket.io v2 packet, as far as DomusVox reads them. */
export interface Packet {
  /** 0 connect, 1 disconnect, 2 event, 3 ack, 4 error. */
  readonly type: number;
  readonly nsp: string;
  readonly id?: number | undefined;
  readonly data?: unknown;
}

/** Reads the socket.io part of an Engine.IO message ("4…"); undefined for anything else. */
export function parsePacket(message: string): Packet | undefined {
  if (!message.startsWith("4") || message.length < 2) return undefined;
  const type = Number(message[1]);
  if (!Number.isInteger(type)) return undefined;
  let rest = message.slice(2);
  let nsp = "/";
  if (rest.startsWith("/")) {
    const comma = rest.indexOf(",");
    nsp = comma === -1 ? rest : rest.slice(0, comma);
    rest = comma === -1 ? "" : rest.slice(comma + 1);
    // socket.io v2 may add a query to the namespace of a connect packet.
    nsp = nsp.split("?")[0] ?? nsp;
  }
  const digits = /^\d+/u.exec(rest)?.[0];
  const id = digits ? Number(digits) : undefined;
  if (digits) rest = rest.slice(digits.length);
  let data: unknown;
  if (rest) {
    try {
      data = JSON.parse(rest) as unknown;
    } catch {
      return undefined;
    }
  }
  return { type, nsp, ...(id !== undefined ? { id } : {}), ...(rest ? { data } : {}) };
}

/** Writes a socket.io packet as an Engine.IO message. */
export function encodePacket(packet: Packet): string {
  const nsp = packet.nsp === "/" ? "" : packet.nsp;
  const tail = `${packet.id ?? ""}${packet.data === undefined ? "" : JSON.stringify(packet.data)}`;
  return `4${packet.type}${nsp}${nsp && tail ? "," : ""}${tail}`;
}

/** "http://h:4859" → "ws://h:4859/socket.io/?EIO=3&transport=websocket". */
export function socketUrl(address: string): string {
  const url = new URL(address);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/socket.io/";
  url.search = "?EIO=3&transport=websocket";
  return url.toString();
}

/** A time from the other side, kept between 1 s and 1 min; the fallback if it is no number. */
export function within(ms: unknown, fallback: number): number {
  return typeof ms === "number" && Number.isFinite(ms)
    ? Math.min(60_000, Math.max(1000, ms))
    : fallback;
}

const DEVICES_URI = "homey:manager:devices";
const DEVICE_URI = "homey:device:";

/**
 * One connection to Homey's realtime channel. Call open() to connect,
 * watch() with the devices to follow, close() to end it. It does not
 * reconnect by itself; the bridge decides when to try again.
 */
export class HomeyRealtime {
  private socket: WebSocketLike | undefined;
  private namespace: string | undefined;
  private nextId = 1;
  private readonly acks = new Map<number, (data: unknown[]) => void>();
  private readonly watched = new Set<string>();
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private deadTimer: ReturnType<typeof setTimeout> | undefined;
  private ready = false;
  private alive = false;
  private closed = false;
  /** How long the line may stay silent once open (ping interval plus timeout). */
  private silenceMs = 0;

  constructor(private readonly options: HomeyRealtimeOptions) {}

  get connected(): boolean {
    return this.ready;
  }

  open(): void {
    this.closed = false;
    this.alive = true;
    const open = this.options.webSocket ?? ((url: string) => new WebSocket(url));
    let socket: WebSocketLike;
    try {
      socket = open(socketUrl(this.options.address));
    } catch {
      this.end();
      return;
    }
    this.socket = socket;
    this.expectWithin();
    socket.addEventListener("message", (event) => {
      if (typeof event.data === "string") this.receive(event.data);
    });
    socket.addEventListener("close", () => {
      this.end();
    });
    socket.addEventListener("error", () => {
      this.end();
    });
  }

  /** Follows these Homey devices; devices no longer listed are let go. */
  watch(homeyIds: Iterable<string>): void {
    const wanted = new Set(homeyIds);
    for (const id of this.watched) {
      if (!wanted.has(id)) {
        this.watched.delete(id);
        if (this.ready) this.emit(["unsubscribe", `${DEVICE_URI}${id}`]);
      }
    }
    for (const id of wanted) {
      if (this.watched.has(id)) continue;
      this.watched.add(id);
      if (this.ready) this.subscribe(`${DEVICE_URI}${id}`);
    }
  }

  close(): void {
    this.closed = true;
    this.end();
  }

  private receive(message: string): void {
    // Once ready, any message (a pong at least) shows the line still lives.
    if (this.ready) this.expectWithin(this.silenceMs || 45_000);
    const kind = message[0];
    if (kind === "0") {
      // Engine.IO open: the client keeps the line alive with pings.
      let interval = 25_000;
      let timeout = 20_000;
      try {
        const open = JSON.parse(message.slice(1)) as {
          pingInterval?: unknown;
          pingTimeout?: unknown;
        };
        // Whatever the other side says, the times stay sensible (1 s to 1 min).
        interval = within(open.pingInterval, interval);
        timeout = within(open.pingTimeout, timeout);
      } catch {
        // keep the defaults
      }
      this.silenceMs = interval + timeout;
      this.pingTimer = setInterval(() => {
        this.socket?.send("2");
      }, interval);
      return;
    }
    if (kind === "3") return; // pong
    if (kind === "1") {
      this.end();
      return;
    }
    const packet = parsePacket(message);
    if (!packet) return;
    if (packet.type === 0 && packet.nsp === "/") {
      this.handshake();
      return;
    }
    if (packet.type === 0 && packet.nsp === this.namespace) {
      this.onReady();
      return;
    }
    if (packet.type === 4 || packet.type === 1) {
      this.end();
      return;
    }
    if (packet.type === 3 && packet.id !== undefined) {
      const ack = this.acks.get(packet.id);
      this.acks.delete(packet.id);
      ack?.(Array.isArray(packet.data) ? packet.data : []);
      return;
    }
    if (packet.type === 2 && packet.nsp === this.namespace && Array.isArray(packet.data)) {
      this.onEvent(packet.data);
    }
  }

  private handshake(): void {
    this.call(
      "/",
      ["handshakeClient", { token: this.options.apiKey, homeyId: this.options.homeyId }],
      ([error, result]) => {
        const namespace = (result as { namespace?: unknown } | undefined)?.namespace;
        if (error || typeof namespace !== "string" || !namespace.startsWith("/")) {
          this.end();
          return;
        }
        this.namespace = namespace;
        this.socket?.send(encodePacket({ type: 0, nsp: namespace }));
      },
    );
  }

  private onReady(): void {
    this.ready = true;
    this.expectWithin(this.silenceMs || 45_000);
    this.subscribe(DEVICES_URI);
    for (const id of this.watched) this.subscribe(`${DEVICE_URI}${id}`);
    this.options.onConnected(true);
  }

  private subscribe(uri: string): void {
    this.emit(["subscribe", uri]);
  }

  private emit(data: unknown[]): void {
    if (this.namespace) this.call(this.namespace, data, () => undefined);
  }

  private call(nsp: string, data: unknown[], ack: (data: unknown[]) => void): void {
    const id = this.nextId++;
    this.acks.set(id, ack);
    this.socket?.send(encodePacket({ type: 2, nsp, id, data }));
  }

  private onEvent([uri, event, data]: unknown[]): void {
    if (uri === DEVICES_URI) {
      if (typeof event === "string" && /^device\.(create|update|delete)$/u.test(event))
        this.options.onDevices();
      return;
    }
    if (typeof uri !== "string" || !uri.startsWith(DEVICE_URI) || event !== "capability") return;
    const change = data as { capabilityId?: unknown; value?: unknown } | null;
    if (typeof change?.capabilityId !== "string") return;
    this.options.onCapability({
      deviceId: uri.slice(DEVICE_URI.length),
      capabilityId: change.capabilityId,
      value: change.value,
    });
  }

  /** Until the channel is ready every step has to come in time; after that, the pongs. */
  private expectWithin(ms = this.options.timeoutMs ?? 10_000): void {
    clearTimeout(this.deadTimer);
    this.deadTimer = setTimeout(() => {
      this.end();
    }, ms);
  }

  private end(): void {
    const tell = this.alive && !this.closed;
    this.alive = false;
    const socket = this.socket;
    this.socket = undefined;
    this.ready = false;
    this.namespace = undefined;
    this.acks.clear();
    clearInterval(this.pingTimer);
    clearTimeout(this.deadTimer);
    if (socket) {
      try {
        socket.close();
      } catch {
        // already closed
      }
    }
    if (tell) this.options.onConnected(false);
  }
}
