import { createDemoHouse } from "@domusvox/demo-house";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** A plain in-memory localStorage, as in a fresh browser. */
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

const home = { id: "zuhause", name: "Zuhause", createdAt: "2026-12-02T17:00:00.000Z" };

function store(house: unknown) {
  localStorage.setItem("domusvox.homes", JSON.stringify({ active: home.id, homes: [home] }));
  localStorage.setItem(
    `domusvox.setup.${home.id}`,
    JSON.stringify({ step: "done", example: false, house }),
  );
}

// #289: a stored house that does not pass the checks must never be swapped for
// the demo house or an empty one, which the pages would then show and save.
describe("the own house of the open home", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("localStorage", memoryStorage());
  });

  it("is none before anything is set up", async () => {
    const { loadOwnHouse } = await import("./state.ts");
    expect(loadOwnHouse()).toEqual({ kind: "none" });
  });

  it("is the house when it reads well", async () => {
    store(createDemoHouse());
    const { loadOwnHouse } = await import("./state.ts");
    expect(loadOwnHouse().kind).toBe("mine");
  });

  it("is unreadable, with what does not fit, when a check fails", async () => {
    const house = createDemoHouse();
    const [first, ...rest] = house.household.devices;
    if (!first) throw new Error("no device");
    store({
      ...house,
      household: { devices: [{ ...first, roomId: "gone" }, ...rest] },
    });
    const { loadOwnHouse } = await import("./state.ts");
    const own = loadOwnHouse();
    expect(own.kind).toBe("unreadable");
    expect(own.kind === "unreadable" && own.problems.join()).toMatch(/roomId/);
    // The stored house is left as it was.
    expect(localStorage.getItem(`domusvox.setup.${home.id}`)).toContain('"gone"');
  });
});
