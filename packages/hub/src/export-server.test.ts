import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import type { DeviceState, ExportEntry, House } from "@domusvox/core";
import { accessGate, handleTabletRequest, whoIs } from "./access.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ExportSettings,
  handleExportRequest,
  parseGroups,
  type ExportSources,
} from "./export-server.ts";
import { TabletRegistry } from "./tablets.ts";

const house = JSON.parse(
  JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
) as House;

let server: Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  server = undefined;
});

async function start(homes: readonly string[] = ["demo"], settings?: ExportSettings) {
  const registry = new TabletRegistry();
  const states = new Map<string, DeviceState>([
    ["kitchen-window", { kind: "contact", open: false }],
  ]);
  const listeners = new Set<() => void>();
  const sources: ExportSources = {
    homes: () => Promise.resolve(homes),
    house: (id) => Promise.resolve(homes.includes(id) ? house : undefined),
    states: () => states,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    today: () => "2026-12-07",
    ...(settings && { groups: (homeId: string) => settings.groups(homeId) }),
  };
  server = createServer((req, res) => {
    void (async () => {
      const requester = whoIs(req, registry);
      if (accessGate(req, res, requester)) return;
      if (await handleTabletRequest(req, res, registry, requester)) return;
      if (await handleExportRequest(req, res, sources, requester, {}, settings)) return;
      res.writeHead(404).end();
    })();
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const change = (id: string, state: DeviceState) => {
    states.set(id, state);
    for (const listener of listeners) listener();
  };
  return { base, registry, change };
}

const post = (url: string, body: unknown) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

interface Received {
  readonly event: string;
  readonly data: { readonly entries?: ExportEntry[]; readonly removed?: string[] };
}

/** Reads server-sent events until `count` of them came. */
async function events(response: Response, count: number): Promise<Received[]> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let found: Received[] = [];
  while (found.length < count) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value);
    found = [...text.matchAll(/event: (\w+)\ndata: (.*)\n/gu)].map((m) => ({
      event: m[1]!,
      data: JSON.parse(m[2]!) as Received["data"],
    }));
  }
  await reader.cancel();
  return found;
}

describe("results for the smart home (#533)", () => {
  it("pairs a hub with its own code and hands it the key once", async () => {
    const { base, registry } = await start();
    await registry.pair(registry.createPairing("Laptop", "setup").code);

    // A tablet's code does not pair a hub.
    const tabletCode = registry.createPairing("Hallway", "view").code;
    expect((await post(`${base}/api/pair/hub`, { code: tabletCode })).status).toBe(400);

    const code = registry.createPairing("Home Assistant", "view", "hub").code;
    const paired = await post(`${base}/api/pair/hub`, { code });
    expect(paired.status).toBe(201);
    expect(paired.headers.get("set-cookie")).toBeNull();
    const body = (await paired.json()) as { key: string; tablet: { kind: string; role: string } };
    expect(body.key).toMatch(/^dvx_/u);
    expect(body.tablet).toMatchObject({ kind: "hub", role: "view" });
    // Used once only.
    expect((await post(`${base}/api/pair/hub`, { code })).status).toBe(400);
    // Nor does a hub's code pair a browser.
    const hubCode = registry.createPairing("Homey", "view", "hub").code;
    expect((await post(`${base}/api/pair`, { code: hubCode })).status).toBe(400);
  });

  it("gives a paired hub the results, and nobody else", async () => {
    const { base, registry } = await start();
    await registry.pair(registry.createPairing("Laptop", "setup").code);
    expect((await fetch(`${base}/api/export`)).status).toBe(401);

    const paired = await registry.pair(
      registry.createPairing("Home Assistant", "view", "hub").code,
      {},
      "hub",
    );
    if (!paired.ok) throw new Error("not paired");
    const auth = { Authorization: `Bearer ${paired.key}` };
    const answer = await fetch(`${base}/api/export`, { headers: auth });
    expect(answer.status).toBe(200);
    const { home, entries } = (await answer.json()) as { home: string; entries: ExportEntry[] };
    expect(home).toBe("demo");
    expect(entries.find((e) => e.key === "house.status")).toBeDefined();
    expect((await fetch(`${base}/api/export?home=elsewhere`, { headers: auth })).status).toBe(404);
  });

  it("asks which home when there are several", async () => {
    const { base } = await start(["one", "two"]);
    expect((await fetch(`${base}/api/export`)).status).toBe(400);
    expect((await fetch(`${base}/api/export?home=two`)).status).toBe(200);
  });

  it("streams what changed", async () => {
    const { base, change } = await start();
    const stream = await fetch(`${base}/api/export/events`);
    expect(stream.headers.get("content-type")).toContain("text/event-stream");
    const received = events(stream, 2);
    await new Promise((r) => setTimeout(r, 50));
    change("kitchen-window", { kind: "contact", open: true });
    const [first, second] = await received;
    expect(first?.event).toBe("entries");
    expect(second?.event).toBe("changed");
    const keys = (second?.data.entries ?? []).map((e) => e.key);
    expect(keys).toEqual(expect.arrayContaining(["house.open_windows", "room.kitchen.open"]));
    expect(second?.data.removed).toEqual([]);
  });
});

