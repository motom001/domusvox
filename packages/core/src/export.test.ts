import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { putCircuit } from "./electrical.ts";
import {
  changedEntries,
  exportEntries,
  removedKeys,
  type ExportEntry,
  type ExportInput,
} from "./export.ts";
import type { DeviceState } from "./integration.ts";
import type { House } from "./model.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

const closed: DeviceState = { kind: "contact", open: false };
const off: DeviceState = { kind: "light", on: false };

function states(overrides: Record<string, DeviceState> = {}): Map<string, DeviceState> {
  const all = new Map<string, DeviceState>();
  for (const device of house().household.devices) {
    if (device.kind === "light") all.set(device.id, off);
    else if (device.kind === "shutter") all.set(device.id, { kind: "cover", position: 100 });
    else if (device.kind === "temperature")
      all.set(device.id, { kind: "temperature", celsius: 21 });
    else all.set(device.id, closed);
  }
  for (const [id, state] of Object.entries(overrides)) all.set(id, state);
  return all;
}

const input = (more: Partial<ExportInput> = {}): ExportInput => ({
  house: house(),
  states: states(),
  today: "2026-12-07",
  ...more,
});

const byKey = (entries: readonly ExportEntry[], key: string) => entries.find((e) => e.key === key);

describe("export for the smart home (#532)", () => {
  it("says all is calm in a quiet house", () => {
    const entries = exportEntries(input());
    expect(byKey(entries, "house.status")?.value).toBe("ok");
    expect(byKey(entries, "house.something_open")?.value).toBe(false);
    expect(byKey(entries, "house.open_windows")?.value).toBe(0);
  });

  it("counts open and tilted windows and lights, per house and per room", () => {
    const entries = exportEntries(
      input({
        states: states({
          "kitchen-window": { kind: "contact", open: true, tilted: true },
          "bedroom-window": { kind: "contact", open: true },
          "kitchen-light": { kind: "light", on: true },
        }),
      }),
    );
    expect(byKey(entries, "house.status")?.value).toBe("attention");
    expect(byKey(entries, "house.something_open")?.value).toBe(true);
    expect(byKey(entries, "house.open_windows")).toMatchObject({
      type: "number",
      value: 2,
      attributes: { devices: ["kitchen-window", "bedroom-window"] },
    });
    expect(byKey(entries, "house.tilted_windows")?.value).toBe(1);
    expect(byKey(entries, "room.kitchen.open")?.value).toBe(1);
    expect(byKey(entries, "room.kitchen.lights_on")?.value).toBe(1);
    expect(byKey(entries, "room.bedroom.lights_on")?.value).toBe(0);
  });

  it("never passes on a raw device value", () => {
    const entries = exportEntries(input({ groups: ["status", "maintenance", "electrical"] }));
    const deviceIds = new Set(house().household.devices.map((d) => d.id));
    for (const entry of entries) {
      expect(deviceIds.has(entry.key.split(".")[1] ?? "")).toBe(false);
      expect(entry.subject.kind).not.toBe("device");
    }
    // The thermometers are the hub's: no temperature leaves DomusVox.
    expect(entries.some((e) => e.quantity.includes("temperature"))).toBe(false);
  });

  it("gives every maintenance a status and a next date", () => {
    const entries = exportEntries(input());
    expect(byKey(entries, "maintenance.memory-smoke-alarms.status")).toMatchObject({
      type: "enum",
      options: ["ok", "soon", "due"],
      subject: { kind: "maintenance", roomId: "hallway" },
    });
    const next = byKey(entries, "maintenance.memory-smoke-alarms.next");
    expect(next?.type).toBe("date");
    expect(next?.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Whole-house maintenance belongs to no room.
    expect(byKey(entries, "maintenance.memory-heating.status")?.subject).not.toHaveProperty(
      "roomId",
    );
    expect(typeof byKey(entries, "house.maintenance_due")?.value).toBe("number");
  });

  it("keeps a flat to its own rooms and leaves the whole house out", () => {
    const entries = exportEntries(
      input({
        rooms: new Set(["bathroom"]),
        groups: ["status", "maintenance", "electrical"],
        states: states({
          "kitchen-window": { kind: "contact", open: true },
          "bathroom-window": { kind: "contact", open: true },
        }),
      }),
    );
    expect(byKey(entries, "house.open_windows")?.value).toBe(1);
    expect(byKey(entries, "room.kitchen.open")).toBeUndefined();
    expect(byKey(entries, "room.bathroom.open")?.value).toBe(1);
    expect(byKey(entries, "maintenance.memory-bathroom-joints.status")).toBeDefined();
    expect(byKey(entries, "maintenance.memory-heating.status")).toBeUndefined();
    expect(byKey(entries, "maintenance.memory-smoke-alarms.status")).toBeUndefined();
    expect(entries.some((e) => e.group === "electrical")).toBe(false);
  });

  it("an empty flat gets nothing about anyone else", () => {
    const entries = exportEntries(input({ rooms: new Set() }));
    expect(entries.filter((e) => e.subject.kind !== "house")).toEqual([]);
    expect(byKey(entries, "house.unavailable")?.value).toBe(0);
  });

  it("shares only the ticked groups, no planning values by default", () => {
    const withCable = putCircuit(house(), {
      id: "wallbox",
      name: "Wallbox",
      cable: { cores: 5, crossSection: 2.5, length: 40 },
      load: 11000,
      feeds: [],
    });
    expect(exportEntries(input({ house: withCable })).some((e) => e.group === "electrical")).toBe(
      false,
    );
    const entries = exportEntries(input({ house: withCable, groups: ["electrical"] }));
    expect(entries.every((e) => e.group === "electrical" && e.diagnostic)).toBe(true);
    expect(byKey(entries, "circuit.wallbox.voltage_drop")).toMatchObject({ unit: "%" });
    expect(byKey(entries, "circuit.wallbox.cable_loss")).toMatchObject({ unit: "W" });
    expect(typeof byKey(entries, "circuit.wallbox.cable_too_thin")?.value).toBe("boolean");
  });

  it("advises airing a humid room, but never sends the humidity itself (#537)", () => {
    const humid = states({ "bathroom-humidity": { kind: "humidity", percent: 78 } });
    const entries = exportEntries(input({ states: humid }));
    expect(byKey(entries, "room.bathroom.airing")).toMatchObject({
      type: "enum",
      group: "climate",
      value: "air_now",
      options: ["none", "air_now", "fan_running", "fan_helping"],
    });
    expect(byKey(entries, "house.rooms_to_air")).toMatchObject({
      value: 1,
      attributes: { rooms: ["bathroom"] },
    });
    expect(JSON.stringify(entries)).not.toContain("78");
    const fanOn = states({
      "bathroom-humidity": { kind: "humidity", percent: 78 },
      "bathroom-fan": { kind: "fan", on: true },
    });
    expect(byKey(exportEntries(input({ states: fanOn })), "room.bathroom.airing")?.value).toBe(
      "fan_running",
    );
    // A dry bathroom: nothing to do; a room without a humidity sensor says nothing.
    expect(byKey(exportEntries(input()), "room.bathroom.airing")?.value).toBe("none");
    expect(byKey(entries, "room.kitchen.airing")).toBeUndefined();
  });

  it("estimates mould per room with an outside wall (#537)", () => {
    const humid = states({ "bathroom-humidity": { kind: "humidity", percent: 90 } });
    const entries = exportEntries(input({ states: humid, outsideCelsius: -10 }));
    const mould = entries.filter((e) => e.quantity === "mould");
    expect(mould.length).toBeGreaterThan(0);
    expect(mould.every((e) => e.type === "enum" && e.basis === "assumed")).toBe(true);
    expect(["watch", "risk"]).toContain(byKey(entries, "room.bathroom.mould")?.value);
    expect(byKey(entries, "house.mould_risk_rooms")?.type).toBe("number");
  });

  it("lists the tablets, but not for a flat (#537, #538)", () => {
    const tablets = [
      { id: "t1", name: "Hall", online: true, battery: { level: 0.42, charging: false } },
      { id: "t2", name: "Kitchen", online: false, startView: "3d" as const },
    ];
    const entries = exportEntries(input({ tablets }));
    expect(byKey(entries, "tablet.t1.online")).toMatchObject({
      type: "binary",
      value: true,
      subject: { kind: "tablet", id: "t1", name: "Hall" },
    });
    expect(byKey(entries, "tablet.t1.battery")).toMatchObject({
      value: 42,
      unit: "%",
      attributes: { charging: false },
    });
    expect(byKey(entries, "tablet.t2.battery")?.value).toBeNull();
    expect(byKey(entries, "tablet.t1.start_view")?.value).toBe("plan");
    expect(byKey(entries, "tablet.t2.start_view")?.value).toBe("3d");
    const flat = exportEntries(input({ tablets, rooms: new Set(["kitchen"]) }));
    expect(flat.some((e) => e.subject.kind === "tablet")).toBe(false);
  });

  it("finds what changed and what is gone, for the stream", () => {
    const before = exportEntries(input());
    const after = exportEntries(
      input({ states: states({ "kitchen-light": { kind: "light", on: true } }) }),
    );
    const keys = changedEntries(before, after).map((e) => e.key);
    expect(keys).toEqual(
      expect.arrayContaining(["house.status", "house.lights_on", "room.kitchen.lights_on"]),
    );
    expect(keys).not.toContain("house.open_windows");
    expect(removedKeys(after, exportEntries(input({ rooms: new Set(["kitchen"]) })))).toContain(
      "room.bedroom.open",
    );
  });
});
