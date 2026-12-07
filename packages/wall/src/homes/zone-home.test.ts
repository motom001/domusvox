import { createDemoHouse } from "@domusvox/demo-house";
import { houseForRooms, houseToIfcx } from "@domusvox/core";
import type { Me } from "@domusvox/hub";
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

const whole = createDemoHouse();
/** What the server hands a tablet of the ground floor flat. */
const part = houseForRooms(whole, new Set(["kitchen", "living-room"]));

const scoped: Me = {
  server: true,
  open: false,
  role: "switch",
  tablet: {
    id: "t1",
    name: "Hallway",
    role: "switch",
    start: {},
    created: "2026-12-07T08:00:00.000Z",
    scope: { home: "rental", zones: [{ zone: "flat-1", role: "switch" }] },
  },
};

function serverWith(newest: string | undefined, reachable = true) {
  const layers = houseToIfcx(part, { id: "rental" });
  return vi.fn((url: string) => {
    if (!reachable) return Promise.reject(new Error("offline"));
    if (url === "./api/homes") {
      return Promise.resolve(
        Response.json({
          homes: [
            { id: "rental", name: "Rental", ...(newest && { newest: { id: newest, at: "x" } }) },
          ],
        }),
      );
    }
    return Promise.resolve(
      Response.json({
        version: { id: newest },
        layers: Object.entries(layers).map(([name, file]) => ({ name, file: file as unknown })),
      }),
    );
  });
}

describe("the home of a tablet with rights per zone (#500)", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("localStorage", memoryStorage());
    // A house this browser kept from before: the whole house, and another home.
    localStorage.setItem(
      "domusvox.homes",
      JSON.stringify({
        active: "rental",
        homes: [
          { id: "rental", name: "Rental", createdAt: "x", changedAt: "x" },
          { id: "other", name: "Other", createdAt: "x", changedAt: "x" },
        ],
      }),
    );
    localStorage.setItem("domusvox.setup.rental", JSON.stringify({ step: "done", house: whole }));
    localStorage.setItem("domusvox.setup.other", JSON.stringify({ step: "done", house: whole }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps only its own home, as the server cut it down", async () => {
    vi.stubGlobal("fetch", serverWith("v1"));
    const { takeZoneHome } = await import("./zone-home.ts");
    await takeZoneHome(scoped);
    expect(localStorage.getItem("domusvox.setup.other")).toBeNull();
    const index = JSON.parse(localStorage.getItem("domusvox.homes")!) as {
      active: string;
      homes: { id: string }[];
    };
    expect(index.homes.map((h) => h.id)).toEqual(["rental"]);
    expect(index.active).toBe("rental");
    const kept = JSON.parse(localStorage.getItem("domusvox.setup.rental")!) as {
      house: { apartment: { rooms: { id: string }[] } };
    };
    expect(kept.house.apartment.rooms.map((r) => r.id).sort()).toEqual(["kitchen", "living-room"]);
  });

  it("drops a whole house it did not get from the server when the server is away", async () => {
    vi.stubGlobal("fetch", serverWith("v1", false));
    const { takeZoneHome } = await import("./zone-home.ts");
    await takeZoneHome(scoped);
    expect(localStorage.getItem("domusvox.setup.rental")).toBeNull();
    expect(JSON.parse(localStorage.getItem("domusvox.homes")!)).toEqual({ homes: [] });
  });

  it("keeps what it got before when the server is away", async () => {
    vi.stubGlobal("fetch", serverWith("v1"));
    const { takeZoneHome } = await import("./zone-home.ts");
    await takeZoneHome(scoped);
    vi.stubGlobal("fetch", serverWith("v1", false));
    await takeZoneHome(scoped);
    expect(localStorage.getItem("domusvox.setup.rental")).not.toBeNull();
  });

  it("changes nothing for a tablet of the whole house", async () => {
    const fetched = serverWith("v1");
    vi.stubGlobal("fetch", fetched);
    const { takeZoneHome } = await import("./zone-home.ts");
    const wholeHouse: Me = { ...scoped, tablet: { ...scoped.tablet!, scope: undefined } };
    await takeZoneHome(wholeHouse);
    expect(fetched).not.toHaveBeenCalled();
    expect(localStorage.getItem("domusvox.setup.other")).not.toBeNull();
  });
});
