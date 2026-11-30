/**
 * Puts separately scanned rooms together into one floor plan (issue #32):
 * place a room next to a neighbour, snap it onto the neighbouring walls, and
 * join the walls and doors that two rooms share.
 */
import {
  boundingRect,
  roomOutline,
  type House,
  type LocalizedName,
  type Opening,
  type Point,
  type Wall,
} from "@domusvox/core";
import { distance, mm, toSegment } from "./geometry.ts";
import { addScannedRoom, placeScanRoom, type PlaceOptions } from "./house.ts";
import type { ScanRoom } from "./roomplan.ts";

/** Where a room goes, as seen on the floor plan. */
export type Side = "left" | "right" | "above" | "below";
/** Which ends of the two rooms line up along the side they share. */
export type Align = "start" | "centre" | "end";

export interface NextTo {
  /** The room the new room is placed against. */
  readonly neighbourId: string;
  readonly side: Side;
  /** Default "start": top edges line up for left/right, left edges for above/below. */
  readonly align?: Align;
  readonly quarterTurns?: number;
}

/**
 * Where a scan goes when it is placed against a neighbour. Room outlines run
 * along wall centre lines, so touching outlines share their wall.
 * Works without a pointer: a room is placed by naming its neighbour and side.
 */
export function placeNextTo(house: House, scan: ScanRoom, nextTo: NextTo): PlaceOptions {
  const neighbour = house.apartment.rooms.find((r) => r.id === nextTo.neighbourId);
  if (!neighbour) throw new Error(`There is no room with the id "${nextTo.neighbourId}".`);
  const quarterTurns = nextTo.quarterTurns ?? 0;
  const own = boundingRect(placeScanRoom(scan, { at: { x: 0, y: 0 }, quarterTurns }).outline);
  const n = boundingRect(roomOutline(neighbour));
  const along = (start: number, length: number, size: number): number => {
    switch (nextTo.align ?? "start") {
      case "start":
        return start;
      case "centre":
        return start + (length - size) / 2;
      case "end":
        return start + length - size;
    }
  };
  const horizontal = nextTo.side === "left" || nextTo.side === "right";
  const x = horizontal
    ? nextTo.side === "right"
      ? n.x + n.width
      : n.x - own.width
    : along(n.x, n.width, own.width);
  const y = horizontal
    ? along(n.y, n.depth, own.depth)
    : nextTo.side === "below"
      ? n.y + n.depth
      : n.y - own.depth;
  return { at: { x: mm(x), y: mm(y) }, quarterTurns };
}

const onlyIn = (roomId: string) => (part: { roomIds: readonly string[] }) =>
  part.roomIds.length === 1 && part.roomIds[0] === roomId;

/**
 * Moves a room with its own walls, doors and windows and the devices placed
 * in it. Walls it shares with another room stay where they are.
 */
export function moveRoom(house: House, roomId: string, offset: Point): House {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  if (!room) throw new Error(`There is no room with the id "${roomId}".`);
  if (offset.x === 0 && offset.y === 0) return house;
  const move = (p: Point): Point => ({ x: mm(p.x + offset.x), y: mm(p.y + offset.y) });
  const own = onlyIn(roomId);
  return {
    ...house,
    apartment: {
      ...house.apartment,
      rooms: house.apartment.rooms.map((r) =>
        r.id === roomId
          ? {
              ...r,
              area: { ...r.area, x: mm(r.area.x + offset.x), y: mm(r.area.y + offset.y) },
              ...(r.outline ? { outline: r.outline.map(move) } : {}),
            }
          : r,
      ),
      ...(house.apartment.walls && {
        walls: house.apartment.walls.map((w) =>
          own(w) ? { ...w, start: move(w.start), end: move(w.end) } : w,
        ),
      }),
      ...(house.apartment.openings && {
        openings: house.apartment.openings.map((o) =>
          own(o) ? { ...o, start: move(o.start), end: move(o.end) } : o,
        ),
      }),
      ...(house.apartment.furniture && {
        furniture: house.apartment.furniture.map((f) =>
          f.roomId === roomId ? { ...f, footprint: f.footprint.map(move) } : f,
        ),
      }),
    },
    household: {
      ...house.household,
      devices: house.household.devices.map((d) =>
        d.roomId === roomId && d.position ? { ...d, position: move(d.position) } : d,
      ),
    },
  };
}

