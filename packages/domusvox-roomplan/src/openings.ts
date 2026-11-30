/**
 * Adds a window, door or opening to a room by naming the side of the room it
 * is on, its width and, if wanted, how far it is from the corner. Works for
 * rooms drawn as rectangles as well as for scanned outlines, without drawing
 * (issue #11): the plan's north is up.
 */
import {
  openRing,
  roomOutline,
  roomsOnFloor,
  type House,
  type Opening,
  type OpeningKind,
  type Point,
} from "@domusvox/core";
import { mm, toSegment } from "./geometry.ts";

export type RoomSide = "north" | "east" | "south" | "west";

/** The way out of the room for each side, on the plan (y points south). */
const OUTWARD: Readonly<Record<RoomSide, Point>> = {
  north: { x: 0, y: -1 },
  east: { x: 1, y: 0 },
  south: { x: 0, y: 1 },
  west: { x: -1, y: 0 },
};

export interface NewOpening {
  readonly kind: OpeningKind;
  readonly side: RoomSide;
  /** Width in metres. */
  readonly width: number;
  /**
   * From the western end (north and south sides) or the northern end (east and
   * west sides) of the wall to the opening, in metres; centred if missing.
   */
  readonly offset?: number;
  readonly height?: number;
  readonly sillHeight?: number;
}

export type AddOpeningProblem = "no-room" | "no-side" | "too-wide";

/** Usual sizes, used when nothing else is known. */
const HEIGHT: Readonly<Record<OpeningKind, number>> = { door: 2.01, window: 1.26, opening: 2.01 };
const SILL: Readonly<Record<OpeningKind, number>> = { door: 0, window: 0.9, opening: 0 };
/** Another room counts as behind the wall when its edge is this close (metres). */
const NEIGHBOUR = 0.4;

/** The longest edge of an outline that faces `side` (within 45 degrees), going west-east or north-south. */
function edgeFacing(outline: readonly Point[], side: RoomSide): [Point, Point] | undefined {
  const ring = openRing(outline);
  const area = ring.reduce((s, p, i) => {
    const q = ring[(i + 1) % ring.length] ?? p;
    return s + p.x * q.y - q.x * p.y;
  }, 0);
  const out = OUTWARD[side];
  let best: { edge: [Point, Point]; length: number } | undefined;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.1) return;
    // Outward normal: to the right of the edge when the ring runs clockwise on the plan.
    const n =
      area > 0
        ? { x: (b.y - a.y) / length, y: -(b.x - a.x) / length }
        : { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
    if (n.x * out.x + n.y * out.y < Math.SQRT1_2) return;
    if (!best || length > best.length) best = { edge: [a, b], length };
  });
  if (!best) return undefined;
  const [a, b] = best.edge;
  // Measured from the west end, or from the north end for an east or west side.
  const fromWest = side === "north" || side === "south";
  const swap = fromWest ? a.x > b.x : a.y > b.y;
  return swap ? [b, a] : [a, b];
}

/**
 * Adds a window, door or opening to a room. A door or opening on a wall that
 * another room shares belongs to both rooms. Returns a problem instead if the
 * room has no side that way or the wall is too short.
 */
export function addOpening(
  house: House,
  roomId: string,
  input: NewOpening,
): { house: House; opening: Opening } | { problem: AddOpeningProblem } {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  if (!room) return { problem: "no-room" };
  const edge = edgeFacing(roomOutline(room), input.side);
  if (!edge) return { problem: "no-side" };
  const [a, b] = edge;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (input.width <= 0 || input.width > length - 0.1) return { problem: "too-wide" };
  const from = Math.min(
    Math.max(input.offset ?? (length - input.width) / 2, 0.05),
    length - input.width - 0.05,
  );
  const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const at = (s: number): Point => ({ x: mm(a.x + u.x * s), y: mm(a.y + u.y * s) });
  const start = at(from);
  const end = at(from + input.width);
  const middle = at(from + input.width / 2);
  // The room on the other side of this wall, if any.
  const neighbour = roomsOnFloor(house, room.floorId).find((other) => {
    if (other.id === room.id) return false;
    const ring = openRing(roomOutline(other));
    return ring.some((p, i) => {
      const q = ring[(i + 1) % ring.length] ?? p;
      return toSegment(middle, p, q).distance <= NEIGHBOUR;
    });
  });
  const roomIds = neighbour && input.kind !== "window" ? [room.id, neighbour.id] : [room.id];
  // A wall the room already has along this side, if one is there.
  const wall = (house.apartment.walls ?? []).find(
    (w) =>
      w.floorId === room.floorId &&
      toSegment(start, w.start, w.end).distance < 0.1 &&
      toSegment(end, w.start, w.end).distance < 0.1,
  );
  const taken = new Set((house.apartment.openings ?? []).map((o) => o.id));
  let id = `${room.id}-${input.kind}`;
  for (let n = 2; taken.has(id); n++) id = `${room.id}-${input.kind}-${n}`;
  const opening: Opening = {
    id,
    floorId: room.floorId,
    kind: input.kind,
    roomIds,
    ...(wall ? { wallId: wall.id } : {}),
    start,
    end,
    height: input.height ?? HEIGHT[input.kind],
    sillHeight: input.sillHeight ?? SILL[input.kind],
  };
  return {
    house: {
      ...house,
      apartment: { ...house.apartment, openings: [...(house.apartment.openings ?? []), opening] },
    },
    opening,
  };
}
