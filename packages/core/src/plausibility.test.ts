import { describe, expect, it } from "vitest";
import { spreadOpenings } from "./facade.ts";
import { HOUSE_SCHEMA, type House, type Room } from "./model.ts";
import { checkPlausibility } from "./plausibility.ts";

// 9 x 12 m house, ground floor only, 4 windows on the north side.
const outline = [
  { x: 0, y: 0 },
  { x: 9, y: 0 },
  { x: 9, y: 12 },
  { x: 0, y: 12 },
];
const room = (id: string, x: number, y: number, width: number, depth: number): Room => ({
  id,
  floorId: "ground",
  name: id,
  area: { x, y, width, depth },
});
const house = (rooms: Room[], windows = 0): House => ({
  schema: HOUSE_SCHEMA,
  building: {
    name: "House",
    floors: [{ id: "ground", name: "Ground floor", level: 0 }],
    site: {
      outline,
      sources: [],
      facades: [
        {
          index: 0,
          facing: "N",
          length: 9,
          kind: "street",
          openings: spreadOpenings(9, 4, "window", 0),
        },
        { index: 1, facing: "E", length: 12, kind: "other" },
        { index: 2, facing: "S", length: 9, kind: "other" },
        { index: 3, facing: "W", length: 12, kind: "other" },
      ],
    },
  },
  apartment: {
    rooms,
    openings: Array.from({ length: windows }, (_, i) => ({
      id: `w${String(i)}`,
      floorId: "ground",
      kind: "window" as const,
      roomIds: [rooms[0]?.id ?? ""],
      start: { x: i, y: 0 },
      end: { x: i + 1, y: 0 },
    })),
  },
  household: { devices: [] },
});

describe("rooms against the outside of the house", () => {
  it("is quiet when the rooms fit", () => {
    const rooms = [
      room("a", 0, 0, 4, 5.5),
      room("b", 4.2, 0, 4.3, 5.5),
      room("c", 0, 5.7, 8.5, 5.8),
    ];
    expect(checkPlausibility(house(rooms, 4))).toEqual([]);
  });

  it("notices missing rooms and missing windows", () => {
    const findings = checkPlausibility(house([room("a", 0, 0, 6, 5)], 2));
    expect(findings.map((f) => f.code)).toEqual(["rooms-much-smaller", "fewer-windows"]);
    expect(findings[1]).toMatchObject({ rooms: 2, house: 4 });
  });

  it("notices rooms that cannot fit", () => {
    const findings = checkPlausibility(house([room("hall", 0, 0, 16, 8)], 4));
    expect(findings.map((f) => f.code)).toEqual([
      "rooms-larger-than-floor",
      "room-longer-than-house",
    ]);
    expect(findings[1]?.roomId).toBe("hall");
  });

  it("says nothing without a site", () => {
    const h = house([room("a", 0, 0, 1, 1)]);
    const { name, floors } = h.building;
    expect(checkPlausibility({ ...h, building: { name, floors } })).toEqual([]);
  });
});
