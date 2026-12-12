/**
 * DomusVox says where it is in the home network (#749): it answers mDNS
 * questions for `_domusvox._tcp.local.` (RFC 6762, DNS-SD RFC 6763), so Homey
 * and Home Assistant offer "DomusVox found" when a device is added, instead
 * of asking for an address.
 *
 * Only the service, its port and a version go out; never a key, a home or a
 * name from the house. The answer stays in the home network: multicast DNS is
 * not routed. In a container, mDNS needs the host's network
 * (`network_mode: host`); without it nothing is found and the address can
 * still be typed in.
 */
import { createSocket, type Socket } from "node:dgram";
import { createHash } from "node:crypto";
import { hostname, networkInterfaces } from "node:os";
import { readName } from "./discover.ts";

export const SERVICE = "_domusvox._tcp.local";
const MDNS_ADDRESS = "224.0.0.251";
const MDNS_PORT = 5353;
const TYPE = { A: 1, PTR: 12, TXT: 16, SRV: 33, ANY: 255 } as const;
const CLASS_IN = 1;
/** Records that are unique to this host flush older copies (RFC 6762 §10.2). */
const CACHE_FLUSH = 0x8000;
/** Seconds: host records 2 minutes, the others 75 minutes (RFC 6762 §10). */
const HOST_TTL = 120;
const OTHER_TTL = 4500;

export interface Announcement {
  /** The instance, e.g. "DomusVox on nas"; unique in the network. */
  readonly instance: string;
  /** The host name the service lives on, without ".local". */
  readonly host: string;
  readonly port: number;
  /** IPv4 addresses of this host. */
  readonly addresses: readonly string[];
  /** TXT entries, e.g. { version: "0.4.0", id: "…" }. */
  readonly txt: Readonly<Record<string, string>>;
}

/** The instance, host name and id for this machine. */
export function defaultNames(machine = hostname()): { instance: string; host: string; id: string } {
  const cleaned = machine.split(".")[0]?.replace(/[^\w-]/gu, "") ?? "";
  const short = cleaned === "" ? "server" : cleaned;
  const id = createHash("sha256").update(machine).digest("hex").slice(0, 12);
  return { instance: `DomusVox on ${short}`, host: `domusvox-${id}`, id };
}

/** The IPv4 addresses of this machine that others in the network can reach. */
export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((address) => address.family === "IPv4" && !address.internal)
    .map((address) => address.address);
}

