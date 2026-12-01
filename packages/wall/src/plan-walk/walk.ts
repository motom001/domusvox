import {
  addOpeningToWall,
  addRoom,
  roomOutline,
  shiftOntoPlan,
  wallLength,
  wallsOnFloor,
  type House,
  type LocalizedName,
  type OpeningKind,
  type Point,
  type RoomUse,
  type Wall,
} from "@domusvox/core";

/** Where a person stands: at a door, looking into the room ahead (north is up). */
export interface Entry {
  /** The middle of the door on the room's near wall. */
  readonly point: Point;
  /** The direction they walk in: one of north, east, south, west as a unit vector. */
  readonly facing: Point;
}

/** A wall of the room, as seen from the door. */
export type Side = "left" | "ahead" | "right";
export const SIDES: readonly Side[] = ["left", "ahead", "right"];

/** The vector to the left of walking direction `d` (north up, y down). */
const leftOf = (d: Point): Point => ({ x: d.y, y: -d.x });

/** The first room of a floor: from the front door, looking north, east of what is there. */
export function firstEntry(house: House, floorId: string): Entry {
  const points = house.apartment.rooms
    .filter((r) => r.floorId === floorId)
    .flatMap((r) => roomOutline(r));
  if (points.length === 0) return { point: { x: 0, y: 0 }, facing: { x: 0, y: -1 } };
  // Next to the rooms there are: enter from their east side, walking east.
  const east = Math.max(...points.map((p) => p.x));
  const ys = points.map((p) => p.y);
  return {
    point: { x: east, y: (Math.min(...ys) + Math.max(...ys)) / 2 },
    facing: { x: 1, y: 0 },
  };
}

/** The room in front of the door, `width` across and `depth` deep, as a rectangle on the plan. */
export function roomRect(entry: Entry, width: number, depth: number) {
  const left = leftOf(entry.facing);
  const corners = [
    { x: entry.point.x + (left.x * width) / 2, y: entry.point.y + (left.y * width) / 2 },
    { x: entry.point.x - (left.x * width) / 2, y: entry.point.y - (left.y * width) / 2 },
  ].flatMap((p) => [p, { x: p.x + entry.facing.x * depth, y: p.y + entry.facing.y * depth }]);
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, depth: Math.max(...ys) - y };
}

/** The middle of a room's wall on `side`, and the way through it into the next room. */
export function wallMiddle(entry: Entry, width: number, depth: number, side: Side): Entry {
  const left = leftOf(entry.facing);
  const centre = {
    x: entry.point.x + (entry.facing.x * depth) / 2,
    y: entry.point.y + (entry.facing.y * depth) / 2,
  };
  switch (side) {
    case "ahead":
      return {
        point: {
          x: entry.point.x + entry.facing.x * depth,
          y: entry.point.y + entry.facing.y * depth,
        },
        facing: entry.facing,
      };
    case "left":
      return {
        point: { x: centre.x + (left.x * width) / 2, y: centre.y + (left.y * width) / 2 },
        facing: left,
      };
    case "right":
      return {
        point: { x: centre.x - (left.x * width) / 2, y: centre.y - (left.y * width) / 2 },
        facing: { x: -left.x, y: -left.y },
      };
  }
}

/** The wall on a floor that a point lies on, and how far along it. */
export function wallAt(
  house: House,
  floorId: string,
  p: Point,
): { wall: Wall; at: number } | undefined {
  for (const wall of wallsOnFloor(house, floorId)) {
    const length = wallLength(wall);
    if (length === 0) continue;
    const d = { x: (wall.end.x - wall.start.x) / length, y: (wall.end.y - wall.start.y) / length };
    const at = (p.x - wall.start.x) * d.x + (p.y - wall.start.y) * d.y;
    const off = Math.abs((p.x - wall.start.x) * d.y - (p.y - wall.start.y) * d.x);
    if (off < 0.05 && at > -0.01 && at < length + 0.01) return { wall, at };
  }
  return undefined;
}

/** Puts a door or window into the wall a point lies on, centred there. */
function putIn(house: House, floorId: string, p: Point, kind: OpeningKind): House {
  const found = wallAt(house, floorId, p);
  return found ? addOpeningToWall(house, found.wall.id, kind, { at: found.at }).house : house;
}

export interface WalkRoom {
  readonly use: RoomUse;
  readonly name: LocalizedName;
  readonly width: number;
  readonly depth: number;
  /** Walls with a window, as seen from the door. */
  readonly windows: readonly Side[];
}

/**
 * Adds the room in front of the door (#178): its walls, shared with rooms
 * already there; the door it was entered by; a window in the middle of each
 * wall named. The plan moves to stay in positive metres; `by` says how far,
 * so places kept elsewhere can follow. Returns the new house and the room's id.
 */
export function addWalkRoom(
  house: House,
  floorId: string,
  entry: Entry,
  room: WalkRoom,
  newName: (n: number) => LocalizedName,
): { house: House; roomId?: string; by: Point } {
  const added = addRoom(
    house,
    floorId,
    roomRect(entry, room.width, room.depth),
    { name: room.name, use: room.use },
    newName,
  );
  if (!added.roomId) return { house, by: { x: 0, y: 0 } };
  let next = putIn(added.house, floorId, entry.point, "door");
  for (const side of room.windows) {
    next = putIn(next, floorId, wallMiddle(entry, room.width, room.depth, side).point, "window");
  }
  const shifted = shiftOntoPlan(next);
  return { house: shifted.house, roomId: added.roomId, by: shifted.by };
}

/** A place moved by `by`, after the plan moved. */
export const moveEntry = (entry: Entry, by: Point): Entry => ({
  point: { x: entry.point.x + by.x, y: entry.point.y + by.y },
  facing: entry.facing,
});
