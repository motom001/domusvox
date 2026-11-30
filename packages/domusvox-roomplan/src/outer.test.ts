import { readFileSync } from "node:fs";
import { createDemoHouse } from "@domusvox/demo-house";
import { roomOutline, roomsOnFloor, wallsOnFloor, type House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { polygonArea } from "./geometry.ts";
import { addScan } from "./house.ts";
import { importRoomPlan } from "./index.ts";
import { alignOuterWalls, describeOuterWalls } from "./outer.ts";

// The fictional open-plan flat (8 m x 4 m, wall centre lines) placed 30 cm inside a
// fictional building 8.6 m x 4.6 m with a bay of 10 cm and 2 m width on its south side.
const scan = importRoomPlan(
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed test file
  new Uint8Array(readFileSync(new URL("../fixtures/open-plan.glb", import.meta.url))),
);
const outline = [
  { x: 0, y: 0 },
  { x: 8.6, y: 0 },
  { x: 8.6, y: 4.6 },
  { x: 5, y: 4.6 },
  { x: 5, y: 4.7 },
  { x: 3, y: 4.7 },
  { x: 3, y: 4.6 },
  { x: 0, y: 4.6 },
];

function flat(): { house: House; floorId: string } {
  const demo = createDemoHouse();
  const floor = demo.building.floors[0];
  if (!floor) throw new Error("no floor");
  const empty: House = {
    ...demo,
    building: { ...demo.building, floors: [floor], site: { outline, sources: [] } },
    apartment: { rooms: [], walls: [], openings: [] },
    household: { devices: [] },
  };
  return {
    house: addScan(empty, scan, { floorId: floor.id, at: { x: 0.3, y: 0.3 } }),
    floorId: floor.id,
  };
}

const totalArea = (house: House, floorId: string) =>
  roomsOnFloor(house, floorId).reduce((sum, r) => sum + polygonArea(roomOutline(r)), 0);

describe("alignOuterWalls", () => {
  it("moves the outside walls onto the outline, with a step for the bay and the windows along", () => {
    const { house, floorId } = flat();
    const { house: aligned, changes } = alignOuterWalls(house, floorId);
    expect(changes).toMatchObject({ moved: 4, steps: 2, added: 0 });
    expect(changes.openings).toBeGreaterThanOrEqual(3);
    expect(changes.largest).toBeCloseTo(0.22, 2);
    // Walls now run 18 cm inside the outline (half an outside wall); the bay is followed.
    const xs = wallsOnFloor(aligned, floorId).flatMap((w) => [w.start.x, w.end.x]);
    expect(Math.min(...xs)).toBeCloseTo(0.18, 2);
    const ys = wallsOnFloor(aligned, floorId).flatMap((w) => [w.start.y, w.end.y]);
    expect(Math.max(...ys)).toBeCloseTo(4.52, 2);
    // The rooms grow with their walls, and every window sits on a wall again.
    expect(totalArea(aligned, floorId)).toBeGreaterThan(totalArea(house, floorId) + 1);
    const walls = wallsOnFloor(aligned, floorId);
    for (const o of aligned.apartment.openings ?? []) {
      expect(walls.some((w) => w.id === o.wallId)).toBe(true);
    }
    expect(describeOuterWalls(changes, "de")[0]).toBe(
      "4 Außenwände rücken auf den Hausumriss, um bis zu 22 cm.",
    );
  });

  it("adds a missing piece of outside wall next to a room", () => {
    const { house, floorId } = flat();
    // The scan missed the east wall.
    const east = wallsOnFloor(house, floorId).find((w) => w.start.x > 8 && w.end.x > 8);
    if (!east) throw new Error("no east wall");
    const without: House = {
      ...house,
      apartment: {
        ...house.apartment,
        walls: (house.apartment.walls ?? []).filter((w) => w.id !== east.id),
      },
    };
    const { changes } = alignOuterWalls(without, floorId);
    expect(changes.added).toBe(1);
    // From wall to wall: the outline side less half an outside wall at each end.
    expect(changes.addedLength).toBeCloseTo(4.24, 2);
    expect(describeOuterWalls(changes, "en")).toContain(
      "One missing piece of outside wall added (4.2 m).",
    );
  });

  it("leaves a floor alone when there is no outline", () => {
    const { house, floorId } = flat();
    const building = { ...house.building };
    delete building.site;
    expect(alignOuterWalls({ ...house, building }, floorId).changes.moved).toBe(0);
  });
});
