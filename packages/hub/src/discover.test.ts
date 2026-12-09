import { describe, expect, it } from "vitest";
import {
  buildQuery,
  handleDiscoverRequest,
  homeyIdIn,
  homeyIdOf,
  readRecords,
  systemsIn,
  withHomeyIds,
} from "./discover.ts";

// A synthetic mDNS answer, written the way responders write them.
const name = (text: string) =>
  Buffer.concat([
    ...text
      .split(".")
      .map((label) => Buffer.concat([Buffer.from([Buffer.byteLength(label)]), Buffer.from(label)])),
    Buffer.from([0]),
  ]);
const record = (owner: Buffer, type: number, data: Buffer) => {
  const fixed = Buffer.alloc(10);
  fixed.writeUInt16BE(type, 0);
  fixed.writeUInt16BE(0x8001, 2);
  fixed.writeUInt32BE(120, 4);
  fixed.writeUInt16BE(data.length, 8);
  return Buffer.concat([owner, fixed, data]);
};
const txt = (...entries: string[]) =>
  Buffer.concat(
    entries.map((entry) =>
      Buffer.concat([Buffer.from([Buffer.byteLength(entry)]), Buffer.from(entry)]),
    ),
  );
function answer(
  service: string,
  instance: string,
  host: string,
  port: number,
  ip: number[],
  text: Buffer,
): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(0x8400, 2);
  header.writeUInt16BE(1, 6);
  header.writeUInt16BE(3, 10);
  // The PTR record's data points back at nothing: its instance name is written in full.
  const ptr = record(name(service), 12, name(`${instance}.${service}`));
  const srvData = Buffer.concat([Buffer.from([0, 0, 0, 0, port >> 8, port & 255]), name(host)]);
  return Buffer.concat([
    header,
    ptr,
    record(name(`${instance}.${service}`), 33, srvData),
    record(name(`${instance}.${service}`), 16, text),
    record(name(host), 1, Buffer.from(ip)),
  ]);
}

describe("finding smart homes (#366)", () => {
  it("asks for Home Assistant and Homey in one question", () => {
    const query = buildQuery(["_home-assistant._tcp.local", "_homey._tcp.local"]);
    expect(query.readUInt16BE(4)).toBe(2);
    expect(query.toString("latin1")).toMatch(/_home-assistant.*_homey/su);
  });

  it("reads Home Assistant's name and address", () => {
    const message = answer(
      "_home-assistant._tcp.local",
      "Home",
      "homeassistant.local",
      8123,
      [192, 168, 1, 20],
      txt("location_name=Zuhause", "internal_url=http://192.168.1.20:8123", "uuid=abc"),
    );
    expect(readRecords(message).length).toBe(4);
    expect(systemsIn([message])).toEqual([
      {
        system: "home-assistant",
        name: "Zuhause",
        host: "192.168.1.20",
        port: 8123,
        url: "http://192.168.1.20:8123",
      },
    ]);
  });

  it("follows compressed names", () => {
    const header = Buffer.alloc(12);
    header.writeUInt16BE(2, 6);
    const service = name("_homey._tcp.local");
    // PTR data: "NAS" plus a pointer to the service name at offset 12.
    const ptr = record(
      service,
      12,
      Buffer.concat([Buffer.from([3]), Buffer.from("NAS"), Buffer.from([0xc0, 12])]),
    );
    const instanceAt = 12 + service.length + 10;
    const srv = record(
      Buffer.from([0xc0, instanceAt]),
      33,
      Buffer.concat([Buffer.from([0, 0, 0, 0, 0x12, 0xf3]), name("nas.local")]),
    );
    const found = systemsIn([Buffer.concat([header, ptr, srv])]);
    expect(found).toEqual([{ system: "homey", name: "NAS", host: "nas.local", port: 4851 }]);
  });

  it("ignores other services and broken messages", () => {
    const other = answer(
      "_printer._tcp.local",
      "Drucker",
      "printer.local",
      631,
      [192, 168, 1, 9],
      txt(),
    );
    expect(systemsIn([other, Buffer.from([1, 2, 3]), Buffer.alloc(20, 0xff)])).toEqual([]);
  });

  it("answers GET /api/discover with what it found", async () => {
    let status = 0;
    let body = "";
    const res = {
      writeHead: (code: number) => {
        status = code;
      },
      end: (text?: string) => {
        body = text ?? "";
      },
    };
    const handled = await handleDiscoverRequest(
      { url: "/api/discover", method: "GET" } as never,
      res as never,
      {},
      () => Promise.resolve([{ system: "homey", name: "NAS", host: "192.168.1.5", port: 4859 }]),
    );
    expect(handled).toBe(true);
    expect(status).toBe(200);
    expect(JSON.parse(body)).toEqual({
      found: [{ system: "homey", name: "NAS", host: "192.168.1.5", port: 4859 }],
    });
    expect(
      await handleDiscoverRequest({ url: "/api/other", method: "GET" } as never, res as never),
    ).toBe(false);
  });
});

describe("a found Homey's id (#366)", () => {
  // A made-up id, never a real Homey's.
  const ID = "0123456789abcdef01234567";
  const homey = { system: "homey" as const, name: "Homey", host: "192.168.1.20", port: 4859 };

  it("comes from the mDNS host name homey-<id>.local", () => {
    expect(homeyIdIn(`homey-${ID}.local`)).toBe(ID);
    expect(homeyIdIn("homey.local")).toBeUndefined();
    expect(homeyIdIn("other-host.local")).toBeUndefined();
  });

  it("is asked without a key, from the ping's header", async () => {
    const asked: { url: string; auth: string | null }[] = [];
    const fetchImpl: typeof fetch = (input, init) => {
      asked.push({ url: input as string, auth: new Headers(init?.headers).get("authorization") });
      return Promise.resolve(new Response("", { headers: { "X-Homey-ID": ID } }));
    };
    expect(await homeyIdOf(homey, fetchImpl)).toBe(ID);
    expect(asked).toEqual([
      { url: "http://192.168.1.20:4859/api/manager/system/ping", auth: null },
    ]);
  });

  it("is left out when Homey does not say it, or says something else", async () => {
    const answer = (headers: Record<string, string>) =>
      (() => Promise.resolve(new Response("", { headers }))) as unknown as typeof fetch;
    expect(await homeyIdOf(homey, answer({}))).toBeUndefined();
    expect(await homeyIdOf(homey, answer({ "X-Homey-ID": "../x" }))).toBeUndefined();
    const down = (() => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch;
    expect(await withHomeyIds([homey], down)).toEqual([homey]);
    const assistant = { system: "home-assistant" as const, name: "HA", host: "h", port: 8123 };
    expect(await withHomeyIds([assistant, homey], answer({ "X-Homey-ID": ID }))).toEqual([
      assistant,
      { ...homey, id: ID },
    ]);
  });
});
