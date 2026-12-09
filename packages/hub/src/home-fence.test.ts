import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { accessGate, handleTabletRequest, whoIs } from "./access.ts";
import { fencedDirectory, homeFence } from "./home-fence.ts";
import type { HomeDirectory } from "./home-directory.ts";
import type { DeviceHub } from "./server.ts";
import { TabletRegistry } from "./tablets.ts";

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

/** Two homes with one lamp each. */
const hub = {
  status: (home?: string) => ({
    sources: [],
    devices: [
      ...(home !== "b" ? [{ id: "lamp-a" }] : []),
      ...(home !== "a" ? [{ id: "lamp-b" }] : []),
    ],
  }),
  execute: () => "c-1",
} as unknown as DeviceHub;

/** The gate, the tablets and the fence; everything else answers what it was asked. */
async function start(registry: TabletRegistry) {
  server = createServer((req, res) => {
    void (async () => {
      const requester = whoIs(req, registry);
      if (accessGate(req, res, requester)) return;
      if (await handleTabletRequest(req, res, registry, requester)) return;
      if (await homeFence(req, res, requester, hub)) return;
      res.writeHead(200, { "Content-Type": "text/plain" }).end(req.url);
    })();
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function paired(
  registry: TabletRegistry,
  name: string,
  role: "view" | "switch" | "setup",
  home?: string,
) {
  const result = await registry.pair(registry.createPairing(name, role, "tablet", home).code);
  if (!result.ok) throw new Error("not paired");
  return { id: result.tablet.id, headers: { authorization: `Bearer ${result.key}` } };
}

describe("a tablet belongs to the home it hangs in", () => {
  it("keeps the home and starts in it", async () => {
    const registry = new TabletRegistry();
    const result = await registry.pair(
      registry.createPairing("Hallway", "switch", "tablet", "a").code,
      { home: "b", floor: "eg", view: "3d" },
    );
    expect(result.ok && result.tablet).toMatchObject({
      home: "a",
      start: { home: "a", view: "3d" },
    });
    expect(result.ok && result.tablet.start.floor).toBeUndefined();
  });

  it("moves to another home without its flats, and only a tablet that sets up belongs to every home", async () => {
    const registry = new TabletRegistry();
    await paired(registry, "Laptop", "setup");
    const { id } = await paired(registry, "Flat", "switch", "a");
    await registry.update(id, { scope: { home: "a", zones: [{ zone: "z1", role: "switch" }] } });
    const moved = await registry.update(id, { home: "b" });
    expect(moved).toMatchObject({ home: "b", role: "view" });
    expect(moved.scope).toBeUndefined();
    await expect(registry.update(id, { home: null })).rejects.toThrow("homeNeeded");
    const flat = await registry.update(id, {
      scope: { home: "c", zones: [{ zone: "z", role: "view" }] },
    });
    expect(flat.home).toBe("c");
  });

  it("asks for a home when pairing a tablet that does not set up", async () => {
    const registry = new TabletRegistry();
    const admin = await paired(registry, "Laptop", "setup");
    const pair = (body: object) =>
      fetch(`${base}/api/tablets/pairings`, {
        method: "POST",
        headers: { ...admin.headers, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    const base = await start(registry);
    const none = await pair({ name: "Hallway", role: "switch" });
    expect(none.status).toBe(400);
    expect(await none.json()).toMatchObject({ reason: "homeNeeded" });
    expect((await pair({ name: "Hallway", role: "switch", home: "a" })).status).toBe(201);
    expect((await pair({ name: "Office", role: "setup" })).status).toBe(201);
  });

  it("shows a tablet of one home only that home's tablets", async () => {
    const registry = new TabletRegistry();
    await paired(registry, "Laptop", "setup");
    const office = await paired(registry, "Office a", "setup", "a");
    const other = await paired(registry, "Hallway b", "switch", "b");
    await paired(registry, "Hallway a", "switch", "a");
    const base = await start(registry);
    const list = (await (
      await fetch(`${base}/api/tablets`, { headers: office.headers })
    ).json()) as {
      tablets: { name: string }[];
    };
    expect(list.tablets.map((t) => t.name).sort()).toEqual(["Hallway a", "Office a"]);
    const patch = (id: string, body: object) =>
      fetch(`${base}/api/tablets/${id}`, {
        method: "PATCH",
        headers: { ...office.headers, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    expect((await patch(other.id, { name: "Mine" })).status).toBe(404);
    expect((await patch(office.id, { home: "b" })).status).toBe(403);
    expect((await patch(office.id, { home: null })).status).toBe(403);
    const pairing = await fetch(`${base}/api/tablets/pairings`, {
      method: "POST",
      headers: { ...office.headers, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Kitchen", role: "view" }),
    });
    expect(await pairing.json()).toMatchObject({ home: "a" });
    // AI keys reach every home: not for a tablet of one home, even one that sets up.
    expect((await fetch(`${base}/api/ai-keys`, { headers: office.headers })).status).toBe(403);
    // So do the documents for all homes, such as the contacts (#685).
    expect((await fetch(`${base}/api/docs/contacts`, { headers: office.headers })).status).toBe(
      403,
    );
  });

  it("keeps a tablet of one home out of every other home", async () => {
    const registry = new TabletRegistry();
    await paired(registry, "Laptop", "setup");
    const wall = await paired(registry, "Hallway", "switch", "a");
    const base = await start(registry);
    const get = (path: string, init: RequestInit = {}) =>
      fetch(`${base}${path}`, {
        ...init,
        headers: { ...wall.headers, "Content-Type": "application/json" },
      });
    expect((await get("/api/homes/b/history?branch=main")).status).toBe(404);
    expect((await get("/api/homes/a/history?branch=main")).status).toBe(200);
    expect((await get("/api/devices?home=b")).status).toBe(404);
    expect((await get("/api/export?home=a&home=b")).status).toBe(404);
    // Left out, the home is the tablet's own.
    expect(await (await get("/api/devices")).text()).toBe("/api/devices?home=a");
    const command = (deviceId: string) =>
      get("/api/devices/command", {
        method: "POST",
        body: JSON.stringify({ deviceId, action: "turn_on" }),
      });
    expect((await command("lamp-b")).status).toBe(404);
    expect((await command("lamp-a")).status).toBe(202);
    expect((await get("/api/devices/lamp-b/picture")).status).toBe(404);
  });

  it("lists that home only", async () => {
    const directory: HomeDirectory = {
      list: () =>
        Promise.resolve([
          { id: "a", name: "Haus A" },
          { id: "b", name: "Haus B" },
        ]),
      put: () => Promise.resolve(),
      remove: () => Promise.resolve(),
    };
    expect(await fencedDirectory(directory, "a").list()).toEqual([{ id: "a", name: "Haus A" }]);
    expect(await fencedDirectory(directory, undefined).list()).toHaveLength(2);
  });
});
