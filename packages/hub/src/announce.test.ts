import { describe, expect, it } from "vitest";
import {
  asksFor,
  buildResponse,
  defaultNames,
  instanceName,
  questionsIn,
  SERVICE,
  type Announcement,
} from "./announce.ts";
import { buildQuery, readName, readRecords } from "./discover.ts";

const a: Announcement = {
  instance: "DomusVox on nas",
  host: "domusvox-abc123",
  port: 4173,
  addresses: ["192.168.1.20"],
  txt: { version: "0.4.0", id: "abc123" },
};

describe("buildResponse", () => {
  it("names the instance, its port, its address and its TXT entries", () => {
    const message = buildResponse(a);
    const records = readRecords(message);
    const ptr = records.find((r) => r.type === 12);
    expect(ptr?.name).toBe(SERVICE);
    expect(readName(message, ptr?.offset ?? 0).name).toBe("DomusVox on nas._domusvox._tcp.local");
    const srv = records.find((r) => r.type === 33);
    expect(srv?.data.readUInt16BE(4)).toBe(4173);
    expect(readName(message, (srv?.offset ?? 0) + 6).name).toBe("domusvox-abc123.local");
    const address = records.find((r) => r.type === 1);
    expect(address?.name).toBe("domusvox-abc123.local");
    expect([...(address?.data ?? [])].join(".")).toBe("192.168.1.20");
    const txt = records.find((r) => r.type === 16)?.data.toString("utf8");
    expect(txt).toContain("version=0.4.0");
    expect(txt).toContain("id=abc123");
  });

  it("says goodbye with a TTL of 0", () => {
    const message = buildResponse(a, 0, true);
    // The first answer's TTL, right after its name and type and class.
    const records = readRecords(message);
    const first = records[0];
    expect(first).toBeDefined();
    expect(message.readUInt32BE((first?.offset ?? 0) - 6)).toBe(0);
  });

  it("keeps the query id for a one-shot question", () => {
    expect(buildResponse(a, 0x1234).readUInt16BE(0)).toBe(0x1234);
  });
});

describe("questionsIn and asksFor", () => {
  it("answers a question for the service", () => {
    const questions = questionsIn(buildQuery([SERVICE]));
    expect(questions).toEqual([{ name: SERVICE, type: 12, unicast: false }]);
    expect(asksFor(questions, a)).toBe(true);
  });

  it("answers a question for the instance, in any case", () => {
    expect(asksFor(questionsIn(buildQuery([instanceName(a).toUpperCase()])), a)).toBe(true);
  });

  it("stays silent for other services and for responses", () => {
    expect(asksFor(questionsIn(buildQuery(["_homey._tcp.local"])), a)).toBe(false);
    expect(questionsIn(buildResponse(a))).toEqual([]);
  });

  it("does not throw on broken messages", () => {
    expect(questionsIn(Buffer.from([0, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 63]))).toEqual([]);
    expect(questionsIn(Buffer.alloc(3))).toEqual([]);
  });
});

describe("defaultNames", () => {
  it("is stable for a machine and holds no dots", () => {
    const first = defaultNames("nas.fritz.box");
    expect(first).toEqual(defaultNames("nas.fritz.box"));
    expect(first.instance).toBe("DomusVox on nas");
    expect(first.host).toMatch(/^domusvox-[0-9a-f]{12}$/u);
  });
});
