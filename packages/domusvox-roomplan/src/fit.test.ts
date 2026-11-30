import { readFileSync } from "node:fs";
import { createDemoHouse } from "@domusvox/demo-house";
import { roomsOnFloor, type House, type Point } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { addScan } from "./house.ts";
import { fitToOutline, floorInput, houseTarget, insideOutline, transformFloor } from "./fit.ts";
import { rotate, toSegment } from "./geometry.ts";
import { importRoomPlan } from "./index.ts";

// A fictional flat (8 m x 4 m, two windows on one long side) and a fictional
// building around it, 8.7 m x 4.7 m, turned by 30 degrees.
const scan = importRoomPlan(
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed test file
  new Uint8Array(readFileSync(new URL("../fixtures/open-plan.glb", import.meta.url))),
);
const turn = (p: Point) => {
  const r = rotate(p, Math.PI / 6);
  return { x: r.x + 20, y: r.y + 10 };
};
const outline = [
  { x: 0, y: 0 },
  { x: 8.7, y: 0 },
  { x: 8.7, y: 4.7 },
  { x: 0, y: 4.7 },
].map(turn);

function houseWith(windowsOnSide2: boolean): House {
  const demo = createDemoHouse();
  const floor = demo.building.floors[0];
  if (!floor) throw new Error("no floor");
  const empty: House = {
    ...demo,
    building: {
      ...demo.building,
      floors: [floor],
      site: {
        outline,
        sources: [],
        // The person counted the windows of this floor on two sides.
        facades: [
          {
            index: 0,
            facing: "N",
            length: 8.7,
            kind: "street",
            openings: windowsOnSide2
              ? []
              : [
                  { kind: "window", level: floor.level, position: 2, width: 1.2 },
                  { kind: "window", level: floor.level, position: 6, width: 1.2 },
                ],
          },
          {
            index: 2,
            facing: "S",
            length: 8.7,
            kind: "other",
            openings: windowsOnSide2
              ? [
                  { kind: "window", level: floor.level, position: 2, width: 1.2 },
                  { kind: "window", level: floor.level, position: 6, width: 1.2 },
                ]
              : [],
          },
        ],
      },
    },
    apartment: { rooms: [], walls: [], openings: [] },
    household: { devices: [] },
  };
  return addScan(empty, scan, { floorId: floor.id });
}

describe("fitToOutline", () => {
  for (const side of [0, 2]) {
    it(`turns the rooms onto the building and puts the windows on the side that has them (side ${side})`, () => {
      const house = houseWith(side === 2);
      const floorId = house.building.floors[0]?.id ?? "";
      const target = houseTarget(house, floorId);
      if (!target) throw new Error("no target");
      const [best] = fitToOutline(floorInput(house, floorId), target);
      if (!best) throw new Error("no fit");
      const fitted = transformFloor(house, floorId, best.transform);
      expect(insideOutline(fitted, floorId)).toBe(true);
      const [a, b] = side === 2 ? [outline[2], outline[3]] : [outline[0], outline[1]];
      if (!a || !b) throw new Error("no side");
      const windows = floorInput(fitted, floorId).windows;
      expect(windows.length).toBeGreaterThan(0);
      for (const w of windows) expect(toSegment(w, a, b).distance).toBeLessThan(0.6);
      // The rooms keep their size.
      expect(roomsOnFloor(fitted, floorId).length).toBe(roomsOnFloor(house, floorId).length);
    });
  }

  it("offers all four turns, best first", () => {
    const house = houseWith(true);
    const floorId = house.building.floors[0]?.id ?? "";
    const target = houseTarget(house, floorId);
    if (!target) throw new Error("no target");
    const fits = fitToOutline(floorInput(house, floorId), target);
    expect(fits.map((f) => f.turn).sort()).toEqual([0, 1, 2, 3]);
    expect(fits.map((f) => f.score)).toEqual([...fits.map((f) => f.score)].sort((x, y) => x - y));
  });
});
