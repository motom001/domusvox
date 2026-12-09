import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import {
  houseToIfcx,
  ifcxToHouse,
  MAIN_BRANCH,
  memoryOf,
  MemoryLayerStore,
  type DeviceState,
  type ExportEntry,
  type House,
  type IfcxFile,
} from "@domusvox/core";
import { accessGate, handleTabletRequest, whoIs } from "./access.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ExportSettings,
  handleExportRequest,
  parseGroups,
  maintenanceDoneOnMain,
  type ExportSources,
} from "./export-server.ts";
import { ZoneGuard } from "./zones-access.ts";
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

interface Done {
  readonly calls: string[];
}

async function start(
  homes: readonly string[] = ["demo"],
  settings?: ExportSettings,
  done: Done = { calls: [] },
) {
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
    tablets: () =>
      registry
        .list()
        .filter((t) => t.kind !== "hub")
        .map((t) => ({ id: t.id, name: t.name, online: t.name === "Hallway" })),
    actions: {
      maintenanceDone: (homeId, entry, date, by) => {
        done.calls.push(`done ${homeId} ${entry} ${date} ${by}`);
        return Promise.resolve(true);
      },
      tabletCommand: (tablet, command) => {
        done.calls.push(`command ${tablet} ${command}`);
        return registry.get(tablet)?.name === "Hallway";
      },
      tabletStartView: (tablet, view) => {
        done.calls.push(`view ${tablet} ${view}`);
        return Promise.resolve();
      },
    },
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
    expect(await read.json()).toEqual({
      groups: ["status", "maintenance", "climate", "tablets"],
      kept: "disk",
    });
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

describe("what a hub may do (#537, #538)", () => {
  async function hubWith(role: "view" | "switch" | "setup") {
    const done: Done = { calls: [] };
    const started = await start(["demo"], undefined, done);
    const { registry } = started;
    await registry.pair(registry.createPairing("Laptop", "setup").code);
    const hallway = await registry.pair(registry.createPairing("Hallway", "view").code);
    const hub = await registry.pair(
      registry.createPairing("Home Assistant", role, "hub").code,
      {},
      "hub",
    );
    if (!hub.ok || !hallway.ok) throw new Error("not paired");
    const act = (body: unknown, auth = true) =>
      fetch(`${started.base}/api/export/actions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(auth && { Authorization: `Bearer ${hub.key}` }),
        },
        body: JSON.stringify(body),
      });
    return { ...started, done, act, hallway: hallway.tablet.id, hubKey: hub.key };
  }

  const maintenanceId = () =>
    (house.memory ?? []).find((e) => e.kind === "maintenance")?.id ?? "none";

  it("lists the tablets, not the hubs", async () => {
    const { base, hubKey } = await hubWith("view");
    const read = await fetch(`${base}/api/export`, {
      headers: { Authorization: `Bearer ${hubKey}` },
    });
    const { entries } = (await read.json()) as { entries: ExportEntry[] };
    const names = entries.filter((e) => e.subject.kind === "tablet").map((e) => e.subject);
    expect(names.map((s) => ("name" in s ? s.name : ""))).not.toContain("Home Assistant");
    expect(names.map((s) => ("name" in s ? s.name : ""))).toContain("Hallway");
  });

  it("marks maintenance done for a hub that may switch, never for one that only views", async () => {
    const viewer = await hubWith("view");
    const entry = maintenanceId();
    expect((await viewer.act({ action: "maintenance_done", entry })).status).toBe(403);
    expect(viewer.done.calls).toEqual([]);
    server?.closeAllConnections();
    server?.close();

    const { act, done } = await hubWith("switch");
    const ok = await act({ action: "maintenance_done", entry });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ done: entry, date: "2026-12-07" });
    expect(done.calls).toEqual([`done demo ${entry} 2026-12-07 Home Assistant`]);
    expect((await act({ action: "maintenance_done", entry, date: "2026-12-01" })).status).toBe(200);
    expect((await act({ action: "maintenance_done", entry: "nope" })).status).toBe(404);
    expect((await act({ action: "maintenance_done", entry, date: "yesterday" })).status).toBe(400);
    expect((await act({ action: "whatever" })).status).toBe(400);
  });

  it("takes actions only with the hub's key, not with a cookie", async () => {
    const { base, hubKey } = await hubWith("switch");
    const byCookie = await fetch(`${base}/api/export/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: `domusvox_tablet=${hubKey}` },
      body: JSON.stringify({ action: "maintenance_done", entry: maintenanceId() }),
    });
    expect(byCookie.status).toBe(403);
  });

  it("wakes a tablet that is online and says when one is not", async () => {
    const { act, done, hallway, registry } = await hubWith("switch");
    const sent = await act({ action: "tablet_command", tablet: hallway, command: "wake" });
    expect(sent.status).toBe(202);
    expect(done.calls).toEqual([`command ${hallway} wake`]);
    const kitchen = await registry.pair(registry.createPairing("Kitchen", "view").code);
    if (!kitchen.ok) throw new Error("not paired");
    const offline = await act({
      action: "tablet_command",
      tablet: kitchen.tablet.id,
      command: "reload",
    });
    expect(offline.status).toBe(409);
    expect(
      (await act({ action: "tablet_command", tablet: hallway, command: "explode" })).status,
    ).toBe(400);
    expect(
      (await act({ action: "tablet_command", tablet: "unknown", command: "wake" })).status,
    ).toBe(404);
  });

  it("sets where a tablet opens only for a hub that may set up", async () => {
    const switcher = await hubWith("switch");
    const body = { action: "tablet_start_view", tablet: switcher.hallway, view: "3d" };
    expect((await switcher.act(body)).status).toBe(403);
    server?.closeAllConnections();
    server?.close();

    const { act, done, hallway } = await hubWith("setup");
    const ok = await act({ action: "tablet_start_view", tablet: hallway, view: "3d" });
    expect(ok.status).toBe(200);
    expect(done.calls).toEqual([`view ${hallway} 3d`]);
    expect((await act({ action: "tablet_start_view", tablet: hallway, view: "vr" })).status).toBe(
      400,
    );
  });
});

describe("maintenance done from a hub (#537, #538)", () => {
  it("is saved as a new version on main, by the hub's name", async () => {
    const store = new MemoryLayerStore();
    const layers = houseToIfcx(house, { id: "demo" });
    await store.commit(MAIN_BRANCH, {
      origin: "setup",
      layers: Object.entries(layers).map(([name, file]: [string, IfcxFile]) => ({ name, file })),
    });
    const guard = new ZoneGuard(() => store);
    expect(await maintenanceDoneOnMain(guard, "demo", "nope", "2026-12-07", "Homey")).toBe(false);
    expect(
      await maintenanceDoneOnMain(guard, "demo", "memory-smoke-alarms", "2026-12-07", "Homey"),
    ).toBe(true);
    const [newest] = await store.history(MAIN_BRANCH);
    expect(newest?.origin).toBe("Homey");
    const saved = ifcxToHouse((await store.layers(newest!.id)).map((l) => l.file));
    const entry = memoryOf(saved).find((e) => e.id === "memory-smoke-alarms");
    expect(entry?.kind === "maintenance" && entry.done.at(-1)?.date).toBe("2026-12-07");
  });
});
