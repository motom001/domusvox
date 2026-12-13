import { describe, expect, it } from "vitest";
import type { Furniture, House } from "./model.ts";
import { furnitureChecks } from "./furniture-checks.ts";
import { checkResult } from "./plan-check.ts";

/** A box footprint facing south (+y): front edge last, from (x0,y0) to (x1,y1). */
const box = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x1, y: y0 },
  { x: x0, y: y0 },
  { x: x0, y: y1 },
  { x: x1, y: y1 },
];

const piece = (
  id: string,
  category: string,
  footprint: Furniture["footprint"],
  height: number,
  more: Partial<Furniture> = {},
): Furniture => ({
  id,
  roomId: more.roomId ?? "kitchen",
  category,
  footprint,
  height,
  ...more,
});

/** Made up: a kitchen 3 × 3 m on the ground floor, a room 4 × 3 m upstairs. */
const house = (furniture: Furniture[], more: Partial<House["apartment"]> = {}): House =>
  ({
    schema: "domusvox.house/0.1",
    building: {
      name: "Test",
      floors: [
        { id: "eg", name: "Ground floor", level: 0 },
        { id: "og", name: "Upper floor", level: 1 },
      ],
    },
    apartment: {
      rooms: [
        {
          id: "kitchen",
          floorId: "eg",
          name: "Kitchen",
          use: "kitchen",
          area: { x: 0, y: 0, width: 3, depth: 3 },
        },
        {
          id: "room",
          floorId: "og",
          name: "Room",
          use: "living",
          area: { x: 0, y: 0, width: 4, depth: 3 },
        },
      ],
      furniture,
      ...more,
    },
    household: { devices: [] },
  }) as unknown as House;

