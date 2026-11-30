import { createDemoHouse } from "@domusvox/demo-house";
import type { House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { addOpening } from "./openings.ts";

// Two fictional rooms drawn as rectangles: a living room 5 m x 4 m and a
// kitchen 3 m x 4 m east of it.
function drawn(): { house: House; floorId: string } {
  const demo = createDemoHouse();
  const floor = demo.building.floors[0];
  if (!floor) throw new Error("no floor");
  const room = (id: string, x: number, width: number) => ({
    id,
    floorId: floor.id,
    name: id,
    area: { x, y: 0, width, depth: 4 },
  });
  return {
    house: {
      ...demo,
      apartment: { rooms: [room("living", 0, 5), room("kitchen", 5, 3)], walls: [], openings: [] },
      household: { devices: [] },
    },
    floorId: floor.id,
  };
}

describe("addOpening", () => {
  it("puts a window on the named side, centred or from the corner", () => {
    const { house } = drawn();
    const centred = addOpening(house, "living", { kind: "window", side: "south", width: 1.2 });
    if (!("opening" in centred)) throw new Error(centred.problem);
    expect(centred.opening).toMatchObject({
      kind: "window",
      roomIds: ["living"],
      start: { x: 1.9, y: 4 },
      end: { x: 3.1, y: 4 },
      sillHeight: 0.9,
    });
    const placed = addOpening(centred.house, "living", {
      kind: "window",
      side: "west",
      width: 1,
      offset: 0.5,
    });
    if (!("opening" in placed)) throw new Error(placed.problem);
    expect(placed.opening).toMatchObject({
      id: "living-window-2",
      start: { x: 0, y: 0.5 },
      end: { x: 0, y: 1.5 },
    });
    expect(placed.house.apartment.openings).toHaveLength(2);
  });

  it("gives a door between two rooms to both", () => {
    const { house } = drawn();
    const door = addOpening(house, "living", { kind: "door", side: "east", width: 0.9 });
    if (!("opening" in door)) throw new Error(door.problem);
    expect(door.opening.roomIds).toEqual(["living", "kitchen"]);
    expect(door.opening.start.x).toBe(5);
    expect(door.opening).toMatchObject({ height: 2.01, sillHeight: 0 });
  });

  it("says when the opening does not fit", () => {
    const { house } = drawn();
    expect(addOpening(house, "kitchen", { kind: "window", side: "east", width: 4 })).toEqual({
      problem: "too-wide",
    });
    expect(addOpening(house, "nowhere", { kind: "door", side: "east", width: 1 })).toEqual({
      problem: "no-room",
    });
  });
});
