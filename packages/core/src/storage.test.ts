import { describe, expect, it } from "vitest";
import { HOUSE_SCHEMA, MemoryEventStore, MemoryModelStore, type House } from "./index.ts";

const house = (name: string): House => ({
  schema: HOUSE_SCHEMA,
  building: { name, floors: [{ id: "ground", name: "Ground", level: 0 }] },
  apartment: { rooms: [] },
  household: { devices: [] },
});

describe("MemoryModelStore", () => {
  it("starts empty, then keeps every saved version", async () => {
    const store = new MemoryModelStore();
    expect(await store.load()).toBeUndefined();
    expect(await store.save(house("first"))).toBe(1);
    expect(await store.save(house("second"))).toBe(2);
    expect((await store.load())?.building.name).toBe("second");
    expect(await store.versions()).toEqual([1, 2]);
    expect((await store.loadVersion(1))?.building.name).toBe("first");
  });
});

describe("MemoryEventStore", () => {
  it("queries by device and time and prunes old events", async () => {
    const store = new MemoryEventStore();
    await store.append([
      { at: "2026-11-30T10:00:00Z", deviceId: "a", state: { kind: "light", on: true } },
      { at: "2026-11-30T08:00:00Z", deviceId: "b", state: { kind: "contact", open: true } },
      { at: "2026-11-30T12:00:00Z", deviceId: "a", state: { kind: "light", on: false } },
    ]);
    expect((await store.query({ deviceId: "a" })).map((e) => e.at)).toEqual([
      "2026-11-30T10:00:00Z",
      "2026-11-30T12:00:00Z",
    ]);
    expect(await store.query({ from: "2026-11-30T09:00:00Z", limit: 1 })).toHaveLength(1);
    expect(await store.prune("2026-11-30T09:00:00Z")).toBe(1);
    expect(await store.query()).toHaveLength(2);
  });
});
