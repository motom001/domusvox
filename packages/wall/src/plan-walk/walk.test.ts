import { HOUSE_SCHEMA, parseHouse, roomsOnFloor, type House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { addWalkRoom, firstEntry, moveEntry, roomRect, wallMiddle } from "./walk.ts";

const name = (n: number) => ({ en: `Room ${n}`, de: `Raum ${n}` });
const empty = (): House => ({
  schema: HOUSE_SCHEMA,
  building: { name: "Test", floors: [{ id: "g", level: 0, name: "Ground floor" }] },
  apartment: { rooms: [], walls: [] },
  household: { devices: [] },
});

describe("walking through the house (#178)", () => {
  it("puts the first room north of the front door", () => {
    const entry = firstEntry(empty(), "g");
    expect(roomRect(entry, 4, 3)).toEqual({ x: -2, y: -3, width: 4, depth: 3 });
  });

  it("adds a room with its door and windows, then the next room through a door", () => {
    const entry = firstEntry(empty(), "g");
    const hall = addWalkRoom(
      empty(),
      "g",
      entry,
      { use: "hallway", name: { en: "Hall", de: "Flur" }, width: 2, depth: 5, windows: ["left"] },
      name,
    );
    expect(hall.roomId).toBeDefined();
    const kinds = (h: House) => (h.apartment.openings ?? []).map((o) => o.kind).sort();
    expect(kinds(hall.house)).toEqual(["door", "window"]);

    // Through the right-hand wall into the kitchen.
    // The plan moved into positive metres; the hallway's door followed.
    expect(hall.by).toEqual({ x: 1, y: 5 });
    const next = wallMiddle(moveEntry(entry, hall.by), 2, 5, "right");
    expect(next).toEqual({ point: { x: 2, y: 2.5 }, facing: { x: 1, y: 0 } });
    const kitchen = addWalkRoom(
      hall.house,
      "g",
      next,
      { use: "kitchen", name: { en: "Kitchen", de: "Küche" }, width: 3, depth: 4, windows: [] },
      name,
    );
    expect(roomsOnFloor(kitchen.house, "g")).toHaveLength(2);
    expect(kinds(kitchen.house)).toEqual(["door", "door", "window"]);
    expect(() => parseHouse(JSON.parse(JSON.stringify(kitchen.house)))).not.toThrow();
    const shared = kitchen.house.apartment.walls?.filter((w) => w.roomIds.length === 2);
    expect(shared?.length).toBeGreaterThan(0);
  });

  it("starts next to the rooms that are there", () => {
    const hall = addWalkRoom(
      empty(),
      "g",
      firstEntry(empty(), "g"),
      { use: "hallway", name: name(1), width: 2, depth: 4, windows: [] },
      name,
    ).house;
    expect(firstEntry(hall, "g")).toEqual({ point: { x: 2, y: 2 }, facing: { x: 1, y: 0 } });
  });
});