interface Edge {
  readonly start: Point;
  readonly end: Point;
}

const edgesOf = (outline: readonly Point[]): Edge[] =>
  outline.map((start, i) => ({ start, end: outline[(i + 1) % outline.length] ?? start }));

/** Length two ranges overlap, e.g. two horizontal edges seen from above. */
const overlap = (a1: number, a2: number, b1: number, b2: number): number =>
  Math.min(Math.max(a1, a2), Math.max(b1, b2)) - Math.max(Math.min(a1, a2), Math.min(b1, b2));

const AXIS = 0.05; // an edge counts as horizontal or vertical within 5 cm per metre

/**
 * How far a room must move so its edges lie on the nearest edges of the other
 * rooms on its floor, at most `tolerance` metres in each direction. Edges
 * snap when they run side by side, or when one continues the other (an outer
 * wall running on past two rooms).
 */
export function snapOffset(house: House, roomId: string, tolerance = 0.3): Point {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  if (!room) throw new Error(`There is no room with the id "${roomId}".`);
  const others = house.apartment.rooms
    .filter((r) => r.floorId === room.floorId && r.id !== roomId)
    .flatMap((r) => edgesOf(roomOutline(r)));
  let dx: number | undefined;
  let dy: number | undefined;
  const closer = (best: number | undefined, offset: number) =>
    Math.abs(offset) <= tolerance && (best === undefined || Math.abs(offset) < Math.abs(best))
      ? offset
      : best;
  for (const e of edgesOf(roomOutline(room))) {
    const length = distance(e.start, e.end);
    if (length === 0) continue;
    const horizontal = Math.abs(e.end.y - e.start.y) <= AXIS * length;
    const vertical = Math.abs(e.end.x - e.start.x) <= AXIS * length;
    for (const o of others) {
      const otherLength = distance(o.start, o.end);
      if (otherLength === 0) continue;
      if (horizontal && Math.abs(o.end.y - o.start.y) <= AXIS * otherLength) {
        if (overlap(e.start.x, e.end.x, o.start.x, o.end.x) < -tolerance) continue;
        dy = closer(dy, (o.start.y + o.end.y) / 2 - (e.start.y + e.end.y) / 2);
      } else if (vertical && Math.abs(o.end.x - o.start.x) <= AXIS * otherLength) {
        if (overlap(e.start.y, e.end.y, o.start.y, o.end.y) < -tolerance) continue;
        dx = closer(dx, (o.start.x + o.end.x) / 2 - (e.start.x + e.end.x) / 2);
      }
    }
  }
  return { x: mm(dx ?? 0), y: mm(dy ?? 0) };
}

/** Moves a room onto the nearest edges of its neighbours (see snapOffset). */
export function snapRoom(house: House, roomId: string, tolerance = 0.3): House {
  return moveRoom(house, roomId, snapOffset(house, roomId, tolerance));
}

/** Whether two segments run along each other: parallel, close, and side by side. */
function alongEachOther(a: Edge, b: Edge, tolerance: number, minShare: number): boolean {
  const la = distance(a.start, a.end);
  const lb = distance(b.start, b.end);
  if (la === 0 || lb === 0) return false;
  const cross =
    ((a.end.x - a.start.x) * (b.end.y - b.start.y) -
      (a.end.y - a.start.y) * (b.end.x - b.start.x)) /
    (la * lb);
  if (Math.abs(cross) > 0.05) return false;
  // Distance from the line through a (not just the segment), and where along a.
  const lineDistance = (p: Point) =>
    Math.abs(
      (a.end.x - a.start.x) * (p.y - a.start.y) - (a.end.y - a.start.y) * (p.x - a.start.x),
    ) / la;
  if (lineDistance(b.start) > tolerance || lineDistance(b.end) > tolerance) return false;
  const s = toSegment(b.start, a.start, a.end);
  const e = toSegment(b.end, a.start, a.end);
  const shared = (Math.min(1, Math.max(s.t, e.t)) - Math.max(0, Math.min(s.t, e.t))) * la;
  return shared >= minShare * Math.min(la, lb);
}

