import { describe, expect, it } from "vitest";
import { HOUSE_SCHEMA, type House, type Opening, type Room, type Wall } from "./model.ts";
import {
  addOpeningToWall,
  addRoom,
  moveRoom,
  moveRoomSide,
  setRoomSize,
  typicalRoomRect,
  shiftOntoPlan,
  cornerAngles,
  squareCorner,
  squareFloor,
  openingSwing,
  divideRoom,
  closeGaps,
  clearWidth,
  closedAreas,
  removeRoom,
  wallGaps,
  roomsFromWalls,
  signedArea,
  addWall,
  deleteOpening,
  openingPlace,
  placeOpeningInWall,
  deleteWall,
  moveCorner,
  moveWall,
  record,
  redo,
  setOpeningProperties,
  setWallLength,
  setWallProperties,
  snapPoint,
  splitWall,
  startHistory,
  undo,
  wallCorners,
  wallLength,
  wallsFromOutline,
  fitOuterWalls,
  outerWallsOff,
  wallsFromRooms,
} from "./plan-edit.ts";
import { parseHouse } from "./validate.ts";

const wall = (id: string, x1: number, y1: number, x2: number, y2: number): Wall => ({
  id,
  floorId: "eg",
  roomIds: [],
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
  thickness: 0.2,
});

/** A 5 m × 4 m box with a window in the north wall, 1 m to 2 m from its start. */
function box(): House {
  const window: Opening = {
    id: "win",
    floorId: "eg",
    kind: "window",
    wallId: "n",
    roomIds: [],
    start: { x: 1, y: 0 },
    end: { x: 2, y: 0 },
  };
  return {
    schema: HOUSE_SCHEMA,
    building: { name: "Example", floors: [{ id: "eg", level: 0, name: "Ground floor" }] },
    apartment: {
      rooms: [],
      walls: [
        wall("n", 0, 0, 5, 0),
        wall("e", 5, 0, 5, 4),
        wall("s", 5, 4, 0, 4),
        wall("w", 0, 4, 0, 0),
      ],
      openings: [window],
    },
    household: { devices: [] },
  };
}

const find = (house: House, id: string) => house.apartment.walls?.find((w) => w.id === id);
const opening = (house: House) => house.apartment.openings?.find((o) => o.id === "win");

describe("snapping", () => {
  it("snaps to a wall corner first", () => {
    const snap = snapPoint(box(), "eg", { x: 4.9, y: 0.1 });
    expect(snap).toMatchObject({ kind: "corner", point: { x: 5, y: 0 } });
  });

  it("snaps onto a wall between its corners", () => {
    const snap = snapPoint(box(), "eg", { x: 2.5, y: 3.85 });
    expect(snap).toMatchObject({ kind: "wall", wallId: "s", point: { x: 2.5, y: 4 } });
  });

  it("snaps to the house outline when no wall is near", () => {
    const outline = [
      { x: -1, y: -1 },
      { x: 9, y: -1 },
      { x: 9, y: 8 },
      { x: -1, y: 8 },
    ];
    expect(snapPoint(box(), "eg", { x: 8.9, y: 7.8 }, { outline })).toMatchObject({
      kind: "outline-corner",
      point: { x: 9, y: 8 },
    });
    expect(snapPoint(box(), "eg", { x: 7, y: 7.9 }, { outline })).toMatchObject({
      kind: "outline",
      point: { x: 7, y: 8 },
    });
  });

  it("lines up with the start of the wall being drawn", () => {
    const snap = snapPoint(box(), "eg", { x: 2.5, y: 2.1 }, { from: { x: 1, y: 2 } });
    expect(snap).toMatchObject({ kind: "straight", point: { x: 2.5, y: 2 } });
  });

  it("leaves a point alone when nothing is near", () => {
    expect(snapPoint(box(), "eg", { x: 2.5, y: 2 }).kind).toBe("none");
  });
});

describe("walls", () => {
  it("adds a wall and splits the walls its ends land on", () => {
    const { house, wallId } = addWall(box(), {
      floorId: "eg",
      start: { x: 3, y: 0 },
      end: { x: 3, y: 4 },
    });
    expect(wallId).toBeDefined();
    expect(house.apartment.walls).toHaveLength(7);
    expect(find(house, "n")?.end).toEqual({ x: 3, y: 0 });
    expect(
      wallCorners(house, "eg").find((c) => c.point.x === 3 && c.point.y === 0)?.wallIds,
    ).toHaveLength(3);
    // The window stays in the piece it lies in.
    expect(opening(house)).toMatchObject({
      wallId: "n",
      start: { x: 1, y: 0 },
      end: { x: 2, y: 0 },
    });
  });

  it("refuses a second wall on the same corners", () => {
    const before = box();
    expect(
      addWall(before, { floorId: "eg", start: { x: 5, y: 0 }, end: { x: 0, y: 0 } }).house,
    ).toBe(before);
  });

  it("refuses a wall that is too short", () => {
    const before = box();
    expect(
      addWall(before, { floorId: "eg", start: { x: 1, y: 1 }, end: { x: 1.05, y: 1 } }).house,
    ).toBe(before);
  });

  it("splits a wall and moves an opening into the second piece", () => {
    const { house, wallIds } = splitWall(box(), "n", { x: 0.5, y: 0.2 });
    const second = find(house, wallIds?.[1] ?? "");
    expect(find(house, "n")?.end).toEqual({ x: 0.5, y: 0 });
    expect(second?.start).toEqual({ x: 0.5, y: 0 });
    expect(opening(house)).toMatchObject({
      wallId: second?.id,
      start: { x: 1, y: 0 },
      end: { x: 2, y: 0 },
    });
  });

  it("deletes a wall with its window", () => {
    const house = deleteWall(box(), "n");
    expect(house.apartment.walls).toHaveLength(3);
    expect(house.apartment.openings).toEqual([]);
  });

  it("moves a corner and the walls that meet there follow", () => {
    const house = moveCorner(box(), "eg", { x: 5, y: 0 }, { x: 6, y: 0 });
    expect(find(house, "n")?.end).toEqual({ x: 6, y: 0 });
    expect(find(house, "e")?.start).toEqual({ x: 6, y: 0 });
    // The window keeps its distance from the wall's start.
    expect(opening(house)).toMatchObject({ start: { x: 1, y: 0 }, end: { x: 2, y: 0 } });
  });

  it("does not move a corner onto the other end of a wall", () => {
    const before = box();
    expect(moveCorner(before, "eg", { x: 5, y: 0 }, { x: 0, y: 0 })).toBe(before);
  });

  it("moves a whole wall and stretches its neighbours", () => {
    const house = moveWall(box(), "n", { x: 0, y: -1 });
    expect(find(house, "n")).toMatchObject({ start: { x: 0, y: -1 }, end: { x: 5, y: -1 } });
    expect(find(house, "e")?.start).toEqual({ x: 5, y: -1 });
    expect(find(house, "w")?.end).toEqual({ x: 0, y: -1 });
    expect(opening(house)).toMatchObject({ start: { x: 1, y: -1 }, end: { x: 2, y: -1 } });
  });

  it("gives a wall an exact length from either end", () => {
    const fromStart = setWallLength(box(), "n", 4.25);
    expect(find(fromStart, "n")?.end).toEqual({ x: 4.25, y: 0 });
    expect(find(fromStart, "e")?.start).toEqual({ x: 4.25, y: 0 });
    const fromEnd = setWallLength(box(), "n", 4, "end");
    expect(find(fromEnd, "n")?.start).toEqual({ x: 1, y: 0 });
    expect(wallLength(find(fromEnd, "n") ?? wall("x", 0, 0, 0, 0))).toBe(4);
    // The window still fits where it is, so it stays.
    expect(opening(fromEnd)).toMatchObject({ start: { x: 1, y: 0 }, end: { x: 2, y: 0 } });
  });

  it("keeps an opening inside a wall that gets shorter than its place", () => {
    const house = setWallLength(box(), "n", 1.5);
    expect(opening(house)).toMatchObject({ start: { x: 0.5, y: 0 }, end: { x: 1.5, y: 0 } });
  });
});

