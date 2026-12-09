import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  MAIN_BRANCH,
  MemoryLayerStore,
  houseToIfcx,
  ifcxToHouse,
  type House,
  type IfcxFile,
  type Zone,
} from "@domusvox/core";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { accessGate, handleTabletRequest, whoIs } from "./access.ts";
import { handleHouseRequest } from "./house-server.ts";
import { JsonHomeDirectory } from "./home-directory.ts";
import { DeviceHub, handleHubRequest, type Source, type SourceStatus } from "./server.ts";
import { TabletRegistry } from "./tablets.ts";
import { handleScopedRequest, ZoneGuard } from "./zones-access.ts";
import type { Command } from "@domusvox/core";

const ZONES: Zone[] = [
  { id: "flat-1", name: "Ground floor flat", kind: "flat", roomIds: ["living-room", "kitchen"] },
  { id: "flat-2", name: "Upper floor flat", kind: "flat", roomIds: ["bedroom", "study"] },
  { id: "shared-1", name: "Shared", kind: "shared", roomIds: ["hallway"] },
];

const house = (): House => ({
  ...(JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House),
  zones: ZONES,
});

/** The demo house's devices, as a smart home system reports them. */
function source(): Source & { executed: Command[] } {
  const status: SourceStatus = {
    connected: true,
    devices: house().household.devices.map((d) => ({
      id: d.id,
      name: d.id,
      kind: d.kind,
      zones: [d.roomId],
      state: { kind: "light" as const, on: false },
    })),
    places: [{ id: "upstairs", name: "Upper floor", kind: "floor" }] as never,
  };
  const executed: Command[] = [];
  return {
    id: "demo",
    name: "Demo",
    executed,
    status: () => status,
    subscribe: () => () => undefined,
    start: () => undefined,
    stop: () => undefined,
    execute(command) {
      executed.push(command);
      return Promise.resolve();
    },
  };
}

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

async function start() {
  const store = new MemoryLayerStore();
  const layers = houseToIfcx(house(), { id: "rental" });
  const saved = await store.commit(MAIN_BRANCH, {
    origin: "setup",
    layers: Object.entries(layers).map(([name, file]: [string, IfcxFile]) => ({ name, file })),
  });
  const registry = new TabletRegistry();
  const hub = new DeviceHub();
  const demoSource = source();
  hub.add(demoSource);
  const directory = new JsonHomeDirectory();
  await directory.put("rental", "Rental house");
  const storeFor = () => store;
  const guard = new ZoneGuard(storeFor);
  server = createServer((req, res) => {
    void (async () => {
      const requester = whoIs(req, registry);
      if (accessGate(req, res, requester)) return;
      if (await handleTabletRequest(req, res, registry, requester)) return;
      if (await handleScopedRequest(req, res, requester, guard, hub, directory)) return;
      if (await handleHubRequest(req, res, hub)) return;
      if (await handleHouseRequest(req, res, storeFor, {}, directory)) return;
      res.writeHead(404).end();
    })();
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // Ben's laptop sets up; Mara's hallway tablet gets her flat and the stairwell.
  const ben = await registry.pair(registry.createPairing("Laptop", "setup").code);
  const mara = await registry.pair(registry.createPairing("Hallway", "switch").code);
  if (!ben.ok || !mara.ok) throw new Error("pairing failed");
  const asBen = { Authorization: `Bearer ${ben.key}` };
  const asMara = { Authorization: `Bearer ${mara.key}` };
  const patch = await fetch(`${base}/api/tablets/${mara.tablet.id}`, {
    method: "PATCH",
    headers: { ...asBen, "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({
      scope: {
        home: "rental",
        zones: [
          { zone: "flat-1", role: "switch" },
          { zone: "shared-1", role: "view" },
        ],
      },
    }),
  });
  expect(patch.status).toBe(200);
  return {
    base,
    asBen,
    asMara,
    version: saved.id,
    demoSource,
    registry,
    store,
    maraId: mara.tablet.id,
  };
}

const command = (base: string, headers: Record<string, string>, deviceId: string) =>
  fetch(`${base}/api/devices/command`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({ deviceId, action: "turn_on" }),
  });

