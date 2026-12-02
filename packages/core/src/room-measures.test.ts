import { describe, expect, it } from "vitest";
import { HOUSE_SCHEMA, roomOutline, type House } from "./model.ts";
import { addOpeningToWall, addRoom, addWall, roomsFromWalls, pointInside } from "./plan-edit.ts";
import { roomMeasures, roomSides, setRoomMeasure, type RoomMeasure } from "./room-measures.ts";
import { parseHouse } from "./validate.ts";

const newName = (n: number) => ({ en: `Room ${String(n)}` });
const empty: House = {
  schema: HOUSE_SCHEMA,
  building: { name: "Test", floors: [{ id: "eg", level: 0, name: { en: "Ground floor" } }] },
  apartment: { rooms: [], walls: [], openings: [] },
  household: { devices: [] },
};

/** Living 4 × 3 and kitchen 2 × 3 east of it, walls 0.12 thick; a door between, a window north. */
function twoRooms(): { house: House; living: string; kitchen: string } {
  const a = addRoom(
    empty,
    "eg",
    { x: 1, y: 1, width: 4, depth: 3 },
    { name: { en: "Living" } },
    newName,
  );
  const b = addRoom(
    a.house,
    "eg",
    { x: 5, y: 1, width: 2, depth: 3 },
    { name: { en: "Kitchen" } },
    newName,
  );
  let house = b.house;
  const shared = house.apartment.walls?.find((w) => w.start.x === 5 && w.end.x === 5);
  const north = house.apartment.walls?.find(
    (w) => w.start.y === 1 && w.end.y === 1 && Math.max(w.start.x, w.end.x) <= 5,
  );
  house = addOpeningToWall(house, shared?.id ?? "", "door", { at: 1.5 }).house;
  house = addOpeningToWall(house, north?.id ?? "", "window", { at: 2, width: 1.2 }).house;
  return { house, living: a.roomId ?? "", kitchen: b.roomId ?? "" };
}

const valueOf = (house: House, room: string, test: (m: RoomMeasure) => boolean) =>
  roomMeasures(house, room).find((m) => test(m.measure))?.value;