describe("history", () => {
  it("goes back and forward", () => {
    let h = startHistory(1);
    h = record(h, 2);
    h = record(h, 3);
    h = undo(h);
    expect(h.present).toBe(2);
    h = redo(h);
    expect(h.present).toBe(3);
    h = undo(undo(h));
    h = record(h, 4);
    expect(h).toEqual({ past: [1], present: 4, future: [] });
    expect(undo(undo(undo(h))).present).toBe(1);
  });

  it("does not record a step that changed nothing", () => {
    const h = startHistory("a");
    expect(record(h, "a")).toBe(h);
  });
});

describe("starting points", () => {
  it("turns two rooms side by side into walls with one shared wall", () => {
    const base = box();
    const house: House = {
      ...base,
      apartment: {
        rooms: [
          { id: "a", floorId: "eg", name: "A", area: { x: 0, y: 0, width: 4, depth: 3 } },
          { id: "b", floorId: "eg", name: "B", area: { x: 4, y: 0, width: 3, depth: 5 } },
        ],
      },
    };
    const walls = wallsFromRooms(house, "eg").apartment.walls ?? [];
    // A: 4 edges, B: 4 edges, but B's west edge is cut at A's corner (4/3) and shares 4/0–4/3.
    expect(walls).toHaveLength(8);
    const shared = walls.filter((w) => w.roomIds.length === 2);
    expect(shared).toEqual([
      expect.objectContaining({ start: { x: 4, y: 0 }, end: { x: 4, y: 3 } }),
    ]);
    expect(new Set(walls.map((w) => w.id)).size).toBe(8);
  });

  it("puts doors and windows on the room edges into the new walls", () => {
    const base = box();
    const house: House = {
      ...base,
      apartment: {
        rooms: [
          { id: "a", floorId: "eg", name: "A", area: { x: 0, y: 0, width: 4, depth: 3 } },
          { id: "b", floorId: "eg", name: "B", area: { x: 4, y: 0, width: 3, depth: 5 } },
        ],
        openings: [
          {
            id: "d",
            floorId: "eg",
            kind: "door",
            roomIds: ["a", "b"],
            start: { x: 4, y: 1 },
            end: { x: 4, y: 1.9 },
          },
          {
            id: "w",
            floorId: "eg",
            kind: "window",
            roomIds: ["a"],
            start: { x: 1, y: 0 },
            end: { x: 2.2, y: 0 },
          },
          {
            id: "x",
            floorId: "og",
            kind: "window",
            roomIds: [],
            start: { x: 1, y: 0 },
            end: { x: 2, y: 0 },
          },
        ],
      },
    };
    const next = wallsFromRooms(house, "eg");
    const walls = next.apartment.walls ?? [];
    const wallOf = (id: string) =>
      walls.find((w) => w.id === next.apartment.openings?.find((o) => o.id === id)?.wallId);
    expect(wallOf("d")).toMatchObject({ start: { x: 4, y: 0 }, end: { x: 4, y: 3 } });
    expect(wallOf("w")).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 4, y: 0 } });
    // Another floor stays as it was.
    expect(next.apartment.openings?.find((o) => o.id === "x")?.wallId).toBeUndefined();
  });

  it("draws walls along the house outline", () => {
    const empty: House = { ...box(), apartment: { rooms: [] } };
    const outline = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 6 },
      { x: 0, y: 6 },
    ];
    const walls = wallsFromOutline(empty, "eg", outline).apartment.walls ?? [];
    expect(walls).toHaveLength(4);
    expect(walls.every((w) => w.locked === true)).toBe(true);
    // The outline is the outer face: the 30 cm walls stand 15 cm inside it.
    expect(walls.map((w) => w.start)).toEqual([
      { x: 0.15, y: 0.15 },
      { x: 7.85, y: 0.15 },
      { x: 7.85, y: 5.85 },
      { x: 0.15, y: 5.85 },
    ]);
    expect(
      wallCorners(wallsFromOutline(empty, "eg", outline), "eg").every(
        (c) => c.wallIds.length === 2,
      ),
    ).toBe(true);
  });
});