describe("rights per zone on the server", () => {
  it("gives a tablet with zones the highest role of its zones", async () => {
    const { base, asMara } = await start();
    const me = (await (await fetch(`${base}/api/me`, { headers: asMara })).json()) as {
      role: string;
      tablet: { scope: unknown };
    };
    expect(me.role).toBe("switch");
    expect(me.tablet.scope).toEqual({
      home: "rental",
      zones: [
        { zone: "flat-1", role: "switch" },
        { zone: "shared-1", role: "view" },
      ],
    });
  });

  it("lists only the tablet's own home", async () => {
    const { base, asMara, asBen } = await start();
    const mine = (await (await fetch(`${base}/api/homes`, { headers: asMara })).json()) as {
      homes: { id: string }[];
    };
    expect(mine.homes.map((h) => h.id)).toEqual(["rental"]);
    const other = await fetch(`${base}/api/homes/other/history`, { headers: asMara });
    expect(other.status).toBe(404);
    const all = await fetch(`${base}/api/homes`, { headers: asBen });
    expect(all.status).toBe(200);
  });

  it("keeps the export to the tablet's own home", async () => {
    const { base, asMara } = await start();
    const other = await fetch(`${base}/api/export?home=other`, { headers: asMara });
    expect(other.status).toBe(404);
  });

  it("hands out the house cut down to the zones' rooms", async () => {
    const { base, asMara, version } = await start();
    const res = await fetch(`${base}/api/homes/rental/versions/${version}`, { headers: asMara });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { layers: { name: string; file: IfcxFile }[] };
    const text = JSON.stringify(body);
    expect(text).not.toContain("Upper floor flat");
    expect(text).not.toContain("bedroom-light");
    const seen = ifcxToHouse(body.layers.map((l) => l.file));
    expect(seen.apartment.rooms.map((r) => r.id).sort()).toEqual(
      ["hallway", "kitchen", "living-room"].sort(),
    );
    expect(seen.electrical).toBeUndefined();
    const exported = await fetch(`${base}/api/homes/rental/versions/${version}/export.ifcx`, {
      headers: asMara,
    });
    expect(exported.status).toBe(403);
    // The documents of the whole home stay with the tablets for the whole house (#685).
    const project = await fetch(`${base}/api/homes/rental/docs/openplan3d`, { headers: asMara });
    expect(project.status).toBe(403);
  });

  it("shows only devices in the zones and switches only where allowed", async () => {
    const { base, asMara, demoSource } = await start();
    const status = (await (await fetch(`${base}/api/devices`, { headers: asMara })).json()) as {
      devices: { id: string }[];
      places?: unknown;
    };
    const ids = status.devices.map((d) => d.id);
    expect(ids).toContain("kitchen-light");
    expect(ids).toContain("hallway-light");
    expect(ids).not.toContain("bedroom-light");
    // Rooms in no zone stay hidden: the allow list.
    expect(ids).not.toContain("bathroom-light");
    expect(status.places).toBeUndefined();

    expect((await command(base, asMara, "kitchen-light")).status).toBe(202);
    expect((await command(base, asMara, "hallway-light")).status).toBe(403);
    expect((await command(base, asMara, "bedroom-light")).status).toBe(403);
    expect(demoSource.executed.map((c) => c.deviceId)).toEqual(["kitchen-light"]);
  });

  it("leaves tablets for the whole house as they were", async () => {
    const { base, asBen } = await start();
    const status = (await (await fetch(`${base}/api/devices`, { headers: asBen })).json()) as {
      devices: { id: string }[];
    };
    expect(status.devices.map((d) => d.id)).toContain("bedroom-light");
    expect((await command(base, asBen, "bedroom-light")).status).toBe(202);
  });

  it("gives the whole house back with a role and no zones", async () => {
    const { base, asBen, asMara, maraId } = await start();
    const res = await fetch(`${base}/api/tablets/${maraId}`, {
      method: "PATCH",
      headers: { ...asBen, "Content-Type": "application/json", Origin: base },
      body: JSON.stringify({ scope: null }),
    });
    expect(res.status).toBe(200);
    expect((await command(base, asMara, "bedroom-light")).status).toBe(202);
  });

  it("refuses zones for the last tablet that may set up", async () => {
    const { base, asBen, registry } = await start();
    const ben = registry.list().find((t) => t.role === "setup")!;
    const res = await fetch(`${base}/api/tablets/${ben.id}`, {
      method: "PATCH",
      headers: { ...asBen, "Content-Type": "application/json", Origin: base },
      body: JSON.stringify({
        scope: { home: "rental", zones: [{ zone: "flat-1", role: "view" }] },
      }),
    });
    expect(res.status).toBe(409);
  });

  it("refuses scopes that are not ones", async () => {
    const { base, asBen, maraId } = await start();
    for (const scope of [
      { home: "rental", zones: [] },
      { home: "rental", zones: [{ zone: "flat-1", role: "owner" }] },
      { home: "../x", zones: [{ zone: "flat-1", role: "view" }] },
      {
        home: "rental",
        zones: [
          { zone: "flat-1", role: "view" },
          { zone: "flat-1", role: "switch" },
        ],
      },
    ]) {
      const res = await fetch(`${base}/api/tablets/${maraId}`, {
        method: "PATCH",
        headers: { ...asBen, "Content-Type": "application/json", Origin: base },
        body: JSON.stringify({ scope }),
      });
      expect(res.status).toBe(400);
    }
  });
});

