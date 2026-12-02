import {
  roomOutline,
  type House,
  type LocalizedName,
  type Opening,
  type Point,
  type Wall,
} from "./model.ts";
import {
  MIN_OPENING,
  MIN_WALL,
  placeOpeningInWall,
  roomsFromWalls,
  setOpeningProperties,
  setWallProperties,
  shiftSideWalls,
  signedArea,
  wallLength,
} from "./plan-edit.ts";

/**
 * Measuring a room as it stands (#270): the lengths a person can take with a
 * tape or a laser meter, the clear distances between wall surfaces, and how
 * each one changes the plan. The plan keeps walls by their centre lines; the
 * wall thickness turns one into the other.
 */

/** One straight side of a room, between two corners of its outline. */
export interface RoomWallSide {
  readonly index: number;
  /** The corners at the wall centre lines, in the outline's order. */
  readonly start: Point;
  readonly end: Point;
  /** Unit vector from start to end, and the one out of the room. */
  readonly dir: Point;
  readonly out: Point;
  /** The walls along this side. */
  readonly walls: readonly Wall[];
  /** Where the wall surfaces begin and end along the side, in metres from `start`. */
  readonly from: number;
  readonly to: number;
  /** The doors, windows and passages in it, in order from `start`, in metres from `start`. */
  readonly openings: readonly {
    readonly opening: Opening;
    readonly near: number;
    readonly far: number;
  }[];
}

/** A length that can be measured in a room. */
export type RoomMeasure =
  /** A wall's clear length, surface to surface. */
  | { readonly kind: "side"; readonly side: number }
  /**
   * The clear distance along a side before opening `before` (from the previous
   * opening or the corner), or after the last one to the corner (`before` absent).
   */
  | { readonly kind: "gap"; readonly side: number; readonly before?: string }
  | { readonly kind: "width"; readonly side: number; readonly opening: string }
  | { readonly kind: "height"; readonly opening: string }
  | { readonly kind: "sill"; readonly opening: string }
  | { readonly kind: "roomHeight" };

/** A measure with its value in metres, as the plan has it now, and the line it spans. */
export interface MeasureValue {
  readonly measure: RoomMeasure;
  readonly value: number;
  /** Where it lies on the plan, for drawing (heights have none). */
  readonly line?: { readonly a: Point; readonly b: Point; readonly out: Point };
}

const TOLERANCE = 0.02;
const round = (n: number): number => Math.round(n * 1000) / 1000;
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;
const cross = (a: Point, b: Point): number => a.x * b.y - a.y * b.x;
const along = (p: Point, from: Point, dir: Point, by: number): Point => ({
  x: p.x + dir.x * by,
  y: p.y + dir.y * by,
});
const unit = (v: Point): Point => {
  const length = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / length, y: v.y / length };
};

/** The outline without corners where it runs straight on. */
function corners(outline: readonly Point[]): Point[] {
  const kept = outline.filter((p, i) => {
    const before = outline[(i + outline.length - 1) % outline.length] ?? p;
    const after = outline[(i + 1) % outline.length] ?? p;
    const a = sub(p, before);
    const b = sub(after, p);
    const length = Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y);
    return length > 0 && Math.abs(cross(a, b)) / length > 0.01;
  });
  return kept.length >= 3 ? kept : [...outline];
}

/** The walls lying on the line a→b within its span. */
function wallsOn(house: House, floorId: string, a: Point, b: Point): Wall[] {
  const dir = unit(sub(b, a));
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const on = (p: Point) => {
    const v = sub(p, a);
    const t = dot(v, dir);
    return Math.abs(cross(dir, v)) <= TOLERANCE && t >= -TOLERANCE && t <= length + TOLERANCE;
  };
  return (house.apartment.walls ?? []).filter(
    (w) => w.floorId === floorId && wallLength(w) > 0.005 && on(w.start) && on(w.end),
  );
}