describe("measuring a room (#270)", () => {
  it("gives each side's clear length, surface to surface", () => {
    const { house, living } = twoRooms();
    const sides = roomSides(house, living);
    expect(sides).toHaveLength(4);
    const lengths = roomMeasures(house, living)
      .filter((m) => m.measure.kind === "side")
      .map((m) => m.value)
      .sort();
    // 4 − 0.12 and 3 − 0.12: half a wall off at each end.
    expect(lengths).toEqual([2.88, 2.88, 3.88, 3.88]);
  });

  it("gives the gaps and widths of doors and windows along a side, and their heights", () => {
    const { house, living } = twoRooms();
    const measures = roomMeasures(house, living);
    const north = roomSides(house, living).find((s) => s.out.y < -0.5);
    const along = measures.filter(
      (m) =>
        (m.measure.kind === "gap" || m.measure.kind === "width") && m.measure.side === north?.index,
    );
    const total = along.reduce((sum, m) => sum + m.value, 0);
    expect(total).toBeCloseTo(3.88);
    expect(along.find((m) => m.measure.kind === "width")?.value).toBeCloseTo(1.2);
    expect(measures.some((m) => m.measure.kind === "sill")).toBe(true);
    expect(measures.filter((m) => m.measure.kind === "height")).toHaveLength(2);
  });

  it("makes a wall longer by moving the wall at its end, and the room next door follows", () => {
    const { house, living, kitchen } = twoRooms();
    const north = roomSides(house, living).find((s) => s.out.y < -0.5);
    const next = setRoomMeasure(
      house,
      living,
      { kind: "side", side: north?.index ?? -1 },
      4.38,
      newName,
    );
    expect(next).not.toBe(house);
    const room = next.apartment.rooms.find((r) => r.id === living);
    const kitchenAfter = next.apartment.rooms.find((r) => r.id === kitchen);
    expect(room?.area.width).toBeCloseTo(4.5);
    expect(kitchenAfter?.area.width).toBeCloseTo(1.5);
    expect(valueOf(next, living, (m) => m.kind === "side" && m.side === north?.index)).toBeCloseTo(
      4.38,
    );
    // The door moved along with the shared wall.
    const door = next.apartment.openings?.find((o) => o.kind === "door");
    expect(door?.start.x).toBeCloseTo(5.5);
    expect(() => parseHouse(JSON.parse(JSON.stringify(next)))).not.toThrow();
  });

  it("moves a window by the gap before it and changes its width from its near edge", () => {
    const { house, living } = twoRooms();
    const north = roomSides(house, living).find((s) => s.out.y < -0.5);
    const window = north?.openings[0]?.opening.id ?? "";
    const side = north?.index ?? -1;
    const moved = setRoomMeasure(
      house,
      living,
      { kind: "gap", side, before: window },
      0.5,
      newName,
    );
    expect(valueOf(moved, living, (m) => m.kind === "gap" && m.before === window)).toBeCloseTo(0.5);
    const wider = setRoomMeasure(
      moved,
      living,
      { kind: "width", side, opening: window },
      1.5,
      newName,
    );
    expect(valueOf(wider, living, (m) => m.kind === "width")).toBeCloseTo(1.5);
    expect(valueOf(wider, living, (m) => m.kind === "gap" && m.before === window)).toBeCloseTo(0.5);
    const last = setRoomMeasure(wider, living, { kind: "gap", side }, 0.4, newName);
    expect(
      valueOf(last, living, (m) => m.kind === "gap" && m.side === side && !m.before),
    ).toBeCloseTo(0.4);
    // Too wide for the wall: nothing changes.
    expect(setRoomMeasure(last, living, { kind: "width", side, opening: window }, 9, newName)).toBe(
      last,
    );
  });

  it("sets heights of doors, sills and the room", () => {
    const { house, living } = twoRooms();
    const window = house.apartment.openings?.find((o) => o.kind === "window")?.id ?? "";
    let next = setRoomMeasure(house, living, { kind: "sill", opening: window }, 0.75, newName);
    next = setRoomMeasure(next, living, { kind: "height", opening: window }, 1.35, newName);
    next = setRoomMeasure(next, living, { kind: "roomHeight" }, 2.62, newName);
    expect(next.apartment.openings?.find((o) => o.id === window)).toMatchObject({
      sillHeight: 0.75,
      height: 1.35,
    });
    expect(valueOf(next, living, (m) => m.kind === "roomHeight")).toBe(2.62);
  });

  it("measures an L-shaped room and keeps it itself when a side moves", () => {
    // An L: 4 × 4 without its south-east 2 × 2 corner.
    const points = [
      { x: 1, y: 1 },
      { x: 5, y: 1 },
      { x: 5, y: 3 },
      { x: 3, y: 3 },
      { x: 3, y: 5 },
      { x: 1, y: 5 },
    ];
    let house = empty;
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length] ?? p;
      house = addWall(house, { floorId: "eg", start: p, end: q, thickness: 0.2 }).house;
    });
    house = roomsFromWalls(house, "eg", newName).house;
    const room = house.apartment.rooms[0];
    expect(room).toBeDefined();
    const id = room?.id ?? "";
    expect(roomSides(house, id)).toHaveLength(6);
    const lengths = roomMeasures(house, id)
      .filter((m) => m.measure.kind === "side")
      .map((m) => m.value)
      .sort();
    // Outer sides lose 0.2, the two sides at the inner corner lose 0.1 and gain 0.1.
    expect(lengths).toEqual([1.8, 1.8, 3.8, 3.8, 2, 2].sort());
    const inner =
      roomSides(house, id).find((s) => s.start.x === 5 && s.start.y === 3) ??
      roomSides(house, id).find((s) => s.end.x === 5 && s.end.y === 3);
    const next = setRoomMeasure(
      house,
      id,
      { kind: "side", side: inner?.index ?? -1 },
      2.3,
      newName,
    );
    expect(next).not.toBe(house);
    expect(next.apartment.rooms.map((r) => r.id)).toEqual([id]);
    expect(pointInside(roomOutline(next.apartment.rooms[0] ?? room!))).toBeDefined();
  });
});
