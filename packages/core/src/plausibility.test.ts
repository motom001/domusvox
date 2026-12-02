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
    expect(findings.map((f) => f.code)).toEqual([
      "rooms-much-smaller",
      "side-not-filled",
      "side-not-filled",
      "fewer-windows",
    ]);
    // The north side is 9 m long, the room covers 6 m of it; the west side 5 m of 12 m.
    expect(findings[1]).toMatchObject({ facing: "N", rooms: 6, house: 9 });
    expect(findings[2]).toMatchObject({ facing: "W", rooms: 5, house: 12 });
    expect(findings[3]).toMatchObject({ rooms: 2, house: 4 });
  });

  it("notices rooms that cannot fit", () => {
    const findings = checkPlausibility(house([room("hall", 0, 0, 16, 8)], 4));
    expect(findings.map((f) => f.code)).toEqual([
      "rooms-larger-than-floor",
      "room-longer-than-house",
      "room-outside",
      // The hall covers only 8 m of the 12 m west side.
      "side-not-filled",
    ]);
    expect(findings[1]?.roomId).toBe("hall");
    // 7 m beyond the east side of the 9 m wide house.
    expect(findings[2]).toMatchObject({ roomId: "hall", rooms: 7, facing: "E" });
  });

  it("says on which side a room sticks out, and keeps quiet about a room built out on purpose", () => {
    const out = (r: Room) =>
      checkPlausibility(house([r], 4)).filter((f) => f.code === "room-outside");
    // 0.8 m beyond the south side (plan y runs south).
    expect(out(room("bay", 2, 9, 4, 3.8))).toEqual([
      { code: "room-outside", floorId: "ground", roomId: "bay", rooms: 0.8, house: 0, facing: "S" },
    ]);
    expect(out({ ...room("bay", 2, 9, 4, 3.8), overhang: true })).toEqual([]);
  });

  it("takes rooms that fill the floor exactly, or a little more, as fitting", () => {
    // One room drawn on the outline itself, as openPlan3D draws along the outer walls.
    const exact = checkPlausibility(house([room("all", 0, 0, 9, 12)], 4));
    expect(exact.map((f) => f.code)).not.toContain("rooms-larger-than-floor");
    const slightly = checkPlausibility(house([room("all", -0.1, -0.1, 9.1, 12.1)], 4));
    expect(slightly.map((f) => f.code)).not.toContain("rooms-larger-than-floor");
  });

  it("says nothing without a site", () => {
    const h = house([room("a", 0, 0, 1, 1)]);
    const { name, floors } = h.building;
    expect(checkPlausibility({ ...h, building: { name, floors } })).toEqual([]);
  });

  it("names the side whose rooms leave a gap, also within the apartment's part", () => {
    // Two rooms on the north side leave 3 m of it empty: a room may be missing there.
    const rooms = [room("a", 0, 0, 3, 12), room("b", 6, 0, 3, 12)];
    const all = checkPlausibility(house(rooms, 4));
    expect(all.filter((f) => f.code === "side-not-filled")).toEqual([
      { code: "side-not-filled", floorId: "ground", rooms: 6, house: 9, facing: "N" },
      { code: "side-not-filled", floorId: "ground", rooms: 6, house: 9, facing: "S" },
    ]);
    // Only the northern half is the apartment: its cut through the house is not a side.
    const half: House = {
      ...house([room("a", 0, 0, 9, 6)], 4),
      apartment: {
        ...house([room("a", 0, 0, 9, 6)], 4).apartment,
        extent: { start: "N", from: 0, to: 6 },
      },
    };
    expect(checkPlausibility(half).filter((f) => f.code === "side-not-filled")).toEqual([]);
  });

  it("notices a room a little outside only beyond half a metre", () => {
    const rooms = [room("a", 0, 0, 9.3, 12), room("b", 0, 0, 1, 1)];
    expect(checkPlausibility(house(rooms, 4)).some((f) => f.code === "room-outside")).toBe(false);
  });
});
