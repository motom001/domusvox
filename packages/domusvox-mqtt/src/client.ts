/**
 * Just enough MQTT 3.1.1 to publish retained messages (#536): connect with
 * user and password, a last will, publish with QoS 0, keep the connection
 * alive and come back after it drops. DomusVox subscribes to nothing.
 *
 * Written here instead of taking an npm package, because the `domusvox`
 * server installs none (it runs as it is shipped, in the container too).
 */
import { connect as tcpConnect, type Socket } from "node:net";
import { connect as tlsConnect } from "node:tls";

export interface MqttConnection {
  /** mqtt://host:1883 or mqtts://host:8883 */
  readonly url: string;
  readonly username?: string | undefined;
  readonly password?: string | undefined;
  readonly clientId: string;
  /** Sent by the broker when DomusVox goes away without saying so. */
  readonly will?: { readonly topic: string; readonly payload: string; readonly retain: boolean };
  /** Seconds; default 60. */
  readonly keepAlive?: number;
}

/** Why a broker refused the connection, by its return code. */
export const CONNACK_ERRORS: Readonly<Record<number, string>> = {
  1: "protocol",
  2: "client id",
  3: "unavailable",
  4: "user or password",
  5: "not allowed",
};

function utf8(text: string): Buffer {
  const bytes = Buffer.from(text, "utf8");
  const length = Buffer.alloc(2);
  length.writeUInt16BE(bytes.length);
  return Buffer.concat([length, bytes]);
}

/** MQTT's variable-length "remaining length". */
export function remainingLength(length: number): Buffer {
  const bytes: number[] = [];
  let rest = length;
  do {
    let byte = rest % 128;
    rest = Math.floor(rest / 128);
    if (rest > 0) byte |= 0x80;
    bytes.push(byte);
  } while (rest > 0);
  return Buffer.from(bytes);
}

function packet(type: number, body: Buffer): Buffer {
  return Buffer.concat([Buffer.from([type]), remainingLength(body.length), body]);
}

export function connectPacket(options: MqttConnection): Buffer {
  let flags = 0x02; // clean session
  const payload = [utf8(options.clientId)];
  if (options.will) {
    flags |= 0x04 | (options.will.retain ? 0x20 : 0);
    payload.push(utf8(options.will.topic), utf8(options.will.payload));
  }
  if (options.username !== undefined) {
    flags |= 0x80;
    payload.push(utf8(options.username));
    if (options.password !== undefined) {
      flags |= 0x40;
      payload.push(utf8(options.password));
    }
  }
  const keepAlive = Buffer.alloc(2);
  keepAlive.writeUInt16BE(options.keepAlive ?? 60);
  return packet(
    0x10,
    Buffer.concat([utf8("MQTT"), Buffer.from([4, flags]), keepAlive, ...payload]),
  );
}

export function publishPacket(topic: string, payload: string, retain: boolean): Buffer {
  return packet(
    0x30 | (retain ? 1 : 0),
    Buffer.concat([utf8(topic), Buffer.from(payload, "utf8")]),
  );
}

export const PINGREQ = Buffer.from([0xc0, 0]);
export const DISCONNECT = Buffer.from([0xe0, 0]);

/** Reads whole packets from what the broker sent so far; returns their types and bodies and what is left. */
export function readPackets(buffer: Buffer): {
  packets: { type: number; body: Buffer }[];
  rest: Buffer;
} {
  const packets: { type: number; body: Buffer }[] = [];
  let at = 0;
  for (;;) {
    if (buffer.length - at < 2) break;
    let length = 0;
    let factor = 1;
    let i = at + 1;
    let complete = false;
    for (; i < buffer.length && i < at + 5; i++) {
      const byte = buffer[i] ?? 0;
      length += (byte & 0x7f) * factor;
      factor *= 128;
      if ((byte & 0x80) === 0) {
        complete = true;
        i++;
        break;
      }
    }
    if (!complete || buffer.length < i + length) break;
    packets.push({ type: (buffer[at] ?? 0) >> 4, body: buffer.subarray(i, i + length) });
    at = i + length;
  }
  return { packets, rest: buffer.subarray(at) };
}