/** The sides of a room, each with its walls, wall surfaces and openings (#270). */
export function roomSides(house: House, roomId: string): RoomWallSide[] {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  if (!room) return [];
  const points = corners(roomOutline(room));
  // Clockwise on the plan (y down) has a positive signed area; out is then to the left of dir.
  const clockwise = signedArea(points) > 0;
  const raw = points.map((start, index) => {
    const end = points[(index + 1) % points.length] ?? start;
    const dir = unit(sub(end, start));
    const out = clockwise ? { x: dir.y, y: -dir.x } : { x: -dir.y, y: dir.x };
    return { index, start, end, dir, out, walls: wallsOn(house, room.floorId, start, end) };
  });
  const thickness = (walls: readonly Wall[]) =>
    walls.length ? Math.max(...walls.map((w) => w.thickness ?? 0.12)) / 2 : 0;
  return raw.map((side, i) => {
    const before = raw[(i + raw.length - 1) % raw.length] ?? side;
    const after = raw[(i + 1) % raw.length] ?? side;
    const length = Math.hypot(side.end.x - side.start.x, side.end.y - side.start.y);
    // At a corner that points out of the room the surface starts inside it; at one that points in, beyond.
    const inset = (other: typeof side, ahead: number) => {
      const sine = Math.abs(cross(side.dir, other.dir)) || 1;
      const outward = dot(other.out, side.dir);
      return (thickness(other.walls) / sine) * (outward * ahead < 0 ? 1 : -1);
    };
    const from = inset(before, 1);
    const to = length - inset(after, -1);
    const ids = new Set(side.walls.map((w) => w.id));
    const openings = (house.apartment.openings ?? [])
      .filter((o) => o.wallId && ids.has(o.wallId))
      .map((opening) => {
        const a = dot(sub(opening.start, side.start), side.dir);
        const b = dot(sub(opening.end, side.start), side.dir);
        return { opening, near: Math.min(a, b), far: Math.max(a, b) };
      })
      .sort((p, q) => p.near - q.near);
    return { ...side, from, to, openings };
  });
}

/** The room's height: the highest of its walls, 2.5 m where none has one; undefined without walls. */
function roomHeight(sides: readonly RoomWallSide[]): number | undefined {
  const walls = sides.flatMap((s) => s.walls);
  if (walls.length === 0) return undefined;
  const heights = walls.flatMap((w) => (w.height ? [w.height] : []));
  return heights.length ? Math.max(...heights) : 2.5;
}

/**
 * Everything that can be measured in a room, side by side from the outline's
 * first corner: each side's clear length, then along it the gaps and widths of
 * its doors and windows; then the heights.
 */
export function roomMeasures(house: House, roomId: string): MeasureValue[] {
  const sides = roomSides(house, roomId);
  const result: MeasureValue[] = [];
  for (const side of sides) {
    // The surface line, a little into the room, where the chips go.
    const inner = (t: number): Point => along(side.start, side.start, side.dir, t);
    const line = (a: number, b: number) => ({ a: inner(a), b: inner(b), out: side.out });
    result.push({
      measure: { kind: "side", side: side.index },
      value: round(side.to - side.from),
      line: line(side.from, side.to),
    });
    let at = side.from;
    for (const { opening, near, far } of side.openings) {
      result.push({
        measure: { kind: "gap", side: side.index, before: opening.id },
        value: round(near - at),
        line: line(at, near),
      });
      result.push({
        measure: { kind: "width", side: side.index, opening: opening.id },
        value: round(far - near),
        line: line(near, far),
      });
      at = far;
    }
    if (side.openings.length) {
      result.push({
        measure: { kind: "gap", side: side.index },
        value: round(side.to - at),
        line: line(at, side.to),
      });
    }
  }
  const seen = new Set<string>();
  for (const side of sides) {
    for (const { opening } of side.openings) {
      if (seen.has(opening.id)) continue;
      seen.add(opening.id);
      if (opening.kind === "opening" && opening.height === undefined) continue;
      if (opening.height !== undefined || opening.kind !== "opening")
        result.push({
          measure: { kind: "height", opening: opening.id },
          value: opening.height ?? (opening.kind === "window" ? 1.2 : 2),
        });
      if (opening.kind === "window")
        result.push({
          measure: { kind: "sill", opening: opening.id },
          value: opening.sillHeight ?? 0.9,
        });
    }
  }
  const height = roomHeight(sides);
  if (height !== undefined) result.push({ measure: { kind: "roomHeight" }, value: height });
  return result;
}

/** Whether two measures are the same one. */
export function sameMeasure(a: RoomMeasure, b: RoomMeasure): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Moves the walls along side `index` of a room out (positive `by`) or in,
 * across their line; the walls meeting them stretch along and a room next
 * door follows. Then the rooms are found again. Refused (the same house) as
 * `moveRoomSide` is.
 */