describe("outer walls on the house outline", () => {
  const outline = [
    { x: 0, y: 0 },
    { x: 8, y: 0 },
    { x: 8, y: 6 },
    { x: 0, y: 6 },
  ];
  /** Outer walls with their centre line on the outline (as drawn before), and one inner wall. */
  function centred(): House {
    let house: House = { ...box(), apartment: { rooms: [] } };
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % 4] ?? a;
      house = addWall(house, {
        floorId: "eg",
        start: a,
        end: b,
        thickness: 0.3,
        locked: true,
      }).house;
    });
    return addWall(house, { floorId: "eg", start: { x: 5, y: 0 }, end: { x: 5, y: 6 } }).house;
  }

  it("puts their outer face on the outline and carries the inner wall along", () => {
    const { house, walls } = fitOuterWalls(centred(), "eg", outline, 0.48);
    expect(walls).toBeGreaterThanOrEqual(4);
    const all = house.apartment.walls ?? [];
    const outer = all.filter((w) => w.locked);
    expect(outer.every((w) => w.thickness === 0.48)).toBe(true);
    const xs = outer.flatMap((w) => [w.start.x, w.end.x]);
    expect(Math.min(...xs)).toBeCloseTo(0.24);
    expect(Math.max(...xs)).toBeCloseTo(7.76);
    const inner = all.filter((w) => !w.locked);
    expect(inner.flatMap((w) => [w.start.y, w.end.y]).sort()).toEqual([0.24, 5.76]);
    const { added } = roomsFromWalls(house, "eg", (k) => ({ en: `Room ${k}` }));
    expect(added).toHaveLength(2);
  });

  it("changes nothing more when done twice", () => {
    const once = fitOuterWalls(centred(), "eg", outline, 0.48).house;
    expect(fitOuterWalls(once, "eg", outline, 0.48).house.apartment.walls).toEqual(
      once.apartment.walls,
    );
  });

  it("takes a new thickness after the first time", () => {
    const once = fitOuterWalls(centred(), "eg", outline, 0.3).house;
    const twice = fitOuterWalls(once, "eg", outline, 0.48).house;
    const xs = (twice.apartment.walls ?? [])
      .filter((w) => w.locked)
      .flatMap((w) => [w.start.x, w.end.x]);
    expect(Math.min(...xs)).toBeCloseTo(0.24);
  });

  it("finds outer walls off the outline until they are aligned (#780)", () => {
    const drawn = centred();
    // Split where the inner wall meets them: six pieces, all with their centre line on the outline.
    expect(outerWallsOff(drawn, "eg", outline)).toHaveLength(6);
    const fitted = fitOuterWalls(drawn, "eg", outline, 0.3).house;
    expect(outerWallsOff(fitted, "eg", outline)).toEqual([]);
    // Without an outline there is nothing to say.
    expect(outerWallsOff(drawn, "eg", [])).toEqual([]);
  });
});

describe("doors and windows", () => {
  it("puts a door in the middle of a wall, for the wall's rooms", () => {
    const base = box();
    const withRooms: House = {
      ...base,
      apartment: {
        ...base.apartment,
        walls: (base.apartment.walls ?? []).map((w) =>
          w.id === "e" ? { ...w, roomIds: ["a", "b"] } : w,
        ),
      },
    };
    const { house, openingId } = addOpeningToWall(withRooms, "e", "door");
    const door = house.apartment.openings?.find((o) => o.id === openingId);
    expect(door).toMatchObject({
      kind: "door",
      wallId: "e",
      roomIds: ["a", "b"],
      start: { x: 5, y: 1.55 },
      end: { x: 5, y: 2.45 },
    });
    expect(openingPlace(house, openingId ?? "")).toMatchObject({ offset: 1.55, width: 0.9 });
  });

  it("keeps a new window inside the wall and refuses a wall too short", () => {
    const { house, openingId } = addOpeningToWall(box(), "e", "window", { at: 0.2 });
    expect(openingPlace(house, openingId ?? "")?.offset).toBe(0);
    const short = addWall(box(), { floorId: "eg", start: { x: 1, y: 1 }, end: { x: 1.2, y: 1 } });
    const before = short.house;
    expect(addOpeningToWall(before, short.wallId ?? "", "door").house).toBe(before);
  });

  it("moves an opening along its wall and changes its width, inside the wall", () => {
    const moved = placeOpeningInWall(box(), "win", { offset: 3 });
    expect(opening(moved)).toMatchObject({ start: { x: 3, y: 0 }, end: { x: 4, y: 0 } });
    const pushed = placeOpeningInWall(box(), "win", { offset: 4.5 });
    expect(opening(pushed)).toMatchObject({ start: { x: 4, y: 0 }, end: { x: 5, y: 0 } });
    const wider = placeOpeningInWall(box(), "win", { width: 1.5 });
    expect(opening(wider)).toMatchObject({ start: { x: 1, y: 0 }, end: { x: 2.5, y: 0 } });
    const before = box();
    expect(placeOpeningInWall(before, "win", { width: 6 })).toBe(before);
    expect(placeOpeningInWall(before, "win", { width: 0.1 })).toBe(before);
  });

  it("deletes an opening", () => {
    expect(deleteOpening(box(), "win").apartment.openings).toEqual([]);
  });

  it("keeps a window sensor where its window was when the window goes (#210)", () => {
    const sensor = {
      id: "s",
      roomId: "r",
      kind: "window" as const,
      name: "Window",
      attachedTo: "win",
    };
    const house = { ...box(), household: { devices: [sensor] } };
    const [after] = deleteOpening(house, "win").household.devices;
    expect(after).toEqual({
      id: "s",
      roomId: "r",
      kind: "window",
      name: "Window",
      position: { x: 1.5, y: 0 },
    });
    // Moving the window keeps the link.
    const moved = placeOpeningInWall(house, "win", { offset: 3 });
    expect(moved.household.devices[0]?.attachedTo).toBe("win");
  });
});

