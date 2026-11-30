import { parseHouse, type House } from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import {
  addRoomNextTo,
  addScannedRoom,
  joinSharedParts,
  moveRoom,
  placeNextTo,
  snapOffset,
  snapRoom,
  type ScanOpening,
  type ScanRoom,
} from "./index.ts";

/** A fictional rectangular room scan; walls run clockwise from the top left corner. */
function rectangle(width: number, depth: number, doors: ScanOpening[] = []): ScanRoom {
  const c = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: depth },
    { x: 0, y: depth },
  ];
  return {
    id: "room",
    outline: c,
    outlineClosed: true,
    area: width * depth,
    height: 2.5,
    walls: c.map((start, i) => ({
      id: `wall-${i}`,
      start,
      end: c[(i + 1) % 4]!,
      thickness: 0,
      height: 2.5,
    })),
    openings: doors,
    objects: [],
  };
}

const door = (wallId: string, start: [number, number], end: [number, number]): ScanOpening => ({
  id: "door-0",
  kind: "door",
  wallId,
  start: { x: start[0], y: start[1] },
  end: { x: end[0], y: end[1] },
  width: 0.9,
  height: 2,
  sillHeight: 0,
});

// A 4 m x 2 m hallway with a door in its lower wall, and a 3 m x 3 m kitchen
// with a door in its upper wall: the same door, seen from both rooms.
const hallway = rectangle(4, 2, [door("wall-2", [1.9, 2], [1, 2])]);
const kitchen = rectangle(3, 3, [door("wall-0", [1, 0], [1.9, 0])]);

function withHallway(): House {
  return addScannedRoom(createDemoHouse(), hallway, {
    floorId: "ground-floor",
    roomId: "hall",
    name: { en: "Hall", de: "Flur" },
    at: { x: 0, y: 20 },
  });
}

const ours = (house: House) => ({
  walls: (house.apartment.walls ?? []).filter(
    (w) => w.id.startsWith("hall-") || w.id.startsWith("cook-"),
  ),
  openings: (house.apartment.openings ?? []).filter(
    (o) => o.id.startsWith("hall-") || o.id.startsWith("cook-"),
  ),
});

describe("placeNextTo", () => {
  it("places a scan against each side of its neighbour", () => {
    const house = withHallway();
    const at = (side: "left" | "right" | "above" | "below", align?: "centre" | "end") =>
      placeNextTo(house, kitchen, { neighbourId: "hall", side, ...(align ? { align } : {}) }).at;
    expect(at("below")).toEqual({ x: 0, y: 22 });
    expect(at("above", "end")).toEqual({ x: 1, y: 17 });
    expect(at("right")).toEqual({ x: 4, y: 20 });
    expect(at("left", "centre")).toEqual({ x: -3, y: 19.5 });
  });

  it("uses the size after turning", () => {
    const wide = rectangle(5, 2);
    expect(
      placeNextTo(withHallway(), wide, { neighbourId: "hall", side: "left", quarterTurns: 1 }).at,
    ).toEqual({ x: -2, y: 20 });
  });

  it("names a missing neighbour", () => {
    expect(() =>
      placeNextTo(withHallway(), kitchen, { neighbourId: "attic", side: "left" }),
    ).toThrow(/attic/);
  });
});

describe("snapping", () => {
  it("moves a room onto the nearest neighbouring edges, within the tolerance", () => {
    const house = addScannedRoom(withHallway(), kitchen, {
      floorId: "ground-floor",
      roomId: "cook",
      name: "Kitchen",
      at: { x: 0.08, y: 22.15 },
    });
    expect(snapOffset(house, "cook")).toEqual({ x: -0.08, y: -0.15 });
    // 15 cm is too far for a 10 cm tolerance, and then the left edges no longer meet either.
    expect(snapOffset(house, "cook", 0.1)).toEqual({ x: 0, y: 0 });
    const snapped = snapRoom(house, "cook");
    expect(snapped.apartment.rooms.find((r) => r.id === "cook")?.area).toEqual({
      x: 0,
      y: 22,
      width: 3,
      depth: 3,
    });
  });

  it("moves the room's own walls, openings and placed devices, not shared walls", () => {
    let house = withHallway();
    house = {
      ...house,
      household: {
        ...house.household,
        devices: [
          ...house.household.devices,
          {
            id: "hall-lamp",
            roomId: "hall",
            kind: "light",
            name: "Lamp",
            position: { x: 2, y: 21 },
          },
        ],
      },
    };
    const moved = moveRoom(house, "hall", { x: 1, y: -0.5 });
    expect(moved.household.devices.find((d) => d.id === "hall-lamp")?.position).toEqual({
      x: 3,
      y: 20.5,
    });
    expect(ours(moved).openings[0]?.start).toEqual({ x: 2.9, y: 21.5 });
    expect(moved.apartment.rooms.find((r) => r.id === "hall")?.outline?.[0]).toEqual({
      x: 1,
      y: 19.5,
    });
  });
});

describe("joinSharedParts and addRoomNextTo", () => {
  it("keeps a wall between two rooms once, and one door that connects both", () => {
    const house = addRoomNextTo(withHallway(), kitchen, {
      floorId: "ground-floor",
      roomId: "cook",
      name: { en: "Kitchen", de: "Küche" },
      neighbourId: "hall",
      side: "below",
    });
    const { walls, openings } = ours(house);
    expect(walls).toHaveLength(7);
    expect(walls.find((w) => w.roomIds.length === 2)).toMatchObject({
      id: "hall-wall-2",
      roomIds: ["hall", "cook"],
    });
    expect(openings).toHaveLength(1);
    expect(openings[0]).toMatchObject({ wallId: "hall-wall-2", roomIds: ["hall", "cook"] });
    expect(() => parseHouse(JSON.parse(JSON.stringify(house)))).not.toThrow();
  });

  it("snaps a slightly misplaced scan before joining", () => {
    const misplaced = addScannedRoom(withHallway(), kitchen, {
      floorId: "ground-floor",
      roomId: "cook",
      name: "Kitchen",
      at: { x: 0.1, y: 22.1 },
    });
    const joined = joinSharedParts(snapRoom(misplaced, "cook"), "ground-floor");
    expect(ours(joined).walls).toHaveLength(7);
    expect(ours(joined).openings).toHaveLength(1);
  });

  it("leaves rooms that do not touch apart", () => {
    const apart = addScannedRoom(withHallway(), kitchen, {
      floorId: "ground-floor",
      roomId: "cook",
      name: "Kitchen",
      at: { x: 10, y: 20 },
    });
    const joined = joinSharedParts(apart, "ground-floor");
    expect(ours(joined).walls).toHaveLength(8);
    expect(ours(joined).openings).toHaveLength(2);
  });
});
