import { describe, expect, it } from "vitest";
import { describeRooms, HOUSE_SCHEMA, roomTraits, sideOf, type House } from "./index.ts";

/** A made-up two-storey house; the street is to the south (plan y grows to the south). */
const room = (id: string, floorId: string, use: string, x: number) => ({
  id,
  floorId,
  name: id,
  use,
  area: { x, y: 0, width: 4, depth: 4 },
});
const window = (id: string, floorId: string, roomId: string, x: number, y: number) => ({
  id,
  kind: "window",
  floorId,
  roomIds: [roomId],
  start: { x, y },
  end: { x: x + 1, y },
});

const house = (facades?: unknown): House =>
  ({
    schema: HOUSE_SCHEMA,
    building: {
      name: "Test",
      floors: [
        { id: "ground", name: "Ground floor", level: 0 },
        { id: "upper", name: "Upper floor", level: 1 },
      ],
      ...(facades ? { site: { facades } } : {}),
    },
    apartment: {
      rooms: [
        room("kitchen", "ground", "kitchen", 0),
        room("hall", "ground", "hallway", 4),
        room("bed-front", "upper", "bedroom", 0),
        room("bed-back", "upper", "bedroom", 4),
        room("landing", "upper", "hallway", 8),
      ],
      openings: [
        window("w1", "ground", "kitchen", 1, 4),
        { ...window("d1", "ground", "hall", 5, 4), kind: "door" },
        window("w2", "upper", "bed-front", 0.5, 4),
        window("w3", "upper", "bed-front", 2.5, 4),
        window("w4", "upper", "bed-back", 5, 0),
      ],
    },
    household: { devices: [] },
  }) as unknown as House;

describe("rooms in everyday words (#62)", () => {
  it("knows windows, the side they face and doors to the outside", () => {
    const traits = roomTraits(house());
    expect(traits.find((r) => r.roomId === "bed-front")).toMatchObject({
      windows: 2,
      side: "S",
      outsideDoor: false,
    });
    expect(traits.find((r) => r.roomId === "bed-back")?.side).toBe("N");
    expect(traits.find((r) => r.roomId === "hall")).toMatchObject({
      windows: 0,
      outsideDoor: true,
    });
  });

  it("names the street and the back once the street side is known", () => {
    const withStreet = house([{ index: 0, facing: "S", length: 12, kind: "street" }]);
    expect(sideOf(withStreet, 180)).toBe("street");
    expect(sideOf(withStreet, 0)).toBe("back");
    expect(sideOf(withStreet, 90)).toBe("E");
    expect(sideOf(house(), 180)).toBe("S");
  });

  it("calls the back the garden side when the house has a garden", () => {
    const withGarden = house([{ index: 0, facing: "S", length: 12, kind: "street" }]);
    const site = withGarden.building.site;
    if (!site) throw new Error("site missing");
    const garden: House = {
      ...withGarden,
      building: {
        ...withGarden.building,
        site: { ...site, outdoor: [{ id: "garden", kind: "garden", use: "private" }] },
      },
    };
    expect(sideOf(garden, 0)).toBe("garden");
    expect(sideOf(garden, 180)).toBe("street");
  });

  it("says no more than needed to tell a room apart", () => {
    const words = describeRooms(house());
    const clues = (id: string) => words.find((w) => w.roomId === id)?.clues;
    // The only kitchen is simply the kitchen.
    expect(clues("kitchen")).toEqual([]);
    // Two hallways: downstairs and upstairs.
    expect(clues("hall")).toEqual(["floor"]);
    expect(clues("landing")).toEqual(["floor"]);
    // Two bedrooms on the same floor: told apart by the side they face.
    expect(clues("bed-front")).toEqual(["side"]);
    expect(words.every((w) => w.unique)).toBe(true);
  });

  it("admits when two rooms cannot be told apart", () => {
    const twins = house();
    const rooms = [
      ...twins.apartment.rooms,
      room("bed-twin", "upper", "bedroom", 12),
    ] as typeof twins.apartment.rooms;
    const openings = [
      ...(twins.apartment.openings ?? []),
      window("w5", "upper", "bed-twin", 13, 0),
    ] as NonNullable<typeof twins.apartment.openings>;
    const words = describeRooms({ ...twins, apartment: { ...twins.apartment, rooms, openings } });
    expect(words.find((w) => w.roomId === "bed-twin")?.unique).toBe(false);
    expect(words.find((w) => w.roomId === "bed-front")?.unique).toBe(true);
  });
});