describe("rooms from walls", () => {
  const name = (n: number) => ({ en: `Room ${n}`, de: `Raum ${n}` });

  it("finds the area a box of walls closes in", () => {
    const areas = closedAreas(box(), "eg");
    expect(areas).toHaveLength(1);
    expect(signedArea(areas[0]?.outline ?? [])).toBe(20);
    expect(areas[0]?.wallIds.sort()).toEqual(["e", "n", "s", "w"]);
  });

  it("makes two rooms when a wall divides the box, and keeps a dangling wall out", () => {
    let house = addWall(box(), { floorId: "eg", start: { x: 3, y: 0 }, end: { x: 3, y: 4 } }).house;
    house = addWall(house, { floorId: "eg", start: { x: 0, y: 2 }, end: { x: 1.5, y: 2 } }).house;
    const areas = closedAreas(house, "eg")
      .map((a) => signedArea(a.outline))
      .sort((a, b) => b - a);
    expect(areas).toEqual([12, 8]);
  });

  it("finds a room behind a wall that stops a few centimetres short of the next", () => {
    const withInner = (gap: number): House => ({
      ...box(),
      apartment: {
        ...box().apartment,
        walls: [
          ...(box().apartment.walls ?? []),
          { ...wall("inner", 3, 0, 3, 4 - gap), thickness: 0.15 },
        ],
      },
    });
    // Ends at the face of the outer wall, 6 cm off its centre line (openPlan3D does that).
    expect(roomsFromWalls(withInner(0.06), "eg", name).house.apartment.rooms).toHaveLength(2);
    // A wide gap is a way through, not a slip: one room.
    expect(roomsFromWalls(withInner(0.8), "eg", name).house.apartment.rooms).toHaveLength(1);
  });

  it("moves furniture and placed devices into the room they stand in now", () => {
    const whole: Room = {
      id: "whole",
      floorId: "eg",
      name: "Whole",
      area: { x: 0, y: 0, width: 5, depth: 4 },
    };
    const at = (x: number, y: number) => [
      { x, y },
      { x: x + 0.4, y },
      { x: x + 0.4, y: y + 0.4 },
      { x, y: y + 0.4 },
    ];
    const first = roomsFromWalls(
      { ...box(), apartment: { ...box().apartment, rooms: [whole] } },
      "eg",
      name,
    ).house;
    const withThings: House = {
      ...first,
      apartment: {
        ...first.apartment,
        furniture: [
          { id: "left", roomId: "whole", category: "x", footprint: at(0.5, 1), height: 1 },
          { id: "right", roomId: "whole", category: "x", footprint: at(4, 1), height: 1 },
        ],
      },
      household: {
        devices: [
          { id: "d", roomId: "whole", kind: "speaker", name: "S", position: { x: 4.5, y: 3 } },
        ],
      },
    };
    const split = addWall(withThings, {
      floorId: "eg",
      start: { x: 3, y: 0 },
      end: { x: 3, y: 4 },
    }).house;
    const next = roomsFromWalls(split, "eg", name).house;
    const roomOf = (id: string) => next.apartment.furniture?.find((f) => f.id === id)?.roomId;
    const right = next.apartment.rooms.find((r) => r.area.x === 3)?.id;
    expect(right).toBeDefined();
    expect(roomOf("right")).toBe(right);
    expect(next.household.devices[0]?.roomId).toBe(right);
    expect(roomOf("left")).not.toBe(right);
  });

  it("keeps an existing room, adds a new one and names the walls' rooms", () => {
    const base = addWall(box(), {
      floorId: "eg",
      start: { x: 3, y: 0 },
      end: { x: 3, y: 4 },
    }).house;
    const living: Room = {
      id: "living",
      floorId: "eg",
      name: "Living",
      use: "living",
      area: { x: 0, y: 0, width: 3, depth: 4 },
    };
    const gone: Room = {
      id: "gone",
      floorId: "eg",
      name: "Gone",
      area: { x: 10, y: 10, width: 2, depth: 2 },
    };
    const house: House = { ...base, apartment: { ...base.apartment, rooms: [living, gone] } };
    const { house: next, added, notClosed } = roomsFromWalls(house, "eg", name);
    expect(added).toHaveLength(1);
    expect(notClosed).toEqual(["gone"]);
    const kept = next.apartment.rooms.find((r) => r.id === "living");
    expect(kept).toMatchObject({
      name: "Living",
      use: "living",
      area: { x: 0, y: 0, width: 3, depth: 4 },
    });
    expect(kept?.outline).toHaveLength(4);
    const fresh = next.apartment.rooms.find((r) => r.id === added[0]);
    expect(fresh).toMatchObject({
      name: { en: "Room 3" },
      area: { x: 3, y: 0, width: 2, depth: 4 },
    });
    const middle = next.apartment.walls?.find((w) => w.start.x === 3 && w.end.x === 3);
    expect([...(middle?.roomIds ?? [])].sort()).toEqual([added[0], "living"].sort());
    // The window in the north wall belongs to the living room now.
    expect(next.apartment.openings?.[0]?.roomIds).toEqual(["living"]);
  });
});