describe("what goes to the smart home (#534)", () => {
  it("keeps only known groups, each once, in order", () => {
    expect(parseGroups(["maintenance", "status", "status"])).toEqual(["status", "maintenance"]);
    expect(parseGroups(["status", "camera"])).toBeUndefined();
    expect(parseGroups("status")).toBeUndefined();
    expect(parseGroups([])).toEqual([]);
  });

  it("is chosen by a set-up device and kept in the data folder", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "dvx-export-")), "integrations", "export.json");
    const settings = new ExportSettings(file);
    expect(await settings.load()).toBe("disk");
    const { base, registry } = await start(["demo"], settings);
    const admin = await registry.pair(registry.createPairing("Laptop", "setup").code);
    const hub = await registry.pair(registry.createPairing("HA", "view", "hub").code, {}, "hub");
    if (!admin.ok || !hub.ok) throw new Error("not paired");
    const as = (key: string) => ({
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    });

    const read = await fetch(`${base}/api/export/settings`, { headers: as(admin.key) });
    expect(await read.json()).toEqual({ groups: ["status", "maintenance"], kept: "disk" });
    // A hub may read the results, not choose them.
    const byHub = await fetch(`${base}/api/export/settings`, {
      method: "PUT",
      headers: as(hub.key),
      body: JSON.stringify({ groups: ["electrical"] }),
    });
    expect(byHub.status).toBe(403);

    const put = await fetch(`${base}/api/export/settings`, {
      method: "PUT",
      headers: as(admin.key),
      body: JSON.stringify({ groups: ["maintenance"] }),
    });
    expect(put.status).toBe(200);
    const { entries } = (await (
      await fetch(`${base}/api/export`, { headers: as(hub.key) })
    ).json()) as { entries: ExportEntry[] };
    expect(entries.every((e) => e.group === "maintenance")).toBe(true);

    const again = new ExportSettings(file);
    await again.load();
    expect(again.groups()).toEqual(["maintenance"]);

    // Each home can have its own choice (#600); the others keep the common one.
    const own = await fetch(`${base}/api/export/settings?home=demo`, {
      method: "PUT",
      headers: as(admin.key),
      body: JSON.stringify({ groups: ["electrical"] }),
    });
    expect(own.status).toBe(200);
    const readOwn = await fetch(`${base}/api/export/settings?home=demo`, {
      headers: as(admin.key),
    });
    expect(await readOwn.json()).toMatchObject({ groups: ["electrical"] });
    const third = new ExportSettings(file);
    await third.load();
    expect(third.groups("demo")).toEqual(["electrical"]);
    expect(third.groups("other")).toEqual(["maintenance"]);
  });
});