const union = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])];

/**
 * Joins walls and openings that two rooms on a floor share, after rooms from
 * separate scans were placed next to each other: a wall between two rooms is
 * kept once with both rooms, and so is a door both scans saw. A door in a
 * shared wall connects both rooms.
 */
export function joinSharedParts(house: House, floorId: string, tolerance = 0.12): House {
  const walls = house.apartment.walls ?? [];
  const openings = house.apartment.openings ?? [];
  // Longest first, so a long hallway wall absorbs the shorter walls along it.
  const byLength = walls
    .filter((w) => w.floorId === floorId)
    .sort((a, b) => distance(b.start, b.end) - distance(a.start, a.end));
  const kept: Wall[] = [];
  const replacedBy = new Map<string, string>();
  for (const wall of byLength) {
    const i = kept.findIndex(
      (k) =>
        !wall.roomIds.every((id) => k.roomIds.includes(id)) &&
        alongEachOther(k, wall, tolerance, 0.5),
    );
    const target = kept[i];
    if (i < 0 || !target) {
      kept.push(wall);
      continue;
    }
    kept[i] = { ...target, roomIds: union(target.roomIds, wall.roomIds) };
    replacedBy.set(wall.id, target.id);
  }
  const wallById = new Map(kept.map((w) => [w.id, w]));
  const middle = (o: Opening) => ({ x: (o.start.x + o.end.x) / 2, y: (o.start.y + o.end.y) / 2 });
  // Each joined opening with the rooms whose scans saw it.
  const joined: { opening: Opening; seenFrom: readonly string[] }[] = [];
  for (const opening of openings) {
    if (opening.floorId !== floorId) {
      joined.push({ opening, seenFrom: opening.roomIds });
      continue;
    }
    const wallId = opening.wallId && (replacedBy.get(opening.wallId) ?? opening.wallId);
    const wall = wallId ? wallById.get(wallId) : undefined;
    // Keep the wall reference only while that wall still exists.
    const rest: { -readonly [K in keyof Opening]?: Opening[K] } = { ...opening };
    delete rest.wallId;
    const placed: Opening = {
      ...(rest as Opening),
      ...(wall ? { wallId: wall.id } : {}),
      roomIds: union(opening.roomIds, wall?.roomIds ?? []),
    };
    const twin = joined.find(
      ({ opening: o, seenFrom }) =>
        o.floorId === floorId &&
        o.kind === placed.kind &&
        !opening.roomIds.some((id) => seenFrom.includes(id)) &&
        distance(middle(o), middle(placed)) <= Math.max(0.3, tolerance) &&
        alongEachOther(o, placed, tolerance, 0.5),
    );
    if (twin) {
      twin.opening = { ...twin.opening, roomIds: union(twin.opening.roomIds, placed.roomIds) };
      twin.seenFrom = union(twin.seenFrom, opening.roomIds);
    } else joined.push({ opening: placed, seenFrom: opening.roomIds });
  }
  return {
    ...house,
    apartment: {
      ...house.apartment,
      walls: [...walls.filter((w) => w.floorId !== floorId), ...kept],
      openings: joined.map((j) => j.opening),
    },
  };
}

export interface AddRoomNextTo extends NextTo {
  readonly floorId: string;
  readonly roomId: string;
  readonly name: LocalizedName;
  /** How far the room may move to snap onto its neighbours, in metres (default 0.3). */
  readonly snap?: number;
}

/**
 * Adds a separately scanned room next to a room already in the house: placed
 * against the neighbour, snapped onto the walls around it, and with shared
 * walls and doors joined.
 */
export function addRoomNextTo(house: House, scan: ScanRoom, options: AddRoomNextTo): House {
  const at = placeNextTo(house, scan, options);
  const added = addScannedRoom(house, scan, { ...options, ...at });
  const snapped = snapRoom(added, options.roomId, options.snap ?? 0.3);
  return joinSharedParts(snapped, options.floorId);
}