describe("cavities and crossing walls", () => {
  const name = (n: number) => ({ en: `Room ${n}`, de: `Raum ${n}` });

  it("does not make a room of the cavity behind a dry lining", () => {
    const base = box();
    // Outer north wall 36 cm thick; a 10 cm dry lining 25 cm in front of its centre line.
    const house: House = {
      ...base,
      apartment: {
        ...base.apartment,
        openings: [],
        walls: [
          { ...wall("n", 0, 0, 5, 0), thickness: 0.36 },
          wall("e", 5, 0, 5, 4),
          wall("s", 5, 4, 0, 4),
          wall("w", 0, 4, 0, 0),
          { ...wall("lining", 0, 0.25, 5, 0.25), thickness: 0.1 },
        ],
      },
    };
    const { house: next, added } = roomsFromWalls(house, "eg", name);
    expect(added).toHaveLength(1);
    // The room below the lining; the cavity is given to no room.
    const room = next.apartment.rooms.find((r) => r.id === added[0]);
    expect(signedArea(room?.outline ?? [])).toBeCloseTo(18.75);
  });

  it("still finds a narrow storeroom", () => {
    const house = addWall(box(), {
      floorId: "eg",
      start: { x: 0, y: 0.8 },
      end: { x: 5, y: 0.8 },
    }).house;
    expect(closedAreas(house, "eg")).toHaveLength(2);
  });

  it("measures the clear width between the wall surfaces", () => {
    const outline = [
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 0.25 },
      { x: 0, y: 0.25 },
    ];
    const walls = [
      { ...wall("a", 0, 0, 3, 0), thickness: 0.36 },
      { ...wall("b", 0, 0.25, 3, 0.25), thickness: 0.1 },
    ];
    expect(clearWidth(outline, walls)).toBeCloseTo(0.02);
  });

  it("separates rooms when a wall runs a little past the wall it meets", () => {
    const base = box();
    const house: House = {
      ...base,
      apartment: {
        ...base.apartment,
        openings: [],
        walls: [
          wall("n", 0, 0, 5, 0),
          wall("e", 5, 0, 5, 4),
          wall("s", 5, 4, 0, 4),
          wall("w", 0, 4, 0, 0),
          // Drawn 6 cm past the south wall.
          wall("x", 3, 0, 3, 4.06),
        ],
      },
    };
    const { house: next, added } = roomsFromWalls(house, "eg", name);
    expect(added).toHaveLength(2);
    const sizes = next.apartment.rooms.map((r) => Math.abs(signedArea(r.outline ?? []))).sort();
    expect(sizes).toEqual([12, 8].sort());
    const x = next.apartment.walls?.find((w) => w.id === "x");
    expect(x?.end).toEqual({ x: 3, y: 4 });
  });

  it("keeps a room whose middle moved into a neighbour when its walls changed", () => {
    const base = addWall(box(), {
      floorId: "eg",
      start: { x: 3, y: 0 },
      end: { x: 3, y: 4 },
    }).house;
    const living: Room = {
      id: "living",
      floorId: "eg",
      name: "Living",
      area: { x: 0, y: 0, width: 3, depth: 4 },
    };
    // Drawn before the wall moved: its middle now lies in the living room.
    const bed: Room = {
      id: "bed",
      floorId: "eg",
      name: "Bedroom",
      area: { x: 0.5, y: 0, width: 4.5, depth: 4 },
    };
    const house: House = { ...base, apartment: { ...base.apartment, rooms: [living, bed] } };
    const { house: next, added, notClosed } = roomsFromWalls(house, "eg", name);
    expect(added).toEqual([]);
    expect(notClosed).toEqual([]);
    expect(next.apartment.rooms.find((r) => r.id === "bed")?.area).toEqual({
      x: 3,
      y: 0,
      width: 2,
      depth: 4,
    });
  });

  it("does not make a room of a chimney walled in next to a stove", () => {
    // A 70 cm square of 20 cm walls in the corner: 50 cm × 50 cm inside.
    let house = addWall(box(), {
      floorId: "eg",
      start: { x: 4.3, y: 0 },
      end: { x: 4.3, y: 0.7 },
    }).house;
    house = addWall(house, {
      floorId: "eg",
      start: { x: 4.3, y: 0.7 },
      end: { x: 5, y: 0.7 },
    }).house;
    const { added } = roomsFromWalls(house, "eg", name);
    expect(added).toHaveLength(1);
  });

  it("still finds a small toilet", () => {
    // 1.2 m × 1.2 m at the wall centre lines: 1 m × 1 m inside.
    let house = addWall(box(), {
      floorId: "eg",
      start: { x: 3.8, y: 0 },
      end: { x: 3.8, y: 1.2 },
    }).house;
    house = addWall(house, {
      floorId: "eg",
      start: { x: 3.8, y: 1.2 },
      end: { x: 5, y: 1.2 },
    }).house;
    expect(roomsFromWalls(house, "eg", name).added).toHaveLength(2);
  });

  it("separates rooms when two walls cross", () => {
    const base = box();
    const house: House = {
      ...base,
      apartment: {
        ...base.apartment,
        openings: [],
        walls: [
          wall("n", 0, 0, 5, 0),
          wall("e", 5, 0, 5, 4),
          wall("s", 5, 4, 0, 4),
          wall("w", 0, 4, 0, 0),
          wall("x", 3, 0, 3, 4),
          wall("y", 0, 2, 5, 2),
        ],
      },
    };
    expect(roomsFromWalls(house, "eg", name).added).toHaveLength(4);
  });
});

describe("gaps between walls", () => {
  /** The box with the north-east corner 8 cm apart and the east wall stopping 10 cm short. */
  function gappy(): House {
    const base = box();
    return {
      ...base,
      apartment: {
        ...base.apartment,
        walls: [
          wall("n", 0, 0, 4.92, 0),
          wall("e", 5, 0.1, 5, 4),
          wall("s", 5, 4, 0, 4),
          wall("w", 0, 4, 0, 0),
        ],
      },
    };
  }

  it("names the loose wall ends", () => {
    const gaps = wallGaps(gappy(), "eg");
    expect(gaps.map((g) => g.wallId).sort()).toEqual(["e", "n"]);
    expect(wallGaps(box(), "eg")).toEqual([]);
  });

  it("closes small gaps so the room is found", () => {
    expect(closedAreas(gappy(), "eg")).toHaveLength(0);
    const { house, closed, passages } = closeGaps(gappy(), "eg");
    expect(closed).toBe(1);
    expect(passages).toBe(0);
    expect(wallGaps(house, "eg")).toEqual([]);
    expect(closedAreas(house, "eg")).toHaveLength(1);
  });

  it("carries a wall that stops short onto the wall it nearly touches", () => {
    const base = box();
    // A wall from the west wall towards the east wall, stopping 20 cm short.
    const house = addWall(base, {
      floorId: "eg",
      start: { x: 0, y: 2 },
      end: { x: 4.8, y: 2 },
    }).house;
    const result = closeGaps(house, "eg");
    expect(result.closed).toBe(1);
    expect(closedAreas(result.house, "eg")).toHaveLength(2);
  });

  it("cuts walls that cross and makes a passage of a wider gap in line", () => {
    const base = box();
    const house: House = {
      ...base,
      apartment: {
        ...base.apartment,
        openings: [],
        walls: [
          wall("n1", 0, 0, 2, 0),
          wall("n2", 2.9, 0, 5, 0),
          wall("e", 5, 0, 5, 4),
          wall("s", 5, 4, 0, 4),
          wall("w", 0, 4, 0, 0),
          // Overshoots the south wall by 15 cm.
          wall("x", 4, 0, 4, 4.15),
        ],
      },
    };
    const result = closeGaps(house, "eg");
    expect(result.closed).toBe(1);
    expect(result.passages).toBe(1);
    expect(wallGaps(result.house, "eg")).toEqual([]);
    const passage = result.house.apartment.openings?.find((o) => o.kind === "opening");
    expect(passage).toMatchObject({ start: { x: 2, y: 0 }, end: { x: 2.9, y: 0 } });
    expect(closedAreas(result.house, "eg")).toHaveLength(2);
  });

  it("treats a wall drawn over part of another as one wall when finding rooms", () => {
    let house = addWall(box(), { floorId: "eg", start: { x: 0, y: 0 }, end: { x: 0, y: 2 } }).house;
    house = addWall(house, { floorId: "eg", start: { x: 0, y: 2 }, end: { x: 5, y: 2 } }).house;
    const { house: next, added } = roomsFromWalls(house, "eg", (n) => `Room ${n}`);
    expect(added).toHaveLength(2);
    expect(next.apartment.walls?.filter((w) => w.start.x === 0 && w.end.x === 0)).toHaveLength(2);
  });
});

