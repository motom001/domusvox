import { describe, expect, it } from "vitest";
import { HOUSE_SCHEMA, type House, type Stair } from "./model.ts";
import { stairLandingProblems } from "./stair-landing.ts";

/** A made-up hallway 4 m by 3 m on two floors, walls all round, with one stair. */
function hallway(stair: Stair): House {
  const corners = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
    { x: 0, y: 3 },
  ];
  const walls = ["ground", "upper"].flatMap((floorId) =>
    corners.map((start, i) => ({
      id: `${floorId}-${String(i)}`,
      floorId,
      start,
      end: corners[(i + 1) % 4] ?? start,
      roomIds: [],
      thickness: 0.2,
    })),
  );
  return {
    schema: HOUSE_SCHEMA,
    building: {
      name: { en: "Made up" },
      floors: [
        { id: "ground", name: { en: "Ground" }, level: 0 },
        { id: "upper", name: { en: "Upper" }, level: 1 },
      ],
      stairs: [stair],
    },
    apartment: { rooms: [], walls },
    household: { devices: [] },
  };
}

describe("free space at the foot and head of a stair (#796)", () => {
  it("finds a stair that starts and ends right at a wall", () => {
    const tight: Stair = {
      id: "s",
      floorId: "ground",
      toFloorId: "upper",
      foot: { x: 0.2, y: 1.5 },
      head: { x: 3.8, y: 1.5 },
      run: 3.6,
      width: 1,
    };
    expect(stairLandingProblems(hallway(tight)).map((p) => p.end)).toEqual(["foot", "head"]);
  });

  it("passes one with a metre free at both ends", () => {
    const roomy: Stair = {
      id: "s",
      floorId: "ground",
      toFloorId: "upper",
      foot: { x: 1.1, y: 1.5 },
      head: { x: 2.9, y: 1.5 },
      run: 1.8,
      width: 1,
    };
    expect(stairLandingProblems(hallway(roomy))).toEqual([]);
  });
});