function name(text: string): Buffer {
  const parts: Buffer[] = [];
  for (const label of labels(text)) {
    const bytes = Buffer.from(label, "utf8");
    parts.push(Buffer.from([bytes.length]), bytes);
  }
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

/** The instance label may hold dots of its own; everything after it is the service. */
function labels(text: string): string[] {
  if (text.endsWith(`.${SERVICE}`))
    return [text.slice(0, -SERVICE.length - 1), ...SERVICE.split(".")];
  return text.split(".");
}

function record(owner: string, type: number, ttl: number, data: Buffer, unique: boolean): Buffer {
  const head = Buffer.alloc(10);
  head.writeUInt16BE(type, 0);
  head.writeUInt16BE(CLASS_IN | (unique ? CACHE_FLUSH : 0), 2);
  head.writeUInt32BE(ttl, 4);
  head.writeUInt16BE(data.length, 8);
  return Buffer.concat([name(owner), head, data]);
}

function txtData(txt: Readonly<Record<string, string>>): Buffer {
  const entries = Object.entries(txt).map(([k, v]) => Buffer.from(`${k}=${v}`, "utf8"));
  if (entries.length === 0) return Buffer.from([0]);
  return Buffer.concat(
    entries.flatMap((e) => [Buffer.from([Math.min(e.length, 255)]), e.subarray(0, 255)]),
  );
}

/** The full name of the instance, e.g. "DomusVox on nas._domusvox._tcp.local". */
export const instanceName = (a: Announcement) => `${a.instance}.${SERVICE}`;
const hostName = (a: Announcement) => `${a.host}.local`;

/**
 * An mDNS response with PTR, SRV, TXT and A records for this instance; with
 * `goodbye` every TTL is 0, so others forget it at once (RFC 6762 §10.1).
 */
export function buildResponse(a: Announcement, id = 0, goodbye = false): Buffer {
  const ttl = (seconds: number) => (goodbye ? 0 : seconds);
  const srv = Buffer.alloc(6);
  srv.writeUInt16BE(0, 0);
  srv.writeUInt16BE(0, 2);
  srv.writeUInt16BE(a.port, 4);
  const answers = [
    record(SERVICE, TYPE.PTR, ttl(OTHER_TTL), name(instanceName(a)), false),
    record(instanceName(a), TYPE.SRV, ttl(HOST_TTL), Buffer.concat([srv, name(hostName(a))]), true),
    record(instanceName(a), TYPE.TXT, ttl(OTHER_TTL), txtData(a.txt), true),
    ...a.addresses.map((ip) =>
      record(hostName(a), TYPE.A, ttl(HOST_TTL), Buffer.from(ip.split(".").map(Number)), true),
    ),
  ];
  const header = Buffer.alloc(12);
  header.writeUInt16BE(id, 0);
  header.writeUInt16BE(0x8400, 2); // response, authoritative
  header.writeUInt16BE(answers.length, 6);
  return Buffer.concat([header, ...answers]);
}

export interface Question {
  readonly name: string;
  readonly type: number;
  /** The "unicast response" bit (RFC 6762 §5.4). */
  readonly unicast: boolean;
}

/** The questions of an mDNS query; nothing for a response or a broken message. */
export function questionsIn(message: Buffer): Question[] {
  if (message.length < 12 || (message.readUInt16BE(2) & 0x8000) !== 0) return [];
  const count = message.readUInt16BE(4);
  const questions: Question[] = [];
  let at = 12;
  try {
    for (let i = 0; i < count; i++) {
      const { name: asked, end } = readName(message, at);
      if (end + 4 > message.length) break;
      const klass = message.readUInt16BE(end + 2);
      questions.push({
        name: asked.toLowerCase(),
        type: message.readUInt16BE(end),
        unicast: (klass & 0x8000) !== 0,
      });
      at = end + 4;
    }
  } catch {
    return questions;
  }
  return questions;
}

/** True if one of the questions asks for this instance or the service. */
export function asksFor(questions: readonly Question[], a: Announcement): boolean {
  const ours = new Set(
    [SERVICE, instanceName(a), hostName(a), "_services._dns-sd._udp.local"].map((n) =>
      n.toLowerCase(),
    ),
  );
  return questions.some((q) => ours.has(q.name));
}

export interface Announcer {
  stop(): Promise<void>;
}

/**
 * Answers mDNS questions for DomusVox until stop(). Says it twice at the
 * start, one second apart (RFC 6762 §8.3), and goodbye at the end. If the
 * port cannot be opened (another program holds it exclusively, or no
 * network) it stays silent and calls `onError` once.
 */
export function announce(a: Announcement, onError?: (error: Error) => void): Announcer {
  const socket: Socket = createSocket({ type: "udp4", reuseAddr: true });
  let open = false;
  let failed = false;
  const timers: NodeJS.Timeout[] = [];
  const say = (message: Buffer, port = MDNS_PORT, address = MDNS_ADDRESS) => {
    if (!open) return;
    socket.send(message, port, address, () => undefined);
  };
  socket.on("error", (error) => {
    if (!failed) onError?.(error);
    failed = true;
    open = false;
    try {
      socket.close();
    } catch {
      // Already closed.
    }
  });
  socket.on("message", (message, from) => {
    const questions = questionsIn(message);
    if (!asksFor(questions, a)) return;
    // A one-shot question from another port gets a unicast answer with its id (RFC 6762 §6.7).
    if (from.port !== MDNS_PORT)
      say(buildResponse(a, message.readUInt16BE(0)), from.port, from.address);
    else if (questions.every((q) => q.unicast)) say(buildResponse(a), from.port, from.address);
    else say(buildResponse(a));
  });
  socket.bind(MDNS_PORT, () => {
    try {
      socket.addMembership(MDNS_ADDRESS);
      socket.setMulticastTTL(255);
    } catch (error) {
      socket.emit("error", error);
      return;
    }
    open = true;
    say(buildResponse(a));
    timers.push(
      setTimeout(() => {
        say(buildResponse(a));
      }, 1000),
    );
  });
  return {
    stop: () =>
      new Promise((resolve) => {
        for (const timer of timers) clearTimeout(timer);
        if (!open) {
          resolve();
          return;
        }
        socket.send(buildResponse(a, 0, true), MDNS_PORT, MDNS_ADDRESS, () => {
          open = false;
          socket.close(() => {
            resolve();
          });
        });
      }),
  };
}