describe("removing rooms", () => {
  it("removes a room with its furniture and forgets it on walls", () => {
    const base = box();
    const house: House = {
      ...base,
      apartment: {
        ...base.apartment,
        rooms: [{ id: "a", floorId: "eg", name: "A", area: { x: 0, y: 0, width: 5, depth: 4 } }],
        walls: (base.apartment.walls ?? []).map((w) => ({ ...w, roomIds: ["a"] })),
        furniture: [{ id: "f", roomId: "a", category: "sofa", footprint: [], height: 1 }],
      },
    };
    const { house: next, devices } = removeRoom(house, "a");
    expect(devices).toEqual([]);
    expect(next.apartment.rooms).toEqual([]);
    expect(next.apartment.furniture).toEqual([]);
    expect(next.apartment.walls?.every((w) => w.roomIds.length === 0)).toBe(true);
  });

  it("keeps a room that still has devices", () => {
    const base = box();
    const house: House = {
      ...base,
      apartment: {
        ...base.apartment,
        rooms: [{ id: "a", floorId: "eg", name: "A", area: { x: 0, y: 0, width: 5, depth: 4 } }],
      },
      household: { devices: [{ id: "lamp", roomId: "a", kind: "light", name: "Lamp" }] },
    };
    const result = removeRoom(house, "a");
    expect(result.house).toBe(house);
    expect(result.devices).toEqual(["lamp"]);
  });
});

describe("properties", () => {
  it("changes a wall's thickness and height, and ignores nonsense", () => {
    const house = setWallProperties(box(), "n", { thickness: 0.36, height: 2.6 });
    expect(house.apartment.walls?.find((w) => w.id === "n")).toMatchObject({
      thickness: 0.36,
      height: 2.6,
      start: { x: 0, y: 0 },
    });
    const same = box();
    expect(setWallProperties(same, "n", { thickness: -1 })).toBe(same);
    expect(setWallProperties(same, "nope", { thickness: 1 })).toBe(same);
  });

  it("turns a window into a door, dropping its sill", () => {
    const window = setOpeningProperties(box(), "win", { sillHeight: 0.9, height: 1.2 });
    expect(window.apartment.openings?.[0]).toMatchObject({ sillHeight: 0.9, height: 1.2 });
    const door = setOpeningProperties(window, "win", { kind: "door", height: 2.01 });
    const opening = door.apartment.openings?.[0];
    expect(opening).toMatchObject({ kind: "door", height: 2.01, start: { x: 1, y: 0 } });
    expect(opening?.sillHeight).toBeUndefined();
    expect(setOpeningProperties(door, "win", { kind: "door" })).toBe(door);
  });
});

describe("rooms drawn as rectangles", () => {
  const name = (n: number) => ({ en: `Room ${n}`, de: `Raum ${n}` });
  const empty = (): House => ({
    ...box(),
    apartment: { rooms: [], walls: [], openings: [] },
  });

  it("puts in four walls and a named room", () => {
    const { house, roomId } = addRoom(
      empty(),
      "eg",
      { x: 0, y: 0, width: 4, depth: 3 },
      { name: { en: "Kitchen", de: "Küche" }, use: "kitchen" },
      name,
    );
    expect(house.apartment.walls).toHaveLength(4);
    const room = house.apartment.rooms.find((r) => r.id === roomId);
    expect(room).toMatchObject({ name: { de: "Küche" }, use: "kitchen" });
    expect(room?.area).toMatchObject({ x: 0, y: 0, width: 4, depth: 3 });
    expect(house.apartment.walls?.every((w) => w.roomIds.includes(roomId ?? ""))).toBe(true);
  });

  it("shares the wall with a neighbour drawn next to it", () => {
    const first = addRoom(
      empty(),
      "eg",
      { x: 0, y: 0, width: 4, depth: 3 },
      { name: name(1) },
      name,
    );
    const second = addRoom(
      first.house,
      "eg",
      { x: 4, y: 0, width: 3, depth: 3 },
      { name: { en: "Bath", de: "Bad" }, use: "bathroom" },
      name,
    );
    expect(second.house.apartment.walls).toHaveLength(7);
    expect(second.house.apartment.rooms).toHaveLength(2);
    const shared = second.house.apartment.walls?.find((w) => w.start.x === 4 && w.end.x === 4);
    expect(shared?.roomIds).toHaveLength(2);
  });

  it("splits the rest of a hull off as its own room", () => {
    const { house, roomId, added } = addRoom(
      box(),
      "eg",
      { x: 0, y: 0, width: 2, depth: 4 },
      { name: { en: "Hall", de: "Flur" }, use: "hallway" },
      name,
    );
    expect(roomId).toBeDefined();
    expect(added).toHaveLength(1);
    expect(house.apartment.rooms).toHaveLength(2);
  });

  it("refuses a room too narrow", () => {
    const start = empty();
    expect(
      addRoom(start, "eg", { x: 0, y: 0, width: 0.2, depth: 3 }, { name: name(1) }, name).roomId,
    ).toBeUndefined();
  });
});