export type MqttState =
  { readonly connected: true } | { readonly connected: false; readonly problem?: string };

/**
 * A connection to the broker that comes back by itself: after 1 s, then
 * twice as long each time, at most 60 s. A wrong user or password is not
 * tried again, so the broker does not lock DomusVox out.
 */
export class MqttClient {
  #socket: Socket | undefined;
  #state: MqttState = { connected: false };
  #stopped = true;
  #delay = 1000;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #ping: ReturnType<typeof setInterval> | undefined;
  readonly #listeners = new Set<(state: MqttState) => void>();

  constructor(
    private readonly options: MqttConnection,
    private readonly open: (url: URL) => Socket = openSocket,
  ) {}

  get state(): MqttState {
    return this.#state;
  }

  /** Calls back on every change of the connection; returns an unsubscribe function. */
  onState(listener: (state: MqttState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  start(): void {
    if (!this.#stopped) return;
    this.#stopped = false;
    this.#connect();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#retry);
    clearInterval(this.#ping);
    if (this.#socket && this.#state.connected) this.#socket.write(DISCONNECT);
    this.#socket?.end();
    this.#socket = undefined;
    this.#set({ connected: false });
  }

  /** Publishes with QoS 0; false while not connected (the publisher sends everything again on connect). */
  publish(topic: string, payload: string, retain = true): boolean {
    if (!this.#socket || !this.#state.connected) return false;
    this.#socket.write(publishPacket(topic, payload, retain));
    return true;
  }

  #set(state: MqttState): void {
    this.#state = state;
    for (const listener of this.#listeners) listener(state);
  }

  #connect(): void {
    let url: URL;
    try {
      url = new URL(this.options.url);
    } catch {
      this.#set({ connected: false, problem: "address" });
      return;
    }
    const socket = this.open(url);
    this.#socket = socket;
    let received: Buffer = Buffer.alloc(0);
    let refused = false;
    socket.once(url.protocol === "mqtts:" ? "secureConnect" : "connect", () => {
      socket.write(connectPacket(this.options));
    });
    socket.on("data", (chunk: Buffer) => {
      const { packets, rest } = readPackets(Buffer.concat([received, chunk]));
      received = rest;
      for (const { type, body } of packets) {
        if (type !== 2) continue; // only CONNACK matters; PINGRESP needs nothing
        const code = body[1] ?? 255;
        if (code === 0) {
          this.#delay = 1000;
          this.#set({ connected: true });
          clearInterval(this.#ping);
          this.#ping = setInterval(
            () => socket.write(PINGREQ),
            ((this.options.keepAlive ?? 60) * 1000) / 2,
          );
        } else {
          refused = code === 4 || code === 5;
          this.#set({ connected: false, problem: CONNACK_ERRORS[code] ?? "refused" });
          socket.end();
        }
      }
    });
    socket.on("error", (error: NodeJS.ErrnoException) => {
      if (!refused) this.#set({ connected: false, problem: error.code ?? "network" });
    });
    socket.on("close", () => {
      clearInterval(this.#ping);
      if (this.#socket !== socket) return;
      this.#socket = undefined;
      if (this.#state.connected) this.#set({ connected: false, problem: "closed" });
      if (this.#stopped || refused) return;
      this.#retry = setTimeout(() => {
        this.#connect();
      }, this.#delay);
      this.#delay = Math.min(this.#delay * 2, 60_000);
    });
  }
}

function openSocket(url: URL): Socket {
  const host = url.hostname;
  if (url.protocol === "mqtts:") {
    return tlsConnect({ host, port: Number(url.port || 8883), servername: host });
  }
  return tcpConnect({ host, port: Number(url.port || 1883) });
}
