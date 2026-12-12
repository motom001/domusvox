import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { mergeRoomsSave } from "./flat-save.ts";
import { houseToIfcx } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import type { Device, Furniture, House } from "./model.ts";
import { houseForRooms, roomsInZones, type Zone } from "./zones.ts";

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

/** Mara's tablet sets up the ground floor flat and sees the shared hallway. */
const whole = house();
const SEE = roomsInZones(whole, ["flat-1", "shared-1"]);
const SETUP = roomsInZones(whole, ["flat-1"]);

/** What the tablet has and sends back: the cut house, through its IFCX layers. */
const cut = (from: House = whole): House =>
  ifcxToHouse(Object.values(houseToIfcx(houseForRooms(from, SEE))));
/** The house as the tablet saves it after a change. */
const sent = (part: House): House => ifcxToHouse(Object.values(houseToIfcx(part)));

const armchair: Furniture = {
  id: "living-room-armchair",
  roomId: "living-room",
  category: "armchair",
  footprint: [
    { x: 3, y: 3.6 },
    { x: 3.8, y: 3.6 },
    { x: 3.8, y: 4.4 },
    { x: 3, y: 4.4 },
  ],
  height: 0.9,
};

const withFurniture = (part: House, furniture: readonly Furniture[]): House => ({
  ...part,
  apartment: { ...part.apartment, furniture },
});
const withDevices = (part: House, devices: readonly Device[]): House => ({
  ...part,
  household: { ...part.household, devices },
});