describe("dividing rooms", () => {
  const name = (n: number) => ({ en: `Room ${n}`, de: `Raum ${n}` });

  it("carries a rough line on to the walls and makes two rooms", () => {
    const one = roomsFromWalls(box(), "eg", name).house;
    expect(one.apartment.rooms).toHaveLength(1);
    // Drawn short of both walls and a little slanted.
    const { house, added } = divideRoom(
      one,
      "eg",
      { x: 3, y: 0.4 },
      { x: 3, y: 3.5 },
      { name: { en: "Hall", de: "Flur" }, use: "hallway" },
      name,
    );
    expect(added).toHaveLength(1);
    expect(house.apartment.rooms).toHaveLength(2);
    const wall = house.apartment.walls?.find((w) => w.start.x === 3 && w.end.x === 3);
    expect(wall).toMatchObject({ start: { y: 0 }, end: { y: 4 } });
    expect(house.apartment.rooms.find((r) => r.id === added[0])).toMatchObject({
      name: { de: "Flur" },
      use: "hallway",
    });
  });

  it("does nothing for a line too short", () => {
    const one = roomsFromWalls(box(), "eg", name).house;
    expect(
      divideRoom(one, "eg", { x: 1, y: 1 }, { x: 1, y: 1.05 }, { name: name(2) }, name).added,
    ).toEqual([]);
  });
});

describe("swing of doors and windows", () => {
  it("opens to the left of its run by default, with the hinge at the start", () => {
    const window = box().apartment.openings?.[0];
    if (!window) throw new Error("No window");
    // The window runs east from (1,0) to (2,0); left of that is north.
    expect(openingSwing(window)).toMatchObject({
      hinge: { x: 1, y: 0 },
      closed: { x: 2, y: 0 },
      open: { x: 1, y: -1 },
    });
    const flipped = setOpeningProperties(box(), "win", { hinge: "end", swing: "right" });
    const swung = openingSwing(flipped.apartment.openings?.[0] ?? window);
    expect(swung).toMatchObject({ hinge: { x: 2, y: 0 }, open: { x: 2, y: 1 } });
  });

  it("gives a passage no leaf", () => {
    const passage = setOpeningProperties(box(), "win", { kind: "opening", swing: "right" });
    const opening = passage.apartment.openings?.[0];
    expect(opening?.swing).toBeUndefined();
    expect(opening && openingSwing(opening)).toBeUndefined();
  });
});

describe("angles at corners", () => {
  it("finds the four right angles of a box", () => {
    const angles = cornerAngles(box(), "eg");
    expect(angles).toHaveLength(4);
    expect(angles.every((a) => a.degrees === 90)).toBe(true);
  });

  it("finds a corner that is off and squares it", () => {
    const skew = moveCorner(box(), "eg", { x: 5, y: 4 }, { x: 5.2, y: 4 });
    const off = cornerAngles(skew, "eg").filter((a) => Math.abs(a.degrees - 90) > 0.5);
    expect(off.length).toBeGreaterThan(0);
    const fixed = squareCorner(skew, "eg", { x: 5, y: 0 });
    const at = cornerAngles(fixed, "eg").find((a) => a.point.x === 5 && a.point.y === 0);
    expect(at?.degrees).toBe(90);
  });
});

describe("squaring a whole floor (#315)", () => {
  /** A synthetic outline of four walls, 28 × 30 m, with corners about 2° off. */
  const skewed = (): House => {
    const corners = [
      { x: 0, y: 0 },
      { x: 28, y: 0.6 },
      { x: 27.4, y: 30 },
      { x: -0.4, y: 29.2 },
    ];
    const walls = corners.map((start, i) => ({
      id: `w${i}`,
      floorId: "eg",
      roomIds: [],
      start,
      end: corners[(i + 1) % corners.length] ?? start,
      thickness: 0.3,
    }));
    return { ...box(), apartment: { ...box().apartment, walls } };
  };
  const lengths = (h: House) =>
    (h.apartment.walls ?? []).map((w) => Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y));

  it("makes every corner right in one go, with sizes barely changed", () => {
    const before = skewed();
    expect(cornerAngles(before, "eg").some((a) => Math.abs(a.degrees - 90) > 0.5)).toBe(true);
    const after = squareFloor(before, "eg");
    const angles = cornerAngles(after, "eg");
    expect(angles).toHaveLength(4);
    expect(angles.every((a) => Math.abs(a.degrees - 90) <= 0.1)).toBe(true);
    const [b, a] = [lengths(before), lengths(after)];
    a.forEach((length, i) => {
      expect(Math.abs(length - (b[i] ?? 0))).toBeLessThan(0.5);
    });
  });

  it("changes nothing the second time, and nothing on a square plan", () => {
    const once = squareFloor(skewed(), "eg");
    expect(squareFloor(once, "eg")).toBe(once);
    const square = box();
    expect(squareFloor(square, "eg")).toBe(square);
  });

  it("leaves walls alone that are clearly at another angle", () => {
    // A box with one corner cut off at 45°: the cut stays as it is.
    const corners = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
      { x: 7, y: 8 },
      { x: 0, y: 8 },
    ];
    const walls = corners.map((start, i) => ({
      id: `c${i}`,
      floorId: "eg",
      roomIds: [],
      start,
      end: corners[(i + 1) % corners.length] ?? start,
      thickness: 0.3,
    }));
    const cut: House = { ...box(), apartment: { ...box().apartment, walls } };
    expect(squareFloor(cut, "eg")).toBe(cut);
  });
});