describe("pieces where they cannot be (#801)", () => {
  it("finds a television on the floor and a socket up high, not at the usual heights", () => {
    const found = furnitureChecks(
      house([
        piece("tv", "television", box(0.5, 0.0, 1.7, 0.1), 0.7, { roomId: "room" }),
        piece("tv-board", "television", box(2, 0.0, 3.2, 0.1), 0.7, {
          roomId: "room",
          elevation: 0.6,
        }),
        piece("socket-high", "socket", box(1, 0, 1.08, 0.02), 0.08, { elevation: 2 }),
        piece("socket", "socket", box(2, 0, 2.08, 0.02), 0.08),
        piece("alarm", "smokeAlarm", box(1.4, 1.4, 1.5, 1.5), 0.05, { elevation: 1 }),
      ]),
    );
    expect(found.map((f) => [f.code, f.pieceId, f.value])).toEqual([
      ["piece-height-unusual", "tv", 0],
      ["piece-height-unusual", "socket-high", 2],
      ["piece-height-unusual", "alarm", 1],
    ]);
  });

  it("finds a motorcycle upstairs outside every room: it floats", () => {
    const found = furnitureChecks(
      house([
        piece("bike", "motorcycle", box(5, 0.5, 7, 1.3), 1.1, { roomId: "room", elevation: 0 }),
      ]),
    );
    expect(found.map((f) => [f.code, f.pieceId])).toEqual([["piece-floating", "bike"]]);
  });

  it("finds a fridge whose door opens against the wall, and too little room in front of the kitchen", () => {
    // Facing south, its front 0.4 m from the south wall.
    const fridge = piece("fridge", "refrigerator", box(0, 1.95, 0.6, 2.6), 1.8);
    const found = furnitureChecks(house([fridge]));
    expect(found).toEqual([
      {
        code: "piece-door-blocked",
        floorId: "eg",
        pieceId: "fridge",
        roomId: "kitchen",
        value: 0.35,
        min: 0.6,
      },
    ]);
    // Turned round to face into the room: the door opens, but 1.2 m stay free only up to the wall.
    const counter = piece("counter", "counter", box(0, 0, 3, 0.6), 0.9);
    expect(furnitureChecks(house([counter])).map((f) => f.code)).toEqual([]);
    const table = piece("table", "table", box(0, 1.4, 3, 2.2), 0.75);
    expect(furnitureChecks(house([counter, table]))).toEqual([
      {
        code: "kitchen-front-narrow",
        floorId: "eg",
        pieceId: "counter",
        roomId: "kitchen",
        value: 0.75,
        min: 1.2,
      },
    ]);
  });

  it("shows in the plan check, and a door of one leaf wider than a leaf is made", () => {
    const h = house([piece("tv", "television", box(0.5, 0.0, 1.7, 0.1), 0.7, { roomId: "room" })], {
      openings: [
        {
          id: "wide",
          floorId: "eg",
          kind: "door",
          roomIds: ["kitchen"],
          start: { x: 0, y: 0.5 },
          end: { x: 0, y: 1.9 },
        },
        {
          id: "slide",
          floorId: "eg",
          kind: "door",
          leaf: "sliding",
          roomIds: ["kitchen"],
          start: { x: 3, y: 0.5 },
          end: { x: 3, y: 1.9 },
        },
      ],
    } as never);
    const open = checkResult(h).open.filter(
      (c) => c.code === "piece-height-unusual" || c.code === "door-wide-single",
    );
    expect(open.map((c) => [c.code, c.level, c.ids])).toEqual([
      ["piece-height-unusual", "unusual", ["tv", "room"]],
      ["door-wide-single", "unusual", ["wide"]],
    ]);
  });

  it("counts the corner of an L kitchen as part of the run, not as an obstacle", () => {
    // Along the north wall, and round the corner down the east wall.
    const north = piece("north", "counter", box(0, 0, 2.4, 0.6), 0.9);
    const corner = piece("corner", "counter", box(2.4, 0, 3, 0.6), 0.9);
    const east = {
      ...piece("east", "counter", [], 0.9),
      // Facing west: front edge last, at x = 2.4.
      footprint: [
        { x: 3, y: 0.6 },
        { x: 3, y: 2.4 },
        { x: 2.4, y: 2.4 },
        { x: 2.4, y: 0.6 },
      ],
    };
    const kitchen = house([north, corner, east]);
    expect(furnitureChecks(kitchen).filter((f) => f.code === "kitchen-front-narrow")).toEqual([]);
    // A table in front of both legs still counts.
    const table = piece("table", "table", box(0.5, 1.2, 1.5, 1.6), 0.75);
    expect(
      furnitureChecks(house([north, corner, east, table])).map((f) => [f.code, f.pieceId]),
    ).toEqual([
      ["kitchen-front-narrow", "north"],
      ["kitchen-front-narrow", "east"],
    ]);
  });

  it("finds a television or a cupboard in front of a window, not a low shelf under it", () => {
    const windows = {
      openings: [
        {
          id: "w",
          floorId: "og",
          kind: "window",
          roomIds: ["room"],
          start: { x: 1, y: 0 },
          end: { x: 3, y: 0 },
          sillHeight: 0.9,
          height: 1.3,
        },
      ],
    } as never;
    const tv = piece("tv", "television", box(1.5, 0.3, 2.5, 0.4), 0.7, {
      roomId: "room",
      elevation: 0.5,
    });
    const low = piece("low", "bookshelf", box(1, 0, 3, 0.35), 0.8, { roomId: "room" });
    const aside = piece("aside", "wardrobe", box(3.1, 0, 4, 0.6), 2, { roomId: "room" });
    const far = piece("far", "storage", box(1, 1.2, 3, 1.6), 2, { roomId: "room" });
    expect(
      furnitureChecks(house([tv, low, aside, far], windows)).map((f) => [
        f.code,
        f.pieceId,
        f.openingId,
      ]),
    ).toEqual([["piece-before-window", "tv", "w"]]);
  });

  it("finds the frame of a wall-hung toilet higher than the sill behind it", () => {
    const windows = {
      openings: [
        {
          id: "w",
          floorId: "og",
          kind: "window",
          roomIds: ["room"],
          start: { x: 1, y: 0 },
          end: { x: 2, y: 0 },
          sillHeight: 1.1,
          height: 0.8,
        },
      ],
    } as never;
    const high = piece("wc", "toilet", box(1.2, 0, 1.7, 0.74), 1.12, { roomId: "room" });
    const low = piece("wc", "toilet", box(1.2, 0, 1.7, 0.74), 1.0, { roomId: "room" });
    expect(furnitureChecks(house([high], windows)).map((f) => f.code)).toEqual([
      "toilet-frame-before-window",
    ]);
    expect(furnitureChecks(house([low], windows))).toEqual([]);
  });
});
