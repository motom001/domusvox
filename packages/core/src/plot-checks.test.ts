import { describe, expect, it } from "vitest";
import { HOUSE_SCHEMA, type House, type Room, type RoomUse } from "./model.ts";
import { planHints } from "./plan-rules.ts";
import { plotChecks, sharedEdge } from "./plot-checks.ts";

const area = (
  id: string,
  use: RoomUse,
  x: number,
  y: number,
  width: number,
  depth: number,
): Room => ({
  id,
  floorId: "plot",
  name: id,
  use,
  area: { x, y, width, depth },
});

/**
 * A house 6 × 6 m at 2/2 with its door in the south wall; in front a path to
 * the street, beside it a lawn; behind the house a bed and behind the bed a
 * lawn that only the bed touches.
 */
function house(extra: Room[] = []): House {
  return {
    schema: HOUSE_SCHEMA,
    building: {
      name: "Test",
      floors: [
        { id: "eg", level: 0, name: "EG" },
        { id: "plot", level: 0, kind: "plot", name: "Grundstück" },
      ],
    },
    apartment: {
      rooms: [
        {
          id: "hall",
          floorId: "eg",
          name: "Diele",
          use: "hallway",
          area: { x: 2, y: 2, width: 6, depth: 6 },
        },
        area("path", "path", 4, 8, 1.2, 4),
        area("lawn", "garden", 5.2, 8, 4.8, 4),
        area("bed", "planting", 0, 0, 10, 2),
        ...extra,
      ],
      walls: [],
      openings: [
        {
          id: "door",
          floorId: "eg",
          kind: "door",
          roomIds: ["hall"],
          start: { x: 4.2, y: 8 },
          end: { x: 5.1, y: 8 },
        },
      ],
      furniture: [],
    },
    household: { devices: [] },
  };
}

describe("plot checks", () => {
  it("measures the edge two areas share", () => {
    const a = [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 2 },
      { x: 0, y: 2 },
    ];
    const b = [
      { x: 2, y: 1 },
      { x: 4, y: 1 },
      { x: 4, y: 5 },
      { x: 2, y: 5 },
    ];
    expect(sharedEdge(a, b)).toBeCloseTo(1);
  });

  it("finds nothing when paths and lawn reach everything", () => {
    expect(plotChecks(house(), "plot")).toEqual([]);
  });

  it("finds a lawn behind a bed of shrubs, and the bench on it", () => {
    const h = house([area("back-lawn", "garden", 0, -4, 10, 4)]);
    const withBench: House = {
      ...h,
      apartment: {
        ...h.apartment,
        furniture: [
          {
            id: "bench",
            roomId: "back-lawn",
            category: "bench",
            footprint: [
              { x: 4, y: -3 },
              { x: 5.5, y: -3 },
              { x: 5.5, y: -2.5 },
              { x: 4, y: -2.5 },
            ],
            height: 0.8,
          },
        ],
      },
    };
    expect(plotChecks(withBench, "plot")).toEqual([
      { code: "plot-area-unreachable", floorId: "plot", id: "back-lawn" },
      { code: "plot-piece-unreachable", floorId: "plot", id: "bench" },
    ]);
    // In the plan check as errors, and none of the house rules on the plot.
    const hints = planHints(withBench).filter((h) => h.floorId === "plot");
    expect(hints.map((h) => `${h.level} ${h.code} ${h.ids.join(",")}`)).toEqual([
      "error plot-area-unreachable back-lawn",
      "error plot-piece-unreachable bench",
    ]);
  });

  it("reaches the back lawn once a side path joins it", () => {
    const h = house([
      area("back-lawn", "garden", 0, -4, 10, 4),
      area("side", "path", 10, -4, 1, 16),
    ]);
    expect(plotChecks(h, "plot")).toEqual([]);
  });
});
