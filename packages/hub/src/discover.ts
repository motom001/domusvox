/**
 * Finding smart home systems in the home network (#366): one mDNS question,
 * answers for a moment, then a list. Only the server can do this; browsers
 * cannot send multicast. Nothing found leaves the home network.
 *
 *   GET /api/discover   { found: [{ system, name, host, port, url? }] }
 *
 * Home Assistant announces `_home-assistant._tcp.local.` with `location_name`,
 * `base_url` and `internal_url` in its TXT record
 * (developers.home-assistant.io/docs/api/instance_discovery). Homey's service
 * type is not documented; `_homey._tcp.local.` is asked for and simply finds
 * nothing if it is wrong. A search runs only when the Workbench asks for it.
 */
import { createSocket } from "node:dgram";
import type { IncomingMessage, ServerResponse } from "node:http";

export type SmartHomeSystem = "home-assistant" | "homey";

export interface FoundSystem {
  readonly system: SmartHomeSystem;
  /** The name the system gives itself, e.g. Home Assistant's location name. */
  readonly name: string;
  readonly host: string;
  readonly port: number;
  /** The address the system announces for itself, if any. */
  readonly url?: string | undefined;
}

export const SERVICES: Readonly<Record<string, SmartHomeSystem>> = {
  "_home-assistant._tcp.local": "home-assistant",
  "_homey._tcp.local": "homey",
};

const TYPE = { A: 1, PTR: 12, TXT: 16, SRV: 33 } as const;

/** A one-shot mDNS question for these service names (RFC 6762 §5.1, answered by unicast). */
export function buildQuery(names: readonly string[]): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(names.length, 4);
  const parts: Buffer[] = [header];
  for (const name of names) {
    for (const label of name.split(".")) {
      const bytes = Buffer.from(label, "utf8");
      parts.push(Buffer.from([bytes.length]), bytes);
    }
    // End of name, type PTR, class IN.
    parts.push(Buffer.from([0, 0, TYPE.PTR, 0, 1]));
  }
  return Buffer.concat(parts);
}

interface DnsRecord {
  readonly name: string;
  readonly type: number;
  readonly data: Buffer;
  /** Where the data starts in the whole message, for names that point back. */
  readonly offset: number;
}

/** A name at `offset`, following compression pointers; `end` is where the name ends in place. */
function readName(message: Buffer, offset: number): { name: string; end: number } {
  const labels: string[] = [];
  let at = offset;
  let end = -1;
  for (let jumps = 0; jumps < 32; jumps++) {
    const length = message[at];
    if (length === undefined) throw new Error("name runs past the message");
    if (length === 0) {
      if (end < 0) end = at + 1;
      return { name: labels.join("."), end };
    }
    if ((length & 0xc0) === 0xc0) {
      if (end < 0) end = at + 2;
      at = ((length & 0x3f) << 8) | message.readUInt8(at + 1);
      continue;
    }
    labels.push(message.toString("utf8", at + 1, at + 1 + length));
    at += 1 + length;
  }
  throw new Error("too many name pointers");
}

/** All answer, authority and additional records of an mDNS message. */
export function readRecords(message: Buffer): DnsRecord[] {
  if (message.length < 12) return [];
  const questions = message.readUInt16BE(4);
  const count = message.readUInt16BE(6) + message.readUInt16BE(8) + message.readUInt16BE(10);
  let at = 12;
  for (let i = 0; i < questions; i++) at = readName(message, at).end + 4;
  const records: DnsRecord[] = [];
  for (let i = 0; i < count; i++) {
    const { name, end } = readName(message, at);
    const type = message.readUInt16BE(end);
    const length = message.readUInt16BE(end + 8);
    const start = end + 10;
    if (start + length > message.length) break;
    records.push({
      name: name.toLowerCase(),
      type,
      data: message.subarray(start, start + length),
      offset: start,
    });
    at = start + length;
  }
  return records;
}

/** A text that says something, or undefined. */
const filled = (text: string | undefined) => (text === "" ? undefined : text);

function txt(data: Buffer): Map<string, string> {
  const values = new Map<string, string>();
  for (let at = 0; at < data.length;) {
    const length = data.readUInt8(at);
    const entry = data.toString("utf8", at + 1, at + 1 + length);
    const equals = entry.indexOf("=");
    if (equals > 0) values.set(entry.slice(0, equals).toLowerCase(), entry.slice(equals + 1));
    at += 1 + length;
  }
  return values;
}

/** The systems a set of mDNS messages announce, one per instance. */
export function systemsIn(messages: readonly Buffer[]): FoundSystem[] {
  const records = messages.flatMap((message) => {
    try {
      return readRecords(message).map((record) => ({ ...record, message }));
    } catch {
      return [];
    }
  });
  const found = new Map<string, FoundSystem>();
  for (const pointer of records.filter((record) => record.type === TYPE.PTR)) {
    const system = SERVICES[pointer.name];
    if (!system) continue;
    const instance = readName(pointer.message, pointer.offset).name;
    const key = instance.toLowerCase();
    const srv = records.find((record) => record.type === TYPE.SRV && record.name === key);
    if (!srv || srv.data.length < 7) continue;
    const port = srv.data.readUInt16BE(4);
    const target = readName(srv.message, srv.offset + 6).name;
    const address = records.find(
      (record) =>
        record.type === TYPE.A && record.name === target.toLowerCase() && record.data.length === 4,
    );
    const text = txt(
      records.find((record) => record.type === TYPE.TXT && record.name === key)?.data ??
        Buffer.alloc(0),
    );
    const host = address ? [...address.data].join(".") : target;
    const url = filled(text.get("internal_url")) ?? filled(text.get("base_url"));
    const name = filled(text.get("location_name")) ?? filled(instance.split(".")[0]) ?? host;
    found.set(key, { system, name, host, port, ...(url ? { url } : {}) });
  }
  return [...found.values()].sort(
    (a, b) => a.system.localeCompare(b.system) || a.name.localeCompare(b.name),
  );
}

export interface DiscoverOptions {
  /** How long to listen for answers. */
  readonly waitMs?: number;
}

/** Ask once and collect what answers within `waitMs`. Resolves with nothing if the network refuses. */
export function discover(options: DiscoverOptions = {}): Promise<FoundSystem[]> {
  const waitMs = options.waitMs ?? 1500;
  return new Promise((resolve) => {
    const messages: Buffer[] = [];
    const socket = createSocket({ type: "udp4", reuseAddr: true });
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try {
        socket.close();
      } catch {
        // Already closed after an error.
      }
      resolve(systemsIn(messages));
    };
    socket.on("message", (message) => messages.push(message));
    socket.on("error", finish);
    socket.bind(0, () => {
      socket.send(buildQuery(Object.keys(SERVICES)), 5353, "224.0.0.251", (error) => {
        if (error) finish();
      });
      setTimeout(finish, waitMs);
    });
  });
}

/** Handles GET /api/discover; returns false for other paths. */
export async function handleDiscoverRequest(
  req: IncomingMessage,
  res: ServerResponse,
  headers: Readonly<Record<string, string>> = {},
  find: () => Promise<FoundSystem[]> = discover,
): Promise<boolean> {
  const path = req.url?.split("?")[0];
  if (path !== "/api/discover") return false;
  if (req.method !== "GET") {
    res.writeHead(405, { ...headers, Allow: "GET" });
    res.end();
    return true;
  }
  const found = await find();
  res.writeHead(200, {
    ...headers,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify({ found }));
  return true;
}