export function moveRoomSideAt(
  house: House,
  roomId: string,
  index: number,
  by: number,
  newName: (n: number) => LocalizedName,
): House {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  const side = roomSides(house, roomId)[index];
  if (!room || !side || side.walls.length === 0 || !Number.isFinite(by)) return house;
  const moved = shiftSideWalls(house, room.floorId, side.walls, side.out, by);
  if (!moved) return house;
  // The room's outline moves with the side, so it is found again as itself.
  const outline = roomOutline(room).map((p) => {
    const v = sub(p, side.start);
    return Math.abs(cross(side.dir, v)) <= TOLERANCE ? along(p, p, side.out, by) : p;
  });
  const withOutline: House = {
    ...moved,
    apartment: {
      ...moved.apartment,
      rooms: moved.apartment.rooms.map((r) => (r.id === roomId ? { ...r, outline } : r)),
    },
  };
  return roomsFromWalls(withOutline, room.floorId, newName).house;
}

/** Puts an opening at `near`…`near + width` along a side, in metres from the side's start. */
function placeAlong(
  house: House,
  side: RoomWallSide,
  openingId: string,
  near: number,
  width: number,
) {
  const opening = side.openings.find((o) => o.opening.id === openingId)?.opening;
  const wall = side.walls.find((w) => w.id === opening?.wallId);
  if (!opening || !wall || width < MIN_OPENING) return house;
  const startAt = dot(sub(wall.start, side.start), side.dir);
  const forward = dot(sub(wall.end, wall.start), side.dir) > 0;
  const offset = forward ? near - startAt : startAt - (near + width);
  if (offset < -0.005 || offset + width > wallLength(wall) + 0.005) return house;
  return placeOpeningInWall(house, openingId, { offset: Math.max(0, offset), width });
}

/**
 * Gives a measure a new value in metres (#270). A side's length moves the
 * side at its end (the next one round the room); a gap moves the door or
 * window after it (the last gap: the one before it); a width keeps the edge
 * nearer the side's start; heights change the opening or the room's walls.
 * Values that do not fit leave the house as it is.
 */
export function setRoomMeasure(
  house: House,
  roomId: string,
  measure: RoomMeasure,
  value: number,
  newName: (n: number) => LocalizedName,
): House {
  if (!Number.isFinite(value) || value < 0) return house;
  const sides = roomSides(house, roomId);
  switch (measure.kind) {
    case "side": {
      const side = sides[measure.side];
      const next = sides[(measure.side + 1) % sides.length];
      if (!side || !next || value < MIN_WALL) return house;
      const change = value - (side.to - side.from);
      if (Math.abs(change) < 0.0005) return house;
      // The next side moves across its own line; how much depends on the corner's angle.
      const factor = dot(side.dir, next.out);
      if (Math.abs(factor) < 0.2) return house;
      return moveRoomSideAt(house, roomId, next.index, change / factor, newName);
    }
    case "gap": {
      const side = sides[measure.side];
      if (!side) return house;
      const list = side.openings;
      if (measure.before === undefined) {
        const last = list.at(-1);
        if (!last) return house;
        const width = last.far - last.near;
        return placeAlong(house, side, last.opening.id, side.to - value - width, width);
      }
      const i = list.findIndex((o) => o.opening.id === measure.before);
      const target = list[i];
      if (!target) return house;
      const start = i === 0 ? side.from : (list[i - 1]?.far ?? side.from);
      return placeAlong(house, side, target.opening.id, start + value, target.far - target.near);
    }
    case "width": {
      const side = sides[measure.side];
      const target = side?.openings.find((o) => o.opening.id === measure.opening);
      if (!side || !target) return house;
      return placeAlong(house, side, target.opening.id, target.near, value);
    }
    case "height":
      return value > 0 ? setOpeningProperties(house, measure.opening, { height: value }) : house;
    case "sill":
      return setOpeningProperties(house, measure.opening, { sillHeight: value });
    case "roomHeight": {
      if (value <= 0) return house;
      let next = house;
      for (const wall of new Map(sides.flatMap((s) => s.walls.map((w) => [w.id, w]))).values())
        next = setWallProperties(next, wall.id, { height: value });
      return next;
    }
  }
}
