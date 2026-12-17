import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createDemoHouse } from "@domusvox/demo-house";
import { localize, MemoryLayerStore, type House, type LayerStore } from "@domusvox/core";
import type { Me } from "@domusvox/hub";
import { JsonHomeDirectory } from "@domusvox/hub/home-directory";
import { handleHouseRequest } from "@domusvox/hub/house-server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => {
      items.clear();
    },
    getItem: (key) => items.get(key) ?? null,
    key: (i) => [...items.keys()][i] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

const ME: Me = { server: true, open: true, role: "setup" };

/** The house with the kitchen called otherwise, as one device changes it. */
function renamed(house: House, name: string): House {
  return {
    ...house,
    apartment: {
      ...house.apartment,
      rooms: house.apartment.rooms.map((r) =>
        r.id === "kitchen" ? { ...r, name: { en: name, de: name } } : r,
      ),
    },
  };
}

const kitchen = (house: House | undefined) => {
  const room = house?.apartment.rooms.find((r) => r.id === "kitchen");
  return room && localize(room.name, "en");
};

describe("every device starts from the server (#685)", () => {
  let server: Server | undefined;
  let stores: Map<string, LayerStore>;
  let directory: JsonHomeDirectory;
  let online = true;

  beforeEach(async () => {
    stores = new Map();
    directory = new JsonHomeDirectory();
    online = true;
    const created = createServer((req, res) => {
      const storeFor = (id: string) => {
        const found = stores.get(id) ?? new MemoryLayerStore();
        stores.set(id, found);
        return found;
      };
      void handleHouseRequest(req, res, storeFor, {}, directory).then((handled) => {
        if (!handled) res.writeHead(404).end();
      });
    });
    server = created;
    await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${String((created.address() as AddressInfo).port)}`;
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      online
        ? real(`${base}/${url.replace(/^\.\//u, "")}`, init)
        : Promise.reject(new Error("offline")),
    );
  });

  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
    vi.unstubAllGlobals();
  });

  /** One device: its own storage and a fresh page. */
  async function device(storage = memoryStorage()) {
    vi.resetModules();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("sessionStorage", memoryStorage());
    const store = await import("./store.ts");
    const state = await import("../setup/state.ts");
    const versions = await import("./server-versions.ts");
    const start = await import("./server-home.ts");
    return { storage, store, state, versions, start };
  }

  async function setUp() {
    const laptop = await device();
    laptop.state.saveSetup({ step: "done", example: false, house: createDemoHouse() });
    await laptop.versions.flushToServer();
    return laptop;
  }

  it("shows on a second device the home and house the first one set up", async () => {
    const laptop = await setUp();
    const id = laptop.store.currentHome()?.id;
    const phone = await device();
    await phone.start.takeServerHomes(ME);
    expect(phone.store.currentHome()?.id).toBe(id);
    expect(kitchen(phone.state.loadSetup().house)).toBe(kitchen(createDemoHouse()));
  });

  it("takes what another device changed later", async () => {
    const laptop = await setUp();
    const phone = await device();
    await phone.start.takeServerHomes(ME);
    phone.state.saveSetup(
      { ...phone.state.loadSetup(), house: renamed(createDemoHouse(), "Cook") },
      "editor",
    );
    await phone.versions.flushToServer();

    const again = await device(laptop.storage);
    await again.start.takeServerHomes(ME);
    expect(kitchen(again.state.loadSetup().house)).toBe("Cook");
  });

  it("keeps a change made on a device that missed another device's save", async () => {
    const laptop = await setUp();
    const id = laptop.store.currentHome()?.id ?? "";
    const phone = await device();
    await phone.start.takeServerHomes(ME);
    phone.state.saveSetup(
      { ...phone.state.loadSetup(), house: renamed(createDemoHouse(), "Phone") },
      "editor",
    );
    await phone.versions.flushToServer();

    // The laptop page is still open and saves on top of what it had.
    const stale = await device(laptop.storage);
    const heard = vi.fn();
    stale.versions.onMoved(heard);
    stale.state.saveSetup(
      { ...stale.state.loadSetup(), house: renamed(createDemoHouse(), "Laptop") },
      "editor",
    );
    await stale.versions.flushToServer();
    expect(heard).toHaveBeenCalled();

    const history = await stores.get(id)?.history("main");
    // The laptop's change is a version, the phone's stays the newest.
    expect(history?.slice(0, 2).map((v) => v.origin)).toEqual(["editor", "kept"]);
    expect(kitchen(stale.state.loadSetup().house)).toBe("Phone");
    expect(stale.versions.takeMovedNote()).toBe(true);
  });

  it("sends a change made offline when the server is back", async () => {
    const laptop = await setUp();
    const id = laptop.store.currentHome()?.id ?? "";
    online = false;
    laptop.state.saveSetup(
      { ...laptop.state.loadSetup(), house: renamed(createDemoHouse(), "Offline") },
      "editor",
    );
    await laptop.versions.flushToServer();
    online = true;

    const next = await device(laptop.storage);
    await next.start.takeServerHomes(ME);
    await next.versions.flushToServer();
    const newest = (await stores.get(id)?.history("main"))?.[0];
    expect(newest?.origin).toBe("device");
  });

  it("brings a house only this browser has to the server", async () => {
    online = false;
    const old = await setUp();
    online = true;
    const id = old.store.currentHome()?.id ?? "";
    const next = await device(old.storage);
    await next.start.takeServerHomes(ME);
    await next.versions.flushToServer();
    expect((await stores.get(id)?.history("main"))?.length).toBe(1);
  });

  it("brings every home only this browser has to the server, not only the open one", async () => {
    online = false;
    const old = await setUp();
    const first = old.store.currentHome()?.id ?? "";
    // A second home, opened and set up while the server was away; then the first is open again.
    const { addHome, openHome } = await import("@domusvox/core");
    const added = addHome(old.store.loadHomes(), "Test", "2026-01-01T00:00:00.000Z");
    old.store.saveHomes(added.index);
    const second = added.home.id;
    old.state.saveSetup({
      step: "done",
      example: false,
      house: renamed(createDemoHouse(), "Test"),
    });
    await old.versions.flushToServer();
    old.store.saveHomes(openHome(old.store.loadHomes(), first));
    online = true;

    const next = await device(old.storage);
    await next.start.takeServerHomes(ME);
    await next.versions.flushToServer();
    expect((await directory.list()).map((h) => h.id).sort()).toEqual([first, second].sort());
    expect((await stores.get(second)?.history("main"))?.length).toBe(1);
  });

  it("tells when a save did not reach the server, and when the next one did", async () => {
    const laptop = await setUp();
    const id = laptop.store.currentHome()?.id ?? "";
    const heard = vi.fn();
    laptop.versions.onServerSave(heard);
    online = false;
    laptop.state.saveSetup(
      { ...laptop.state.loadSetup(), house: renamed(createDemoHouse(), "Offline") },
      "editor",
    );
    await laptop.versions.flushToServer();
    expect(laptop.versions.unsentHomes().has(id)).toBe(true);
    online = true;
    laptop.state.saveSetup(
      { ...laptop.state.loadSetup(), house: renamed(createDemoHouse(), "Back") },
      "editor",
    );
    await laptop.versions.flushToServer();
    expect(laptop.versions.unsentHomes().has(id)).toBe(false);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("takes a deleted home off the server, so it does not come back", async () => {
    const laptop = await setUp();
    const id = laptop.store.currentHome()?.id ?? "";
    const { removeHome: remove } = await import("@domusvox/core");
    laptop.store.saveHomes(remove(laptop.store.loadHomes(), id, "2026-01-01T00:00:00.000Z"));
    // The next page makes the removal final, and tells the server.
    const next = await device(laptop.storage);
    await next.start.takeServerHomes(ME);
    expect(await directory.list()).toEqual([]);
    expect(next.store.loadHomes().homes).toEqual([]);
  });

  it("changes nothing without a server", async () => {
    const local = await device();
    await local.start.takeServerHomes({ server: false, open: true, role: "setup" });
    expect(local.store.loadHomes().homes).toEqual([]);
  });
});
