import { describe, expect, it } from "vitest";
import { parseHouse } from "@domusvox/core";
import smallHouse from "./fixtures/small-house.json" with { type: "json" };
import { readFloorplan3d, takeIntoHouse, wallsFromRooms } from "./floorplan3d.ts";

function read(input: unknown = smallHouse) {
  const result = readFloorplan3d(input);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("reading a 3D Floorplan file", () => {
  it("makes a valid DomusVox house with floors in their order", () => {
    const { house } = read();
    expect(() => parseHouse(house)).not.toThrow();
    expect(house.building.name).toBe("Small test house");
    expect(house.building.floors.map((f) => [f.id, f.name, f.level, f.kind])).toEqual([
      ["basement-1", "Cellar", -1, "basement"],
      ["ground", "Ground floor", 0, "full"],
      ["floor-1", "Attic", 1, "attic"],
    ]);
  });

  it("keeps room outlines and finds what a room is for", () => {
    const { house } = read();
    const byName = new Map(house.apartment.rooms.map((r) => [r.name, r]));
    expect(byName.get("Living")).toMatchObject({
      floorId: "ground",
      use: "living",
      area: { x: 0, y: 0, width: 5, depth: 6 },
      provenance: { origin: "estimated" },
    });
    expect(byName.get("Hall")?.use).toBe("hallway");
    expect(byName.get("Bedroom")?.use).toBe("bedroom");
    expect(byName.get("Kitchen")?.use).toBe("kitchen");
    // Smaller than half a square metre: left out, as in 3D Floorplan.
    expect(byName.has("Tiny")).toBe(false);
  });

  it("builds walls from the rooms: shared edges once, split where rooms meet", () => {
    const { house } = read();
    const ground = (house.apartment.walls ?? []).filter((w) => w.floorId === "ground");
    const between = ground.filter((w) => w.roomIds.length === 2);
    // Living | Kitchen, Living | Hall, Kitchen | Hall.
    expect(between).toHaveLength(3);
    expect(between.every((w) => w.thickness === 0.12)).toBe(true);
    expect(ground.filter((w) => w.roomIds.length === 1).every((w) => w.thickness === 0.3)).toBe(
      true,
    );
    expect(ground.every((w) => w.height === 2.5)).toBe(true);
  });

  it("puts doors and windows into the nearest wall with their preset sizes", () => {
    const { house, floors } = read();
    const ground = (house.apartment.openings ?? []).filter((o) => o.floorId === "ground");
    expect(ground.map((o) => o.kind)).toEqual(["door", "door", "window", "window"]);
    const window2 = ground[2];
    expect(window2).toMatchObject({
      start: { x: 1.6, y: 0 },
      end: { x: 3.4, y: 0 },
      sillHeight: 0.9,
    });
    const own = ground[3];
    // Its own width (1.2 m) wins over the preset.
    expect(Math.hypot((own?.end.y ?? 0) - (own?.start.y ?? 0), 0)).toBeCloseTo(1.2);
    expect(floors[0]).toMatchObject({ name: "Ground floor", doors: 2, windows: 2 });
  });

  it("places Home Assistant devices with the ids of the live connection", () => {
    const { house } = read();
    const devices = new Map(house.household.devices.map((d) => [d.id, d]));
    expect(devices.get("homeassistant-light-living-ceiling")).toMatchObject({
      kind: "light",
      roomId: "ground-living",
      position: { x: 2.5, y: 3 },
    });
    const windowId = house.apartment.openings?.find((o) => o.kind === "window")?.id;
    expect(devices.get("homeassistant-binary-sensor-living-window")).toMatchObject({
      kind: "window",
      attachedTo: windowId,
    });
    expect(devices.get("homeassistant-cover-living-shutter")).toMatchObject({
      kind: "shutter",
      attachedTo: windowId,
    });
    expect(devices.get("homeassistant-sensor-kitchen-temperature")?.kind).toBe("temperature");
  });

  it("lists what it leaves out instead of dropping it silently", () => {
    const { leftOut } = read();
    const byKind = new Map(leftOut.map((l) => [l.kind, l]));
    expect(byKind.get("plot")?.count).toBe(1);
    expect(byKind.get("roof")?.names).toEqual(["gable"]);
    expect(byKind.get("stairs")?.count).toBe(1);
    expect(byKind.get("furniture")?.names).toEqual(["sofa2", "kitchen"]);
    expect(byKind.get("room")?.names).toEqual(["Tiny"]);
    // Off the plan, an unknown preset.
    expect(byKind.get("opening")?.count).toBe(2);
    // Outside every room, a plain socket, and the lamp placed twice.
    expect(byKind.get("device")).toMatchObject({ count: 3, names: ["light", "socket"] });
  });

  it("moves a plan with negative coordinates onto the plan", () => {
    const { house } = read({
      building: {
        floors: [
          {
            name: "EG",
            rooms: [
              {
                name: "Room",
                points: [
                  [-2, -1],
                  [2, -1],
                  [2, 3],
                  [-2, 3],
                ],
              },
            ],
          },
        ],
      },
    });
    expect(house.apartment.rooms[0]?.area).toEqual({ x: 0, y: 0, width: 4, depth: 4 });
  });

  it("says plainly what is wrong with a file it cannot read", () => {
    expect(readFloorplan3d("{not json")).toEqual({ ok: false, error: "not-json" });
    expect(readFloorplan3d({ schemaVersion: 1 })).toEqual({ ok: false, error: "no-building" });
    expect(readFloorplan3d({ building: { floors: [] } })).toEqual({
      ok: false,
      error: "no-floors",
    });
    expect(readFloorplan3d({ schemaVersion: 2, building: {} })).toEqual({
      ok: false,
      error: "newer-version",
    });
    expect(readFloorplan3d({ building: { floors: [{ name: "EG" }] } })).toEqual({
      ok: false,
      error: "no-rooms",
    });
    const unversioned = readFloorplan3d({
      building: {
        floors: [
          {
            rooms: [
              {
                name: "A",
                points: [
                  [0, 0],
                  [3, 0],
                  [3, 3],
                ],
              },
            ],
          },
        ],
      },
    });
    expect(unversioned.ok && unversioned.unversioned).toBe(true);
  });

  it("keeps the name and site of the open house", () => {
    const { house } = read();
    const current = { ...house, building: { ...house.building, name: "Our home" } };
    expect(takeIntoHouse(current, house).building.name).toBe("Our home");
    expect(takeIntoHouse(undefined, house)).toBe(house);
  });
});

describe("walls from rooms", () => {
  it("splits an edge where a corner of another room meets it", () => {
    const walls = wallsFromRooms([
      {
        id: "a",
        outline: [
          { x: 0, y: 0 },
          { x: 4, y: 0 },
          { x: 4, y: 4 },
          { x: 0, y: 4 },
        ],
      },
      {
        id: "b",
        outline: [
          { x: 4, y: 0 },
          { x: 6, y: 0 },
          { x: 6, y: 2 },
          { x: 4, y: 2 },
        ],
      },
    ]);
    const shared = walls.filter((w) => w.roomIds.length === 2);
    expect(shared).toHaveLength(1);
    expect(shared[0]).toMatchObject({ roomIds: ["a", "b"] });
    // a's right edge is two pieces: shared up to y 2, outside wall beyond.
    expect(walls.filter((w) => w.start.x === 4 && w.end.x === 4)).toHaveLength(2);
  });
});