describe("keeping the plan in positive metres", () => {
  it("moves everything when a room lies north of 0", () => {
    const name = (n: number) => ({ en: `Room ${n}` });
    const empty: House = { ...box(), apartment: { rooms: [], walls: [] } };
    const drawn = addRoom(
      empty,
      "eg",
      { x: -1, y: -2, width: 3, depth: 3 },
      { name: name(1) },
      name,
    );
    const { house, by } = shiftOntoPlan(drawn.house);
    expect(by).toEqual({ x: 1, y: 2 });
    expect(house.apartment.rooms[0]?.area).toMatchObject({ x: 0, y: 0, width: 3, depth: 3 });
    expect(house.apartment.walls?.every((w) => w.start.x >= 0 && w.start.y >= 0)).toBe(true);
    expect(shiftOntoPlan(box()).house).toEqual(box());
  });
});

describe("changing a room as a whole (#179)", () => {
  const name = (n: number) => ({ en: `Room ${n}`, de: `Raum ${n}` });
  const empty = (): House => ({
    ...box(),
    apartment: { rooms: [], walls: [], openings: [] },
  });
  /** Kitchen 4 × 3 at the origin, bath 3 × 3 east of it, sharing the wall at x = 4. */
  const two = () => {
    const kitchen = addRoom(
      empty(),
      "eg",
      { x: 0, y: 0, width: 4, depth: 3 },
      { name: { en: "Kitchen" }, use: "kitchen" },
      name,
    );
    const bath = addRoom(
      kitchen.house,
      "eg",
      { x: 4, y: 0, width: 3, depth: 3 },
      { name: { en: "Bath" }, use: "bathroom" },
      name,
    );
    return { house: bath.house, kitchen: kitchen.roomId ?? "", bath: bath.roomId ?? "" };
  };
  const area = (house: House, id: string) => house.apartment.rooms.find((r) => r.id === id)?.area;

  it("moves a free side out and keeps the room's name", () => {
    const { house, kitchen } = two();
    const next = moveRoomSide(house, kitchen, "south", 1, name);
    expect(area(next, kitchen)).toMatchObject({ x: 0, y: 0, width: 4, depth: 4 });
    expect(next.apartment.rooms.find((r) => r.id === kitchen)?.name).toEqual({ en: "Kitchen" });
    expect(next.apartment.rooms).toHaveLength(2);
  });

  it("takes the neighbour's shared wall along", () => {
    const { house, kitchen, bath } = two();
    const next = moveRoomSide(house, kitchen, "east", 0.5, name);
    expect(area(next, kitchen)).toMatchObject({ width: 4.5 });
    expect(area(next, bath)).toMatchObject({ x: 4.5, width: 2.5 });
  });

  it("joins a wall that carries on past the corner with a short wall", () => {
    const { house, bath } = two();
    // The bath grows south; the kitchen's south wall stays where it is.
    const next = moveRoomSide(house, bath, "south", 1, name);
    expect(area(next, bath)).toMatchObject({ x: 4, y: 0, width: 3, depth: 4 });
    expect(next.apartment.rooms.find((r) => r.id !== bath)?.area).toMatchObject({
      x: 0,
      y: 0,
      width: 4,
      depth: 3,
    });
    expect(() => parseHouse(JSON.parse(JSON.stringify(next)))).not.toThrow();
    // And back again: the short wall goes.
    const back = moveRoomSide(next, bath, "south", -1, name);
    expect(area(back, bath)).toMatchObject({ depth: 3 });
    expect(back.apartment.walls).toHaveLength(house.apartment.walls?.length ?? 0);
  });

  it("refuses a room too small, or a side that runs into a wall", () => {
    const { house, kitchen, bath } = two();
    expect(moveRoomSide(house, kitchen, "south", -2.8, name)).toBe(house);
    // The bath's west side is the kitchen's east wall; the kitchen would shrink to nothing.
    expect(moveRoomSide(house, bath, "west", 4, name)).toBe(house);
  });

  it("moves a room as a whole and gives it a size", () => {
    const start = addRoom(
      empty(),
      "eg",
      { x: 0, y: 0, width: 4, depth: 3 },
      { name: { en: "Office" }, use: "office" },
      name,
    );
    const id = start.roomId ?? "";
    const moved = moveRoom(start.house, id, { x: 1, y: 2 }, name);
    expect(area(moved, id)).toMatchObject({ x: 1, y: 2, width: 4, depth: 3 });
    expect(moved.apartment.walls).toHaveLength(4);
    const sized = setRoomSize(moved, id, { width: 3.5, depth: 2.5 }, name);
    expect(area(sized, id)).toMatchObject({ x: 1, y: 2, width: 3.5, depth: 2.5 });
  });

  it("moves the doors in a moved side with it", () => {
    const { house, kitchen } = two();
    const south = house.apartment.walls?.find(
      (w) => w.start.y === 3 && w.end.y === 3 && Math.max(w.start.x, w.end.x) <= 4,
    );
    const withDoor = addOpeningToWall(house, south?.id ?? "", "door").house;
    const next = moveRoomSide(withDoor, kitchen, "south", 1, name);
    const door = next.apartment.openings?.find((o) => o.kind === "door");
    expect(door?.start.y).toBe(4);
    expect(door?.end.y).toBe(4);
  });
});

describe("rooms of a typical size (#180)", () => {
  const empty = (): House => ({
    ...box(),
    apartment: { rooms: [], walls: [], openings: [] },
  });

  it("puts a typical room around the tap", () => {
    expect(typicalRoomRect(empty(), "eg", { x: 5, y: 5 }, "bathroom")).toEqual({
      x: 3.75,
      y: 4,
      width: 2.5,
      depth: 2,
    });
  });

  it("moves onto a wall nearby", () => {
    // The box's east wall is at x = 5; a bathroom tapped just east of it sits on it.
    const rect = typicalRoomRect(box(), "eg", { x: 6.5, y: 2 }, "bathroom");
    expect(rect.x).toBe(5);
  });

  it("fits inside the room tapped in", () => {
    const name = (n: number) => ({ en: `Room ${n}` });
    const hall = addRoom(
      empty(),
      "eg",
      { x: 0, y: 0, width: 6, depth: 2 },
      { name: name(1) },
      name,
    );
    const rect = typicalRoomRect(hall.house, "eg", { x: 5.5, y: 1 }, "bedroom");
    expect(rect).toEqual({ x: 2, y: 0, width: 4, depth: 2 });
  });
});