describe("setting up a flat from its own tablet (#506)", () => {
  /** Mara's tablet may set up the ground floor flat and sees the shared hallway. */
  async function startSetup() {
    const started = await start();
    const { base, asBen, maraId } = started;
    const res = await fetch(`${base}/api/tablets/${maraId}`, {
      method: "PATCH",
      headers: { ...asBen, "Content-Type": "application/json", Origin: base },
      body: JSON.stringify({
        scope: {
          home: "rental",
          zones: [
            { zone: "flat-1", role: "setup" },
            { zone: "shared-1", role: "view" },
          ],
        },
      }),
    });
    expect(res.status).toBe(200);
    // What the tablet has: the house cut down to its zones.
    const got = (await (
      await fetch(`${base}/api/homes/rental/versions/${started.version}`, {
        headers: started.asMara,
      })
    ).json()) as { layers: { name: string; file: IfcxFile }[] };
    const part = ifcxToHouse(got.layers.map((l) => l.file));
    return { ...started, part };
  }

  const save = (base: string, headers: Record<string, string>, part: House, home = "rental") =>
    fetch(`${base}/api/homes/${home}/versions`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json", Origin: base },
      body: JSON.stringify({
        branch: MAIN_BRANCH,
        origin: "setup",
        layers: Object.entries(houseToIfcx(part, { id: home })).map(
          ([name, file]: [string, IfcxFile]) => ({
            name,
            file,
          }),
        ),
      }),
    });

  const lamp = {
    id: "kitchen-floor-lamp",
    roomId: "kitchen",
    kind: "light",
    name: { en: "Floor lamp", de: "Stehlampe" },
  } as House["household"]["devices"][number];

  it("keeps the tablet's role at switch: it sets up its flat, not the house", async () => {
    const { base, asMara } = await startSetup();
    const me = (await (await fetch(`${base}/api/me`, { headers: asMara })).json()) as {
      role: string;
    };
    expect(me.role).toBe("switch");
    expect((await fetch(`${base}/api/tablets`, { headers: asMara })).status).toBe(403);
    expect((await command(base, asMara, "kitchen-light")).status).toBe(202);
  });

  it("merges a lamp in the flat into the whole house, named after the tablet", async () => {
    const { base, asMara, part, store } = await startSetup();
    const changed = {
      ...part,
      household: { ...part.household, devices: [...part.household.devices, lamp] },
    };
    const res = await save(base, asMara, changed);
    expect(res.status).toBe(201);
    const [newest] = await store.history(MAIN_BRANCH);
    expect(newest?.origin).toBe("Hallway");
    const whole = ifcxToHouse((await store.layers(newest!.id)).map((l) => l.file));
    const ids = whole.household.devices.map((d) => d.id);
    expect(ids).toContain("kitchen-floor-lamp");
    // The rest of the house is all there, upstairs too.
    expect(ids).toContain("bedroom-light");
    expect(whole.apartment.rooms.length).toBe(house().apartment.rooms.length);
    expect(whole.electrical).toEqual(house().electrical);
  });

  it("saves nothing for an unchanged house", async () => {
    const { base, asMara, part, store } = await startSetup();
    const before = (await store.history(MAIN_BRANCH)).length;
    const res = await save(base, asMara, part);
    expect(res.status).toBe(200);
    expect((await store.history(MAIN_BRANCH)).length).toBe(before);
  });

  it("refuses a change outside the flat's rooms with a calm message", async () => {
    const { base, asMara, part, store } = await startSetup();
    const before = (await store.history(MAIN_BRANCH)).length;
    const inHallway = { ...lamp, id: "hallway-floor-lamp", roomId: "hallway" };
    const res = await save(base, asMara, {
      ...part,
      household: { ...part.household, devices: [...part.household.devices, inHallway] },
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { reason: string; error: string };
    expect(body.reason).toBe("outside");
    expect(body.error).toMatch(/nothing was saved/u);
    expect((await store.history(MAIN_BRANCH)).length).toBe(before);
  });

  it("refuses a changed wall", async () => {
    const { base, asMara, part } = await startSetup();
    const walls = (part.apartment.walls ?? []).map((w, i) =>
      i === 0 ? { ...w, thickness: (w.thickness ?? 0.2) + 0.1 } : w,
    );
    const res = await save(base, asMara, { ...part, apartment: { ...part.apartment, walls } });
    expect(res.status).toBe(409);
  });

  it("refuses saves to another home, branch or from a tablet that only switches", async () => {
    const { base, asMara, part, maraId, asBen } = await startSetup();
    expect((await save(base, asMara, part, "other")).status).toBe(403);
    const branch = await fetch(`${base}/api/homes/rental/versions`, {
      method: "POST",
      headers: { ...asMara, "Content-Type": "application/json", Origin: base },
      body: JSON.stringify({
        branch: "draft",
        origin: "setup",
        layers: Object.entries(houseToIfcx(part, { id: "rental" })).map(
          ([name, file]: [string, IfcxFile]) => ({
            name,
            file,
          }),
        ),
      }),
    });
    expect(branch.status).toBe(403);
    const other = await fetch(`${base}/api/homes/rental/branches`, {
      method: "POST",
      headers: { ...asMara, "Content-Type": "application/json", Origin: base },
      body: JSON.stringify({ name: "x", from: "y" }),
    });
    expect(other.status).toBe(403);
    await fetch(`${base}/api/tablets/${maraId}`, {
      method: "PATCH",
      headers: { ...asBen, "Content-Type": "application/json", Origin: base },
      body: JSON.stringify({
        scope: { home: "rental", zones: [{ zone: "flat-1", role: "switch" }] },
      }),
    });
    expect((await save(base, asMara, part)).status).toBe(403);
  });

  it("does not count setting up the shared zone as setting up", async () => {
    const { base, asBen, asMara, maraId, part } = await startSetup();
    await fetch(`${base}/api/tablets/${maraId}`, {
      method: "PATCH",
      headers: { ...asBen, "Content-Type": "application/json", Origin: base },
      body: JSON.stringify({
        scope: { home: "rental", zones: [{ zone: "shared-1", role: "setup" }] },
      }),
    });
    const res = await save(base, asMara, part);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { reason: string }).reason).toBe("noFlat");
  });
});