describe("setting up a flat from its own tablet", () => {
  it("takes nothing new from an unchanged save", () => {
    const result = mergeRoomsSave(whole, cut(), SEE, SETUP);
    expect(result).toMatchObject({ ok: true, changed: false });
  });

  it("adds furniture in the flat and keeps the rest of the house", () => {
    const part = cut();
    const result = mergeRoomsSave(
      whole,
      sent(withFurniture(part, [...(part.apartment.furniture ?? []), armchair])),
      SEE,
      SETUP,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.changed).toBe(true);
    const ids = result.house.apartment.furniture?.map((f) => f.id) ?? [];
    expect(ids).toContain("living-room-armchair");
    // Furniture upstairs, in rooms the tablet never saw, is still there.
    expect(ids).toContain("bedroom-bed");
    expect(ids).toContain("laundry-gas-boiler");
    expect(result.house.apartment.walls).toEqual(whole.apartment.walls);
    expect(result.house.zones).toEqual(whole.zones);
  });

  it("moves and removes furniture in the flat", () => {
    const part = cut();
    const furniture = (part.apartment.furniture ?? [])
      .filter((f) => f.id !== "kitchen-table")
      .map((f) =>
        f.id === "living-room-sofa"
          ? { ...f, footprint: f.footprint.map((p) => ({ x: p.x + 0.5, y: p.y })) }
          : f,
      );
    const result = mergeRoomsSave(whole, sent(withFurniture(part, furniture)), SEE, SETUP);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const all = result.house.apartment.furniture ?? [];
    expect(all.some((f) => f.id === "kitchen-table")).toBe(false);
    const before = whole.apartment.furniture?.find((f) => f.id === "living-room-sofa");
    expect(all.find((f) => f.id === "living-room-sofa")?.footprint[0]?.x).toBeCloseTo(
      (before?.footprint[0]?.x ?? 0) + 0.5,
    );
    expect(all.length).toBe((whole.apartment.furniture ?? []).length - 1);
  });

  it("adds a lamp and keeps what a window sensor sits on", () => {
    const part = cut();
    const lamp: Device = {
      id: "living-room-floor-lamp",
      roomId: "living-room",
      kind: "light",
      name: { en: "Floor lamp", de: "Stehlampe" },
    };
    const result = mergeRoomsSave(
      whole,
      sent(withDevices(part, [...part.household.devices, lamp])),
      SEE,
      SETUP,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const devices = result.house.household.devices;
    expect(devices.some((d) => d.id === "living-room-floor-lamp")).toBe(true);
    expect(devices.find((d) => d.id === "living-room-window")?.attachedTo).toBe(
      "living-room-window-opening",
    );
    // Devices upstairs and the hallway's own stay as they were.
    expect(devices.find((d) => d.id === "bedroom-thermostat")).toEqual(
      whole.household.devices.find((d) => d.id === "bedroom-thermostat"),
    );
    expect(devices.length).toBe(whole.household.devices.length + 1);
  });

  it("adds a note about a room of the flat", () => {
    const part = cut();
    const note = {
      id: "memory-kitchen-tap",
      about: "kitchen",
      kind: "note",
      title: { en: "Tap", de: "Wasserhahn" },
      text: { en: "The tap drips a little.", de: "Der Wasserhahn tropft etwas." },
      date: "2026-12-01",
    };
    const result = mergeRoomsSave(
      whole,
      sent({ ...part, memory: [...(part.memory ?? []), note] } as House),
      SEE,
      SETUP,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const about = result.house.memory?.map((m) => m.id) ?? [];
    expect(about).toContain("memory-kitchen-tap");
    // Notes about the whole house and the fuse box stay.
    expect(about).toContain("memory-heating");
    expect(about).toContain("memory-fuse-box");
  });

  it("refuses furniture placed in the shared hallway", () => {
    const part = cut();
    const inHallway = { ...armchair, id: "hallway-armchair", roomId: "hallway" };
    const result = mergeRoomsSave(
      whole,
      sent(withFurniture(part, [...(part.apartment.furniture ?? []), inHallway])),
      SEE,
      SETUP,
    );
    expect(result).toEqual({ ok: false, reason: "outside" });
  });

  it("refuses moving the hallway's storage into the flat", () => {
    const part = cut();
    const furniture = (part.apartment.furniture ?? []).map((f) =>
      f.id === "hallway-storage" ? { ...f, roomId: "living-room" } : f,
    );
    const result = mergeRoomsSave(whole, sent(withFurniture(part, furniture)), SEE, SETUP);
    expect(result).toEqual({ ok: false, reason: "outside" });
  });

  it("refuses taking over a device of a room it does not see", () => {
    const part = cut();
    const taken: Device = { ...whole.household.devices.find((d) => d.id === "bedroom-light")! };
    const result = mergeRoomsSave(
      whole,
      sent(withDevices(part, [...part.household.devices, { ...taken, roomId: "kitchen" }])),
      SEE,
      SETUP,
    );
    expect(result).toEqual({ ok: false, reason: "outside" });
  });

  it("refuses a changed wall, also in the flat", () => {
    const part = cut();
    const walls = (part.apartment.walls ?? []).map((w, i) =>
      i === 0 ? { ...w, thickness: (w.thickness ?? 0.2) + 0.1 } : w,
    );
    const result = mergeRoomsSave(
      whole,
      sent({ ...part, apartment: { ...part.apartment, walls } }),
      SEE,
      SETUP,
    );
    expect(result).toEqual({ ok: false, reason: "outside" });
  });

  it("refuses a renamed room and a changed zone", () => {
    const part = cut();
    const rooms = part.apartment.rooms.map((r) =>
      r.id === "kitchen" ? { ...r, name: { en: "Cookery", de: "Kochstube" } } : r,
    );
    expect(
      mergeRoomsSave(whole, sent({ ...part, apartment: { ...part.apartment, rooms } }), SEE, SETUP),
    ).toEqual({ ok: false, reason: "outside" });
    const zones = (part.zones ?? []).map((z) =>
      z.id === "flat-1" ? { ...z, roomIds: [...z.roomIds, "hallway"] } : z,
    );
    expect(mergeRoomsSave(whole, sent({ ...part, zones }), SEE, SETUP)).toEqual({
      ok: false,
      reason: "outside",
    });
  });

  it("refuses a sent house that carries parts of the whole house", () => {
    const part = cut();
    expect(
      mergeRoomsSave(whole, sent({ ...part, electrical: whole.electrical } as House), SEE, SETUP),
    ).toEqual({ ok: false, reason: "outside" });
  });

  it("refuses a lamp switched in the hallway it only sees", () => {
    const part = cut();
    const devices = part.household.devices.map((d) =>
      d.id === "hallway-light" ? { ...d, name: { en: "Stair light", de: "Treppenlicht" } } : d,
    );
    expect(mergeRoomsSave(whole, sent(withDevices(part, devices)), SEE, SETUP)).toEqual({
      ok: false,
      reason: "outside",
    });
  });
});
