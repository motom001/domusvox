import { readFileSync } from "node:fs";
import { createDemoHouse } from "@domusvox/demo-house";
import {
  openingsOnFloor,
  roomOutline,
  roomsOnFloor,
  wallsOnFloor,
  type House,
  type Opening,
  type Wall,
} from "@domusvox/core";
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

  it("puts windows without a wall into the outside wall and closes the corners", () => {
    // A fictional hand-made plan like the ones from other apps: thin walls that stop short
    // of the corners, windows that name no wall (or one that is gone), the east wall
    // missing and the south wall seen twice.
    const demo = createDemoHouse();
    const floor = demo.building.floors[0];
    if (!floor) throw new Error("no floor");
    const floorId = floor.id;
    const wall = (id: string, x1: number, y1: number, x2: number, y2: number): Wall => ({
      id,
      floorId,
      roomIds: ["living"],
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness: 0.1,
      height: 2.5,
    });
    const window = (id: string, x1: number, y1: number, x2: number, y2: number): Opening => ({
      id,
      kind: "window",
      floorId,
      roomIds: ["living"],
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      width: Math.hypot(x2 - x1, y2 - y1),
    });
    const house: House = {
      ...demo,
      building: { ...demo.building, floors: [floor], site: { outline, sources: [] } },
      apartment: {
        rooms: [
          {
            id: "living",
            name: "Living",
            floorId,
            outline: [
              { x: 0.3, y: 0.3 },
              { x: 8.3, y: 0.3 },
              { x: 8.3, y: 4.3 },
              { x: 0.3, y: 4.3 },
            ],
            area: { x: 0.3, y: 0.3, width: 8, depth: 4 },
          },
        ],
        walls: [
          wall("north", 0.4, 0.3, 8.2, 0.3),
          wall("south", 8.2, 4.3, 0.4, 4.3),
          wall("south-again", 1, 4.32, 2.5, 4.32),
          wall("west", 0.3, 4.2, 0.3, 0.4),
          wall("inner", 6, 0.3, 6, 4.3),
        ],
        openings: [
          window("bay", 3.5, 4.3, 4.5, 4.3),
          { ...window("south-east", 6.5, 4.3, 7.5, 4.3), wallId: "gone" },
          window("north", 2, 0.3, 3, 0.3),
        ],
      },
      household: { devices: [] },
    };
    const { house: aligned, changes } = alignOuterWalls(house, floorId);
    expect(changes.openings).toBe(3);
    expect(changes.added).toBe(1);
    const opening = (id: string) => openingsOnFloor(aligned, floorId).find((o) => o.id === id);
    // The windows sit in the outside wall, half its thickness inside the outline.
    expect(opening("bay")?.start.y).toBeCloseTo(4.52, 3);
    expect(opening("south-east")?.start.y).toBeCloseTo(4.42, 3);
    expect(opening("north")?.start.y).toBeCloseTo(0.18, 3);
    const walls = wallsOnFloor(aligned, floorId);
    for (const o of openingsOnFloor(aligned, floorId)) {
      const under = walls.find((w) => w.id === o.wallId);
      expect(under, o.id).toBeDefined();
      expect(Math.min(under?.start.y ?? 0, under?.end.y ?? 0)).toBeCloseTo(o.start.y, 3);
    }
    // No second wall stays inside the room, and the corners meet.
    expect(walls.some((w) => w.start.y > 4.25 && w.start.y < 4.35)).toBe(false);
    const north = walls.find((w) => w.id === "north");
    const west = walls.find((w) => w.id === "west");
    expect(north?.start).toEqual({ x: 0.18, y: 0.18 });
    expect(west?.end).toEqual({ x: 0.18, y: 0.18 });
    // The inside wall reaches the moved outside walls.
    const inner = walls.find((w) => w.id === "inner");
    expect(inner?.start.y).toBeCloseTo(0.18, 3);
    expect(inner?.end.y).toBeCloseTo(4.42, 3);
    // The room follows the outline, including the east side where the wall was missing.
    const room = roomOutline(roomsOnFloor(aligned, floorId)[0] ?? house.apartment.rooms[0]!);
    expect(Math.min(...room.map((p) => p.x))).toBeCloseTo(0.18, 3);
    expect(Math.max(...room.map((p) => p.x))).toBeCloseTo(8.42, 3);
    expect(Math.max(...room.map((p) => p.y))).toBeCloseTo(4.52, 3);
  });
});
