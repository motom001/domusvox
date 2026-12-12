import {
  boundingRect,
  reattachSensors,
  roomOutline,
  type House,
  type LocalizedName,
  type Opening,
  type OpeningKind,
  type Point,
  type Rect,
  type Room,
  type RoomUse,
  type Wall,
  wallsOnFloor,
} from "./model.ts";
import { withPlacedRooms } from "./placed-room.ts";
import { pointInPolygon } from "./site.ts";

/**
 * Editing walls on a floor plan (#139, #140). Every function takes a house and
 * returns a new one; nothing is changed in place, so each step can be undone
 * by keeping the house before it (see `History`).
 *
 * Walls stay what the model already knows: straight centre lines with a start
 * and an end. Two walls are connected where their ends lie on the same point
 * (within `SAME_POINT`), so dragging that corner moves both.
 */

/** Points closer than this, in metres, are the same corner. */
export const SAME_POINT = 0.005;

/** Shortest wall that can be drawn, in metres. */
export const MIN_WALL = 0.1;

/** How far a corner may be from a target and still snap to it, in metres, unless given. */
export const SNAP_DISTANCE = 0.25;

/** Thickness of a newly drawn wall, in metres, unless given. */
export const NEW_WALL_THICKNESS = 0.12;

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const samePoint = (a: Point, b: Point): boolean => distance(a, b) <= SAME_POINT;
const round = (n: number): number => Math.round(n * 1000) / 1000;
const roundPoint = (p: Point): Point => ({ x: round(p.x), y: round(p.y) });

export function wallLength(wall: Pick<Wall, "start" | "end">): number {
  return distance(wall.start, wall.end);
}

/** The point on a segment nearest to `p`, and how far along the segment it lies (0 to 1). */
export function nearestOnSegment(p: Point, a: Point, b: Point): { point: Point; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return { point: a, t: 0 };
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return { point: { x: a.x + t * dx, y: a.y + t * dy }, t };
}

/** What a point snapped to, so the plan can mark it and say it in words. */
export type SnapKind = "corner" | "wall" | "outline-corner" | "outline" | "straight" | "none";

export interface Snap {
  readonly point: Point;
  readonly kind: SnapKind;
  /** The wall snapped to, for "corner" and "wall". */
  readonly wallId?: string;
}

export interface SnapOptions {
  /** The house outline in plan metres, e.g. from public data. */
  readonly outline?: readonly Point[];
  /** Snap distance in metres. */
  readonly distance?: number;
  /** The other end of the wall being drawn: lines up with it when nearly straight. */
  readonly from?: Point;
  /** Walls to leave out, e.g. the one being moved. */
  readonly ignore?: readonly string[];
}

/**
 * Where a point lands when placed near something: wall corners first, then
 * corners of the house outline, then a point on a wall or on the outline, then
 * a straight line (horizontal or vertical) from `from`. Otherwise it stays.
 */
export function snapPoint(
  house: House,
  floorId: string,
  p: Point,
  options: SnapOptions = {},
): Snap {
  const reach = options.distance ?? SNAP_DISTANCE;
  const ignore = new Set(options.ignore ?? []);
  const walls = floorWalls(house, floorId).filter((w) => !ignore.has(w.id));
  const outline = options.outline ?? [];

  const nearest = (candidates: readonly Snap[]): Snap | undefined => {
    let best: Snap | undefined;
    let bestDistance = reach;
    for (const snap of candidates) {
      const d = distance(p, snap.point);
      if (d <= bestDistance) {
        best = snap;
        bestDistance = d;
      }
    }
    return best;
  };

  const corners = walls.flatMap((wall): Snap[] => [
    { point: wall.start, kind: "corner", wallId: wall.id },
    { point: wall.end, kind: "corner", wallId: wall.id },
  ]);
  const outlineCorners = outline.map((corner): Snap => ({ point: corner, kind: "outline-corner" }));
  const onLines = [
    ...walls.map((wall): Snap => ({
      point: nearestOnSegment(p, wall.start, wall.end).point,
      kind: "wall",
      wallId: wall.id,
    })),
    ...outline.map((a, i): Snap => {
      const b = outline[(i + 1) % outline.length] ?? a;
      return { point: nearestOnSegment(p, a, b).point, kind: "outline" };
    }),
  ];
  const hit = nearest(corners) ?? nearest(outlineCorners);
  if (hit) return hit;
  const onLine = nearest(onLines);
  if (onLine) return { ...onLine, point: roundPoint(onLine.point) };
  if (options.from) {
    const { from } = options;
    if (Math.abs(p.y - from.y) <= reach)
      return { point: roundPoint({ x: p.x, y: from.y }), kind: "straight" };
    if (Math.abs(p.x - from.x) <= reach)
      return { point: roundPoint({ x: from.x, y: p.y }), kind: "straight" };
  }
  return { point: p, kind: "none" };
}

function floorWalls(house: House, floorId: string): Wall[] {
  return (house.apartment.walls ?? []).filter((w) => w.floorId === floorId);
}

function newId(house: House, prefix: string): string {
  const used = new Set([
    ...(house.apartment.walls ?? []).map((w) => w.id),
    ...(house.apartment.openings ?? []).map((o) => o.id),
  ]);
  let n = used.size + 1;
  while (used.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

function withWalls(house: House, walls: readonly Wall[], openings?: readonly Opening[]): House {
  // Sensors follow their windows and doors, or keep their place without them.
  return reattachSensors(house, {
    ...house,
    apartment: {
      ...house.apartment,
      walls,
      ...(openings || house.apartment.openings
        ? { openings: openings ?? house.apartment.openings ?? [] }
        : {}),
    },
  });
}

/**
 * How far along a wall an opening starts and ends, in metres from the wall's
 * start, as projected onto the wall's line (not cut off at its ends).
 */
function openingOffsets(opening: Opening, wall: Wall): { from: number; to: number } {
  const length = wallLength(wall) || 1;
  const along = (p: Point) =>
    ((p.x - wall.start.x) * (wall.end.x - wall.start.x) +
      (p.y - wall.start.y) * (wall.end.y - wall.start.y)) /
    length;
  const a = along(opening.start);
  const b = along(opening.end);
  return { from: Math.min(a, b), to: Math.max(a, b) };
}

/** Puts an opening back on its wall at the same distance from the wall's start, inside the wall. */
function placeOpening(
  opening: Opening,
  offsets: { from: number; to: number },
  wall: Wall,
): Opening {
  const length = wallLength(wall);
  const width = Math.min(offsets.to - offsets.from, length);
  const from = Math.min(Math.max(0, offsets.from), length - width);
  const at = (d: number): Point =>
    roundPoint({
      x: wall.start.x + ((wall.end.x - wall.start.x) * d) / (length || 1),
      y: wall.start.y + ((wall.end.y - wall.start.y) * d) / (length || 1),
    });
  return { ...opening, wallId: wall.id, start: at(from), end: at(from + width) };
}

/**
 * Replaces walls; the openings in them stay where they are, moved onto the
 * changed wall and pushed back inside it where it got shorter.
 */
function replaceWalls(house: House, changed: ReadonlyMap<string, Wall>): House {
  const walls = (house.apartment.walls ?? []).map((w) => changed.get(w.id) ?? w);
  const openings = house.apartment.openings?.map((o) => {
    const next = o.wallId ? changed.get(o.wallId) : undefined;
    return next ? placeOpening(o, openingOffsets(o, next), next) : o;
  });
  return withWalls(house, walls, openings);
}

export interface NewWall {
  readonly floorId: string;
  readonly start: Point;
  readonly end: Point;
  readonly thickness?: number;
  readonly locked?: boolean;
}

/**
 * Adds a wall. An end that lands in the middle of another wall splits that
 * wall there, so the two are connected. Walls shorter than `MIN_WALL`, and a
 * second wall on the same two corners, are refused.
 */
export function addWall(house: House, wall: NewWall): { house: House; wallId?: string } {
  const start = roundPoint(wall.start);
  const end = roundPoint(wall.end);
  if (distance(start, end) < MIN_WALL) return { house };
  const twin = floorWalls(house, wall.floorId).some(
    (w) =>
      (samePoint(w.start, start) && samePoint(w.end, end)) ||
      (samePoint(w.start, end) && samePoint(w.end, start)),
  );
  if (twin) return { house };
  let next = house;
  for (const p of [start, end]) {
    const hit = floorWalls(next, wall.floorId).find((w) => {
      if (samePoint(w.start, p) || samePoint(w.end, p)) return false;
      return distance(nearestOnSegment(p, w.start, w.end).point, p) <= SAME_POINT;
    });
    if (hit) next = splitWall(next, hit.id, p).house;
  }
  const id = newId(next, "wall");
  const added: Wall = {
    id,
    floorId: wall.floorId,
    roomIds: [],
    start,
    end,
    thickness: wall.thickness ?? NEW_WALL_THICKNESS,
    ...(wall.locked ? { locked: true } : {}),
  };
  return { house: withWalls(next, [...(next.apartment.walls ?? []), added]), wallId: id };
}

/**
 * Splits a wall in two at the point nearest to `at`. Its openings go to the
 * piece they lie in; an opening across the cut stays whole in the piece that
 * holds most of it.
 */
export function splitWall(
  house: House,
  wallId: string,
  at: Point,
): { house: House; wallIds?: [string, string] } {
  const wall = house.apartment.walls?.find((w) => w.id === wallId);
  if (!wall) return { house };
  const { point, t } = nearestOnSegment(at, wall.start, wall.end);
  const length = wallLength(wall);
  const cut = t * length;
  if (cut < MIN_WALL || length - cut < MIN_WALL) return { house };
  const middle = roundPoint(point);
  const secondId = newId(house, "wall");
  const first: Wall = { ...wall, end: middle };
  const second: Wall = { ...wall, id: secondId, start: middle };
  const walls = (house.apartment.walls ?? []).flatMap((w) =>
    w.id === wallId ? [first, second] : [w],
  );
  const openings = house.apartment.openings?.map((o) => {
    if (o.wallId !== wallId) return o;
    const { from, to } = openingOffsets(o, wall);
    const piece = (from + to) / 2 <= cut ? first : second;
    return placeOpening(o, openingOffsets(o, piece), piece);
  });
  return { house: withWalls(house, walls, openings), wallIds: [wallId, secondId] };
}

/** Removes a wall with its doors and windows. */
export function deleteWall(house: House, wallId: string): House {
  const walls = (house.apartment.walls ?? []).filter((w) => w.id !== wallId);
  const openings = house.apartment.openings?.filter((o) => o.wallId !== wallId);
  return withWalls(house, walls, openings);
}

/**
 * Moves a corner: every wall end on the floor at `from` goes to `to`, so
 * connected walls follow. Walls that would become shorter than `MIN_WALL` stop it.
 */
export function moveCorner(house: House, floorId: string, from: Point, to: Point): House {
  const target = roundPoint(to);
  const changed = new Map<string, Wall>();
  for (const w of floorWalls(house, floorId)) {
    const start = samePoint(w.start, from) ? target : w.start;
    const end = samePoint(w.end, from) ? target : w.end;
    if (start === w.start && end === w.end) continue;
    if (distance(start, end) < MIN_WALL) return house;
    changed.set(w.id, { ...w, start, end });
  }
  return changed.size ? replaceWalls(house, changed) : house;
}

/** Moves a whole wall by `by`; the walls connected at its ends stretch along. */
export function moveWall(house: House, wallId: string, by: Point): House {
  const wall = house.apartment.walls?.find((w) => w.id === wallId);
  if (!wall) return house;
  const shift = (p: Point) => roundPoint({ x: p.x + by.x, y: p.y + by.y });
  const ends = [wall.start, wall.end];
  const changed = new Map<string, Wall>();
  for (const w of floorWalls(house, wall.floorId)) {
    const start = ends.some((e) => samePoint(e, w.start)) ? shift(w.start) : w.start;
    const end = ends.some((e) => samePoint(e, w.end)) ? shift(w.end) : w.end;
    if (start === w.start && end === w.end) continue;
    if (distance(start, end) < MIN_WALL) return house;
    changed.set(w.id, { ...w, start, end });
  }
  return replaceWalls(house, changed);
}

/**
 * Gives a wall an exact length (#143). The end named by `keep` stays; the
 * other end moves along the wall, and the walls connected there follow.
 */
export function setWallLength(
  house: House,
  wallId: string,
  length: number,
  keep: "start" | "end" = "start",
): House {
  const wall = house.apartment.walls?.find((w) => w.id === wallId);
  if (!wall || !Number.isFinite(length) || length < MIN_WALL) return house;
  const current = wallLength(wall);
  if (current === 0) return house;
  const [fixed, moving] = keep === "start" ? [wall.start, wall.end] : [wall.end, wall.start];
  const to = {
    x: fixed.x + ((moving.x - fixed.x) * length) / current,
    y: fixed.y + ((moving.y - fixed.y) * length) / current,
  };
  return moveCorner(house, wall.floorId, moving, to);
}

/** The corners of the walls on a floor, each once, with the walls that meet there. */
export function wallCorners(house: House, floorId: string): { point: Point; wallIds: string[] }[] {
  const corners: { point: Point; wallIds: string[] }[] = [];
  for (const w of floorWalls(house, floorId)) {
    for (const p of [w.start, w.end]) {
      const known = corners.find((c) => samePoint(c.point, p));
      if (known) known.wallIds.push(w.id);
      else corners.push({ point: p, wallIds: [w.id] });
    }
  }
  return corners;
}

/** Angles up to this far from a right angle count as right, in degrees. */
export const RIGHT_ANGLE_TOLERANCE = 0.5;

/** The angle where two walls meet at a corner. */
export interface CornerAngle {
  readonly point: Point;
  /** The two walls, by id, in the order their directions are measured. */
  readonly wallIds: readonly [string, string];
  /** Unit directions from the corner along each wall. */
  readonly along: readonly [Point, Point];
  /** The angle between them, 0 to 180 degrees. */
  readonly degrees: number;
}

/**
 * The angles at the corners of a floor where exactly two walls meet and do
 * not run on in a straight line. For checking right angles (#139).
 */
export function cornerAngles(house: House, floorId: string): CornerAngle[] {
  const walls = new Map(floorWalls(house, floorId).map((w) => [w.id, w]));
  const result: CornerAngle[] = [];
  for (const corner of wallCorners(house, floorId)) {
    if (corner.wallIds.length !== 2) continue;
    const [a, b] = corner.wallIds.map((id) => walls.get(id));
    if (!a || !b) continue;
    const away = (w: Wall): Point => {
      const far = samePoint(w.start, corner.point) ? w.end : w.start;
      const length = Math.hypot(far.x - corner.point.x, far.y - corner.point.y) || 1;
      return { x: (far.x - corner.point.x) / length, y: (far.y - corner.point.y) / length };
    };
    const da = away(a);
    const db = away(b);
    const cos = Math.max(-1, Math.min(1, da.x * db.x + da.y * db.y));
    const degrees = (Math.acos(cos) * 180) / Math.PI;
    if (degrees > 179) continue;
    result.push({
      point: corner.point,
      wallIds: [a.id, b.id],
      along: [da, db],
      degrees: Math.round(degrees * 10) / 10,
    });
  }
  return result;
}

/**
 * Makes the angle at a corner a right angle: the shorter of the two walls
 * turns about the corner, keeping its length; walls at its far end follow.
 * Unchanged if the corner has not exactly two walls.
 */
export function squareCorner(house: House, floorId: string, corner: Point): House {
  const angle = cornerAngles(house, floorId).find((c) => samePoint(c.point, corner));
  if (!angle) return house;
  const walls = angle.wallIds.map((id) => house.apartment.walls?.find((w) => w.id === id));
  const [a, b] = walls;
  if (!a || !b) return house;
  const [turning, dir] = wallLength(a) <= wallLength(b) ? [a, angle.along[1]] : [b, angle.along[0]];
  const far = samePoint(turning.start, corner) ? turning.end : turning.start;
  const length = wallLength(turning);
  // The two right angles to the staying wall; take the one nearer to now.
  const options = [
    { x: corner.x - dir.y * length, y: corner.y + dir.x * length },
    { x: corner.x + dir.y * length, y: corner.y - dir.x * length },
  ];
  const [first, second] = options;
  if (!first || !second) return house;
  const to =
    Math.hypot(first.x - far.x, first.y - far.y) <= Math.hypot(second.x - far.x, second.y - far.y)
      ? first
      : second;
  return moveCorner(house, floorId, far, to);
}

/**
 * Makes all nearly right angles on a floor right at once (#315). The walls
 * are turned about their middles onto one common grid (the main direction of
 * the floor and the directions at right angles to it), when they are at most
 * `within` degrees off it; each corner then moves to where its walls meet.
 * Sizes change only as much as the turning needs, and doing it twice changes
 * nothing. Turning one wall after the other at its corners did not close: the
 * plan grew with every press.
 */
export function squareFloor(house: House, floorId: string, within = 15): House {
  const walls = floorWalls(house, floorId).filter((w) => wallLength(w) >= MIN_WALL);
  if (walls.length < 2) return house;
  const quarter = Math.PI / 2;
  // The main direction, weighted by length, folded onto a quarter turn.
  let sx = 0;
  let sy = 0;
  for (const w of walls) {
    const phi = Math.atan2(w.end.y - w.start.y, w.end.x - w.start.x);
    sx += wallLength(w) * Math.cos(4 * phi);
    sy += wallLength(w) * Math.sin(4 * phi);
  }
  const axis = Math.atan2(sy, sx) / 4;
  const limit = (within * Math.PI) / 180;
  // Each wall as a line: a point on it and its unit normal.
  const lines = new Map<string, { p: Point; n: Point; turned: boolean }>();
  for (const w of walls) {
    const phi = Math.atan2(w.end.y - w.start.y, w.end.x - w.start.x);
    const k = Math.round((phi - axis) / quarter);
    const snapped = axis + k * quarter;
    const turned = Math.abs(phi - snapped) <= limit && Math.abs(phi - snapped) > 1e-9;
    const dir = Math.abs(phi - snapped) <= limit ? snapped : phi;
    const p = { x: (w.start.x + w.end.x) / 2, y: (w.start.y + w.end.y) / 2 };
    lines.set(w.id, { p, n: { x: -Math.sin(dir), y: Math.cos(dir) }, turned });
  }
  if (![...lines.values()].some((l) => l.turned)) return house;
  // Where the lines of the walls at a corner meet (least squares for more than two).
  const meet = (corner: Point, ids: readonly string[]): Point => {
    const ls = ids.flatMap((id) => {
      const line = lines.get(id);
      return line ? [line] : [];
    });
    if (!ls.some((l) => l.turned)) return corner;
    let a = 0;
    let b = 0;
    let c = 0;
    let bx = 0;
    let by = 0;
    for (const { p, n } of ls) {
      const d = n.x * p.x + n.y * p.y;
      a += n.x * n.x;
      b += n.x * n.y;
      c += n.y * n.y;
      bx += n.x * d;
      by += n.y * d;
    }
    const det = a * c - b * b;
    if (Math.abs(det) < 1e-6) {
      // The walls run in one direction: move the corner onto their line(s).
      const shift = ls.reduce(
        (sum, { p, n }) => {
          const off = n.x * (p.x - corner.x) + n.y * (p.y - corner.y);
          return { x: sum.x + (n.x * off) / ls.length, y: sum.y + (n.y * off) / ls.length };
        },
        { x: 0, y: 0 },
      );
      return { x: corner.x + shift.x, y: corner.y + shift.y };
    }
    return { x: (c * bx - b * by) / det, y: (a * by - b * bx) / det };
  };
  const moved = wallCorners(house, floorId).map((corner) => ({
    from: corner.point,
    to: roundPoint(meet(corner.point, corner.wallIds)),
  }));
  const at = (p: Point) => moved.find((m) => samePoint(m.from, p))?.to ?? p;
  const changed = new Map<string, Wall>();
  for (const w of floorWalls(house, floorId)) {
    const start = at(w.start);
    const end = at(w.end);
    if (samePoint(start, w.start) && samePoint(end, w.end)) continue;
    if (distance(start, end) < MIN_WALL) return house;
    changed.set(w.id, { ...w, start, end });
  }
  return changed.size ? replaceWalls(house, changed) : house;
}

/**
 * Keeps the plan in positive metres, as the house model asks (#178): when a
 * room, wall or opening lies west or north of 0, everything on the plan (all
 * floors, the site, stairs, lines and risers, device positions) moves east and
 * south by the same amount.
 * Returns the house and how far it moved (0, 0 if it did not).
 */
export function shiftOntoPlan(house: House): { house: House; by: Point } {
  const points = [
    ...house.apartment.rooms.flatMap((r) => [{ x: r.area.x, y: r.area.y }, ...roomOutline(r)]),
    ...(house.apartment.walls ?? []).flatMap((w) => [w.start, w.end]),
    ...(house.apartment.openings ?? []).flatMap((o) => [o.start, o.end]),
  ];
  const minX = Math.min(0, ...points.map((p) => p.x));
  const minY = Math.min(0, ...points.map((p) => p.y));
  if (minX >= -1e-9 && minY >= -1e-9) return { house, by: { x: 0, y: 0 } };
  const by = { x: round(-minX), y: round(-minY) };
  // Every { x, y } in the plan's parts is a plan position (points and the corners of rectangles).
  const move = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(move);
    if (value === null || typeof value !== "object") return value;
    const entries = Object.entries(value).map(([k, v]) => [k, move(v)] as const);
    const out: Record<string, unknown> = Object.fromEntries(entries);
    if (typeof out.x === "number" && typeof out.y === "number") {
      out.x = round(out.x + by.x);
      out.y = round(out.y + by.y);
    }
    return out;
  };
  return {
    house: {
      ...house,
      building: {
        ...house.building,
        ...(house.building.site
          ? { site: move(house.building.site) as typeof house.building.site }
          : {}),
        ...(house.building.stairs
          ? { stairs: move(house.building.stairs) as typeof house.building.stairs }
          : {}),
      },
      apartment: move(house.apartment) as House["apartment"],
      household: move(house.household) as House["household"],
      ...(house.routes ? { routes: move(house.routes) as typeof house.routes } : {}),
      ...(house.risers ? { risers: move(house.risers) as typeof house.risers } : {}),
    },
    by,
  };
}

/** Steps to go back and forward, e.g. for the floor plan editor. */
export interface History<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
}

/** How many steps back are kept. */
export const HISTORY_LIMIT = 100;

export function startHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

/** Records a new state; a state equal to the present one is not a step. */
export function record<T>(history: History<T>, next: T): History<T> {
  if (next === history.present) return history;
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
  };
}

export function undo<T>(history: History<T>): History<T> {
  const previous = history.past.at(-1);
  if (previous === undefined) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redo<T>(history: History<T>): History<T> {
  const [next, ...rest] = history.future;
  if (next === undefined) return history;
  return { past: [...history.past, history.present], present: next, future: rest };
}

/**
 * Walls along the room outlines on a floor, for a plan that has rooms but no
 * walls yet (drawn rooms, the demo house). An edge two rooms share becomes one
 * wall that bounds both; edges are cut where another room's corner lies on them.
 */
export function wallsFromRooms(house: House, floorId: string): House {
  const rooms = house.apartment.rooms.filter((r) => r.floorId === floorId);
  const corners = rooms.flatMap((r) => roomOutline(r));
  const pieces: { start: Point; end: Point; roomIds: string[] }[] = [];
  for (const room of rooms) {
    const outline = roomOutline(room);
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length] ?? a;
      const length = distance(a, b);
      if (length < MIN_WALL) return;
      const cuts = corners
        .map((c) => ({ c, hit: nearestOnSegment(c, a, b) }))
        .filter(
          ({ c, hit }) =>
            distance(hit.point, c) <= SAME_POINT &&
            hit.t * length > SAME_POINT &&
            (1 - hit.t) * length > SAME_POINT,
        )
        .map(({ hit }) => hit.t)
        .sort((x, y) => x - y);
      const stops = [0, ...cuts, 1];
      for (let k = 0; k + 1 < stops.length; k++) {
        const t0 = stops[k] ?? 0;
        const t1 = stops[k + 1] ?? 1;
        if ((t1 - t0) * length < SAME_POINT) continue;
        const start = roundPoint({ x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 });
        const end = roundPoint({ x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 });
        const same = pieces.find(
          (p) =>
            (samePoint(p.start, start) && samePoint(p.end, end)) ||
            (samePoint(p.start, end) && samePoint(p.end, start)),
        );
        if (same) {
          if (!same.roomIds.includes(room.id)) same.roomIds.push(room.id);
        } else pieces.push({ start, end, roomIds: [room.id] });
      }
    });
  }
  let next = house;
  const walls = [...(house.apartment.walls ?? [])];
  for (const piece of pieces) {
    const id = newId(withWalls(next, walls), "wall");
    walls.push({
      id,
      floorId,
      roomIds: piece.roomIds,
      start: piece.start,
      end: piece.end,
      thickness: NEW_WALL_THICKNESS,
    });
    next = withWalls(house, walls);
  }
  // Doors and windows drawn on the room edges, without a wall yet, sit in the new wall
  // under them; without one, other plans (openPlan3D) cannot place them.
  const added = walls.slice((house.apartment.walls ?? []).length);
  const openings = (house.apartment.openings ?? []).map((o) => {
    if (o.wallId !== undefined || o.floorId !== floorId) return o;
    const wall = added.find((w) =>
      [o.start, o.end].every((p) => {
        const hit = nearestOnSegment(p, w.start, w.end);
        return distance(hit.point, p) <= SAME_POINT * 10;
      }),
    );
    return wall ? { ...o, wallId: wall.id } : o;
  });
  return house.apartment.openings ? withWalls(next, walls, openings) : next;
}

/**
 * A closed outline moved inwards by `by` metres on every side: each corner
 * where the two sides next to it, each moved inwards, meet.
 */
export function insetRing(ring: readonly Point[], by: number): Point[] {
  if (ring.length < 3 || by === 0) return ring.map((p) => ({ ...p }));
  const shifted = (sign: number): Point[] =>
    ring.map((p, i) => {
      const prev = ring[(i - 1 + ring.length) % ring.length] ?? p;
      const next = ring[(i + 1) % ring.length] ?? p;
      const normal = (a: Point, b: Point) => {
        const length = distance(a, b) || 1;
        return { x: (-(b.y - a.y) / length) * sign, y: ((b.x - a.x) / length) * sign };
      };
      const n1 = normal(prev, p);
      const n2 = normal(p, next);
      // The corner moves along the bisector, far enough that both sides move by `by`.
      const sum = { x: n1.x + n2.x, y: n1.y + n2.y };
      const dot = 1 + n1.x * n2.x + n1.y * n2.y;
      if (dot < 1e-6) return { x: p.x + n1.x * by, y: p.y + n1.y * by };
      return roundPoint({ x: p.x + (sum.x * by) / dot, y: p.y + (sum.y * by) / dot });
    });
  // Inwards is the side where the outline gets smaller.
  const a = shifted(1);
  const b = shifted(-1);
  return Math.abs(signedArea(a)) < Math.abs(signedArea(b)) ? a : b;
}

/**
 * Walls along the house outline, e.g. to start a plan from scratch. The
 * outline is the outer face of the house (as the land register and the map
 * draw it), so the walls stand inside it with their outer face on it.
 */
export function wallsFromOutline(
  house: House,
  floorId: string,
  outline: readonly Point[],
  thickness = 0.3,
): House {
  const centre = insetRing(outline, thickness / 2);
  let next = house;
  centre.forEach((a, i) => {
    const b = centre[(i + 1) % centre.length] ?? a;
    next = addWall(next, { floorId, start: a, end: b, thickness, locked: true }).house;
  });
  return next;
}

/**
 * The side of the outline a wall runs along: parallel and within a metre.
 * `gap` is how far the wall's centre line lies from that side, in metres.
 */
function outlineSide(w: Wall, ring: readonly Point[]): { i: number; gap: number } | undefined {
  const n = ring.length;
  const length = wallLength(w);
  if (length === 0) return undefined;
  const d = { x: (w.end.x - w.start.x) / length, y: (w.end.y - w.start.y) / length };
  const mid = { x: (w.start.x + w.end.x) / 2, y: (w.start.y + w.end.y) / 2 };
  let best: { i: number; gap: number } | undefined;
  for (let i = 0; i < n; i++) {
    const a = ring[i] ?? mid;
    const b = ring[(i + 1) % n] ?? mid;
    const side = distance(a, b);
    if (side === 0) continue;
    const e = { x: (b.x - a.x) / side, y: (b.y - a.y) / side };
    if (Math.abs(d.x * e.y - d.y * e.x) > 0.02) continue;
    const along = (mid.x - a.x) * e.x + (mid.y - a.y) * e.y;
    if (along < -0.5 || along > side + 0.5) continue;
    const gap = Math.abs((mid.x - a.x) * e.y - (mid.y - a.y) * e.x);
    if (gap <= 1 && (!best || gap < best.gap)) best = { i, gap };
  }
  return best;
}

/** How far an outer wall's outer face may lie off the outline before the plan check says so, in metres. */
export const OUTER_FACE_TOLERANCE = 0.02;

/**
 * The outer walls of a floor (#780) whose outer face does not lie on the
 * outline: drawn with their centre line on it, say, or inside or outside of
 * it. `fitOuterWalls` puts them right.
 */
export function outerWallsOff(house: House, floorId: string, ring: readonly Point[]): string[] {
  if (ring.length < 3) return [];
  return floorWalls(house, floorId)
    .filter((w) => {
      if (!w.locked) return false;
      const side = outlineSide(w, ring);
      if (!side) return false;
      const centre = pointInPolygon(
        { x: (w.start.x + w.end.x) / 2, y: (w.start.y + w.end.y) / 2 },
        ring,
      );
      // Inside, the centre line lies half a wall in; outside, the wall stands beyond the outline.
      const half = (w.thickness ?? NEW_WALL_THICKNESS) / 2;
      const off = centre ? Math.abs(side.gap - half) : side.gap + half;
      return off > OUTER_FACE_TOLERANCE;
    })
    .map((w) => w.id);
}

/**
 * Puts the outer walls of a floor (the locked walls along the house outline)
 * inside the outline with their outer face on it, `thickness` metres thick.
 * Inner walls that meet them are carried along, so they still meet them.
 * The outline is the outer face of the house; walls drawn with their centre
 * line on it, or with another thickness, come out right. Returns how many
 * walls are outer walls now.
 */
export function fitOuterWalls(
  house: House,
  floorId: string,
  ring: readonly Point[],
  thickness: number,
): { house: House; walls: number } {
  if (ring.length < 3 || !(thickness > 0)) return { house, walls: 0 };
  house = splitAtJoins(house, floorId);
  const inner = insetRing(ring, thickness / 2);
  const n = ring.length;
  const walls = floorWalls(house, floorId);
  const sideOf = (w: Wall) => outlineSide(w, ring)?.i;
  const outer = new Map<string, number>();
  for (const w of walls) {
    if (!w.locked) continue;
    const side = sideOf(w);
    if (side !== undefined) outer.set(w.id, side);
  }
  if (outer.size === 0) return { house, walls: 0 };
  /** Where two lines meet, if they are not parallel. */
  const meet = (p1: Point, p2: Point, q1: Point, q2: Point): Point | undefined => {
    const r = { x: p2.x - p1.x, y: p2.y - p1.y };
    const s = { x: q2.x - q1.x, y: q2.y - q1.y };
    const den = r.x * s.y - r.y * s.x;
    if (Math.abs(den) < 1e-9) return undefined;
    const t = ((q1.x - p1.x) * s.y - (q1.y - p1.y) * s.x) / den;
    return { x: p1.x + t * r.x, y: p1.y + t * r.y };
  };
  // Where each corner of an outer wall goes, worked out from where it is now.
  const moves: { from: Point; to: Point }[] = [];
  const corners = walls
    .filter((w) => outer.has(w.id))
    .flatMap((w) => [w.start, w.end])
    .filter((p, k, all) => all.findIndex((q) => samePoint(p, q)) === k);
  for (const p of corners) {
    const at = walls.filter((w) => samePoint(w.start, p) || samePoint(w.end, p));
    const sides = [...new Set(at.flatMap((w) => (outer.has(w.id) ? [outer.get(w.id) ?? 0] : [])))];
    let to: Point | undefined;
    if (sides.length === 2) {
      const [i, j] = sides as [number, number];
      // A corner of the outline: the corner of the inset outline between the two sides.
      if ((i + 1) % n === j) to = inner[j];
      else if ((j + 1) % n === i) to = inner[i];
    } else if (sides.length === 1) {
      const i = sides[0] ?? 0;
      const a = inner[i] ?? p;
      const b = inner[(i + 1) % n] ?? p;
      // An inner wall meeting it keeps its line and meets the moved wall.
      const across = at.find((w) => !outer.has(w.id));
      if (across) {
        const other = samePoint(across.start, p) ? across.end : across.start;
        to = meet(other, p, a, b);
      }
      to ??= nearestOnLine(p, a, b);
    }
    if (to && !samePoint(p, to)) moves.push({ from: p, to: roundPoint(to) });
  }
  const moved = (p: Point): Point => moves.find((m) => samePoint(m.from, p))?.to ?? p;
  const changed = new Map<string, Wall>();
  for (const w of walls) {
    const start = moved(w.start);
    const end = moved(w.end);
    const isOuter = outer.has(w.id);
    if (start === w.start && end === w.end && (!isOuter || w.thickness === thickness)) continue;
    if (distance(start, end) < MIN_WALL) continue;
    changed.set(w.id, { ...w, start, end, ...(isOuter ? { thickness } : {}) });
  }
  return { house: changed.size ? replaceWalls(house, changed) : house, walls: outer.size };
}

/** The point on the line through a and b nearest to p. */
function nearestOnLine(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ls = dx * dx + dy * dy;
  if (ls === 0) return a;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / ls;
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** Usual widths of a new door or window, in metres. */
export const NEW_OPENING_WIDTH: Readonly<Record<OpeningKind, number>> = {
  door: 0.9,
  window: 1.2,
  opening: 1,
};

/** Smallest door or window, in metres. */
export const MIN_OPENING = 0.3;

/** Where an opening sits in its wall: from the wall's start to its left edge, and its width, in metres. */
export function openingPlace(
  house: House,
  openingId: string,
): { offset: number; width: number; wall: Wall } | undefined {
  const opening = house.apartment.openings?.find((o) => o.id === openingId);
  const wall = house.apartment.walls?.find((w) => w.id === opening?.wallId);
  if (!opening || !wall) return undefined;
  const { from, to } = openingOffsets(opening, wall);
  return { offset: round(from), width: round(to - from), wall };
}

/**
 * Puts a door, window or opening into a wall (#141), centred on `at` (metres
 * from the wall's start) or in the middle. It is kept inside the wall; a wall
 * narrower than the smallest opening refuses it. It belongs to the wall's rooms.
 */
export function addOpeningToWall(
  house: House,
  wallId: string,
  kind: OpeningKind,
  options: { at?: number; width?: number } = {},
): { house: House; openingId?: string } {
  const wall = house.apartment.walls?.find((w) => w.id === wallId);
  if (!wall) return { house };
  const length = wallLength(wall);
  const width = Math.min(options.width ?? NEW_OPENING_WIDTH[kind], length);
  if (width < MIN_OPENING) return { house };
  const centre = options.at ?? length / 2;
  const id = newId(house, kind);
  const opening = placeOpening(
    {
      id,
      floorId: wall.floorId,
      kind,
      wallId,
      roomIds: [...wall.roomIds],
      start: wall.start,
      end: wall.end,
    },
    { from: centre - width / 2, to: centre + width / 2 },
    wall,
  );
  return {
    house: withWalls(house, house.apartment.walls ?? [], [
      ...(house.apartment.openings ?? []),
      opening,
    ]),
    openingId: id,
  };
}

/**
 * Moves an opening along its wall and/or changes its width; it stays inside
 * the wall. `offset` is the distance from the wall's start to its near edge.
 */
export function placeOpeningInWall(
  house: House,
  openingId: string,
  place: { offset?: number; width?: number },
): House {
  const current = openingPlace(house, openingId);
  if (!current) return house;
  const width = place.width ?? current.width;
  if (
    !Number.isFinite(width) ||
    width < MIN_OPENING ||
    width > wallLength(current.wall) + SAME_POINT
  )
    return house;
  const offset = place.offset ?? current.offset;
  if (!Number.isFinite(offset)) return house;
  const openings = (house.apartment.openings ?? []).map((o) =>
    o.id === openingId ? placeOpening(o, { from: offset, to: offset + width }, current.wall) : o,
  );
  return withWalls(house, house.apartment.walls ?? [], openings);
}

export function deleteOpening(house: House, openingId: string): House {
  return withWalls(
    house,
    house.apartment.walls ?? [],
    (house.apartment.openings ?? []).filter((o) => o.id !== openingId),
  );
}

/** Wall properties that can be changed without moving the wall. */
export interface WallProperties {
  readonly thickness?: number | undefined;
  readonly height?: number | undefined;
}

/**
 * Changes a wall's thickness or height. Values that are not positive finite
 * numbers are ignored; the house is returned unchanged if nothing changes.
 */
export function setWallProperties(house: House, wallId: string, props: WallProperties): House {
  const wall = (house.apartment.walls ?? []).find((w) => w.id === wallId);
  if (!wall) return house;
  const next: { -readonly [K in keyof Wall]: Wall[K] } = { ...wall };
  for (const key of ["thickness", "height"] as const) {
    const value = props[key];
    if (value !== undefined && Number.isFinite(value) && value > 0) next[key] = value;
  }
  if (next.thickness === wall.thickness && next.height === wall.height) return house;
  return withWalls(
    house,
    (house.apartment.walls ?? []).map((w) => (w.id === wallId ? next : w)),
  );
}

/** Opening properties that can be changed without moving the opening. */
export interface OpeningProperties {
  readonly kind?: OpeningKind | undefined;
  readonly height?: number | undefined;
  /** Height of the lower edge above the floor; 0 is allowed. */
  readonly sillHeight?: number | undefined;
  readonly hinge?: "start" | "end" | undefined;
  readonly swing?: "left" | "right" | undefined;
}

/**
 * Changes what an opening is (door, window, passage), its heights, and for
 * doors and windows the hinge end and the side it opens to. A door or passage
 * has no sill and a passage no leaf, so those are dropped when they change.
 */
export function setOpeningProperties(
  house: House,
  openingId: string,
  props: OpeningProperties,
): House {
  const openings = house.apartment.openings ?? [];
  const opening = openings.find((o) => o.id === openingId);
  if (!opening) return house;
  const next: { -readonly [K in keyof Opening]: Opening[K] } = { ...opening };
  if (props.kind) next.kind = props.kind;
  if (props.height !== undefined && Number.isFinite(props.height) && props.height > 0) {
    next.height = props.height;
  }
  if (
    next.kind === "window" &&
    props.sillHeight !== undefined &&
    Number.isFinite(props.sillHeight) &&
    props.sillHeight >= 0
  ) {
    next.sillHeight = props.sillHeight;
  }
  if (next.kind !== "window") delete next.sillHeight;
  if (props.hinge) next.hinge = props.hinge;
  if (props.swing) next.swing = props.swing;
  // A passage has no leaf.
  if (next.kind === "opening") {
    delete next.hinge;
    delete next.swing;
  }
  if (
    next.kind === opening.kind &&
    next.height === opening.height &&
    next.sillHeight === opening.sillHeight &&
    next.hinge === opening.hinge &&
    next.swing === opening.swing
  ) {
    return house;
  }
  return withWalls(
    house,
    house.apartment.walls ?? [],
    openings.map((o) => (o.id === openingId ? next : o)),
  );
}

/**
 * How a door or window opens, for drawing its leaf and swing arc: the hinge,
 * the far end of the opening the leaf closes onto, and where the leaf's tip
 * is when it stands open at a right angle. Passages have none.
 */
export function openingSwing(
  opening: Opening,
): { hinge: Point; closed: Point; open: Point; side: Point } | undefined {
  if (opening.kind === "opening") return undefined;
  const [hinge, closed] =
    opening.hinge === "end" ? [opening.end, opening.start] : [opening.start, opening.end];
  const width = Math.hypot(opening.end.x - opening.start.x, opening.end.y - opening.start.y);
  if (width === 0) return undefined;
  const d = {
    x: (opening.end.x - opening.start.x) / width,
    y: (opening.end.y - opening.start.y) / width,
  };
  // Left of start→end with y pointing south: east-running walls open north.
  const side = opening.swing === "right" ? { x: -d.y, y: d.x } : { x: d.y, y: -d.x };
  return {
    hinge,
    closed,
    open: { x: hinge.x + side.x * width, y: hinge.y + side.y * width },
    side,
  };
}

/** Smallest area walls must close in to become a room, in square metres. */
export const MIN_ROOM_AREA = 0.5;

/**
 * Smallest clear width, between wall surfaces, of an area walls close in for
 * it to be a room, in metres. Narrower is a cavity: the gap behind a dry
 * lining in front of an outer wall, or inside an installation wall.
 */
export const MIN_ROOM_CLEAR_WIDTH = 0.3;

/**
 * Smallest clear floor area, between wall surfaces, of an area walls close in
 * for it to be a room, in square metres. Smaller is a shaft: a chimney, a
 * supply shaft, a void without a floor. Even a small toilet has more.
 */
export const MIN_ROOM_CLEAR_AREA = 1;

/**
 * The clear floor area of an area: its area at the wall centre lines less a
 * strip of half the walls' mean thickness along its sides.
 */
export function clearArea(outline: readonly Point[], walls: readonly Wall[]): number {
  const half =
    walls.reduce((sum, w) => sum + (w.thickness ?? NEW_WALL_THICKNESS), 0) /
    (2 * (walls.length || 1));
  const perimeter = outline.reduce(
    (sum, a, i) => sum + distance(a, outline[(i + 1) % outline.length] ?? a),
    0,
  );
  return Math.max(0, Math.abs(signedArea(outline)) - perimeter * half + 4 * half * half);
}

/**
 * The clear width of an area: its narrowest extent across, between the wall
 * centre lines, less half the thickness of the walls on either side.
 */
export function clearWidth(outline: readonly Point[], walls: readonly Wall[]): number {
  let best: { width: number; normal: Point; low: number; high: number } | undefined;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length] ?? a;
    const length = distance(a, b);
    if (length < SAME_POINT) return;
    const normal = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
    const along = outline.map((p) => p.x * normal.x + p.y * normal.y);
    const low = Math.min(...along);
    const high = Math.max(...along);
    if (!best || high - low < best.width) best = { width: high - low, normal, low, high };
  });
  if (!best) return 0;
  const { normal, low, high } = best;
  // Half the thickest wall that runs along each of the two sides.
  const side = (at: number): number =>
    Math.max(
      0,
      ...walls
        .filter((w) => {
          const length = wallLength(w) || 1;
          const across = Math.abs(
            ((w.end.x - w.start.x) * normal.x + (w.end.y - w.start.y) * normal.y) / length,
          );
          const mid =
            ((w.start.x + w.end.x) / 2) * normal.x + ((w.start.y + w.end.y) / 2) * normal.y;
          return across < 0.02 && Math.abs(mid - at) < 0.01;
        })
        .map((w) => (w.thickness ?? NEW_WALL_THICKNESS) / 2),
    );
  return best.width - side(low) - side(high);
}

/** The area of a polygon, positive when it runs clockwise on the plan (y down). */
export function signedArea(points: readonly Point[]): number {
  let sum = 0;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length] ?? a;
    sum += a.x * b.y - b.x * a.y;
  });
  return sum / 2;
}

/**
 * The areas the walls on a floor close in, as outlines running clockwise,
 * each with the walls around it. Walls must meet at their ends (drawing a
 * wall onto another splits it, so they do).
 */
export function closedAreas(
  house: House,
  floorId: string,
): { outline: Point[]; wallIds: string[] }[] {
  const nodes: Point[] = [];
  const node = (p: Point): number => {
    const i = nodes.findIndex((n) => samePoint(n, p));
    if (i >= 0) return i;
    nodes.push(p);
    return nodes.length - 1;
  };
  /** Outgoing half-edges per node: target node and wall. */
  const out = new Map<number, { to: number; wallId: string; angle: number }[]>();
  for (const w of floorWalls(house, floorId)) {
    const a = node(w.start);
    const b = node(w.end);
    if (a === b) continue;
    for (const [from, to] of [
      [a, b],
      [b, a],
    ] as const) {
      const p = nodes[from] ?? w.start;
      const q = nodes[to] ?? w.end;
      const list = out.get(from) ?? [];
      list.push({ to, wallId: w.id, angle: Math.atan2(q.y - p.y, q.x - p.x) });
      out.set(from, list);
    }
  }
  for (const list of out.values()) list.sort((x, y) => x.angle - y.angle);

  const byId = new Map(floorWalls(house, floorId).map((w) => [w.id, w]));
  const used = new Set<string>();
  const areas: { outline: Point[]; wallIds: string[] }[] = [];
  for (const [start, list] of out) {
    for (const first of list) {
      const key = (from: number, edge: { to: number; wallId: string }) =>
        `${from}>${edge.to}>${edge.wallId}`;
      if (used.has(key(start, first))) continue;
      const ring: number[] = [];
      const wallIds: string[] = [];
      let from = start;
      let edge = first;
      for (let guard = 0; guard < 10_000 && !used.has(key(from, edge)); guard++) {
        used.add(key(from, edge));
        ring.push(from);
        wallIds.push(edge.wallId);
        // At the far end, take the next edge clockwise from the way back.
        const here = out.get(edge.to) ?? [];
        const back = here.findIndex((e) => e.to === from && e.wallId === edge.wallId);
        const next = here[(back - 1 + here.length) % here.length];
        if (!next) break;
        from = edge.to;
        edge = next;
      }
      // Drop spikes (a wall that ends inside the area is walked there and back).
      const outline = ring.map((i) => nodes[i] ?? { x: 0, y: 0 });
      for (let i = 0; outline.length > 2 && i < outline.length;) {
        const prev = outline[(i - 1 + outline.length) % outline.length];
        const next = outline[(i + 1) % outline.length];
        if (prev && next && samePoint(prev, next)) {
          outline.splice(i, 1);
          outline.splice(i % outline.length, 1);
          i = 0;
        } else i++;
      }
      if (outline.length < 3 || signedArea(outline) < MIN_ROOM_AREA) continue;
      const ids = [...new Set(wallIds)];
      // A narrow cavity between two walls (behind a dry lining) is no room,
      // nor is a small shaft walled in all round (a chimney, a supply shaft).
      const around = ids.map((id) => byId.get(id)).filter((w): w is Wall => w !== undefined);
      if (clearWidth(outline, around) < MIN_ROOM_CLEAR_WIDTH) continue;
      if (clearArea(outline, around) < MIN_ROOM_CLEAR_AREA) continue;
      areas.push({ outline, wallIds: ids });
    }
  }
  return areas;
}

/**
 * Rooms from the walls on a floor (#142). Each closed area becomes a room:
 * an existing room whose middle lies inside keeps its id, name, use, devices
 * and furniture and takes the new outline; other areas become new rooms
 * named by `newName`. Rooms no area holds stay as they are and are listed in
 * `notClosed`. Every wall gets the rooms on its sides.
 */
export function roomsFromWalls(
  house: House,
  floorId: string,
  newName: (n: number) => LocalizedName,
): { house: House; added: string[]; notClosed: string[] } {
  // Walls that cross, or meet another wall between its corners, share a corner from now on;
  // so does a wall that stops a few centimetres short of another, inside its thickness.
  house = splitAtJoins(cutCrossings(snapTouchingEnds(house, floorId), floorId), floorId);
  const areas = closedAreas(house, floorId).sort(
    (a, b) => signedArea(b.outline) - signedArea(a.outline),
  );
  const onFloor = house.apartment.rooms.filter((r) => r.floorId === floorId);
  const taken = new Set<string>();
  const ids = new Set(house.apartment.rooms.map((r) => r.id));
  const added: string[] = [];
  const result = new Map<string, Room>();
  const wallRooms = new Map<string, string[]>();
  let count = onFloor.length;
  // Each area keeps the room whose middle lies inside it; of several, the one
  // that covers most of it.
  const owner = new Map<(typeof areas)[number], Room>();
  for (const area of areas) {
    const box = boundingRect(area.outline);
    const existing = onFloor
      .filter((r) => {
        if (taken.has(r.id)) return false;
        return pointInPolygon(pointInside(roomOutline(r)), area.outline);
      })
      .sort((a, b) => overlap(b.area, box) - overlap(a.area, box))[0];
    if (existing) {
      taken.add(existing.id);
      owner.set(area, existing);
    }
  }
  // An area left without a room keeps a room that lies mostly on it, when the
  // walls changed so much that the room's middle is now elsewhere (a room
  // found again keeps its name, devices and furniture).
  for (const area of areas) {
    if (owner.has(area)) continue;
    const box = boundingRect(area.outline);
    const size = (r: Rect) => r.width * r.depth;
    const existing = onFloor
      .filter((r) => !taken.has(r.id))
      .map((r) => ({ r, share: overlap(r.area, box) / Math.min(size(r.area), size(box)) || 0 }))
      .filter((c) => c.share >= 0.5)
      .sort((a, b) => b.share - a.share)[0]?.r;
    if (existing) {
      taken.add(existing.id);
      owner.set(area, existing);
    }
  }
  for (const area of areas) {
    const existing = owner.get(area);
    const outline = area.outline.map(roundPoint);
    let room: Room;
    if (existing) {
      room = { ...existing, outline, area: boundingRect(outline) };
    } else {
      count++;
      let n = count;
      while (ids.has(`room-${n}`)) n++;
      const id = `room-${n}`;
      ids.add(id);
      added.push(id);
      room = { id, floorId, name: newName(count), outline, area: boundingRect(outline) };
    }
    result.set(room.id, room);
    for (const wallId of area.wallIds)
      wallRooms.set(wallId, [...(wallRooms.get(wallId) ?? []), room.id]);
  }
  const rooms = [
    ...house.apartment.rooms.map((r) => result.get(r.id) ?? r),
    ...added.map((id) => result.get(id)).filter((r): r is Room => r !== undefined),
  ];
  const walls = (house.apartment.walls ?? []).map((w) =>
    w.floorId === floorId ? { ...w, roomIds: wallRooms.get(w.id) ?? [] } : w,
  );
  const openings = house.apartment.openings?.map((o) =>
    o.floorId === floorId && o.wallId && wallRooms.has(o.wallId)
      ? { ...o, roomIds: wallRooms.get(o.wallId) ?? [] }
      : o,
  );
  return {
    // Furniture and devices go with the room they stand in now.
    house: withPlacedRooms({
      ...house,
      apartment: { ...house.apartment, rooms, walls, ...(openings ? { openings } : {}) },
    }),
    added,
    notClosed: onFloor.filter((r) => !taken.has(r.id)).map((r) => r.id),
  };
}

/** How much two rectangles overlap, in square metres. */
/**
 * A point inside an outline: the middle of its rectangle if that is inside
 * (the usual case), else the middle of a slice across it (an L-shaped room).
 */
export function pointInside(outline: readonly Point[]): Point {
  const box = boundingRect(outline);
  const middle = { x: box.x + box.width / 2, y: box.y + box.depth / 2 };
  if (outline.length < 3 || pointInPolygon(middle, outline)) return middle;
  for (const share of [0.5, 0.25, 0.75, 0.1, 0.9]) {
    const y = box.y + box.depth * share;
    const xs: number[] = [];
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length] ?? a;
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y))
        xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
    });
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const p = { x: ((xs[i] ?? 0) + (xs[i + 1] ?? 0)) / 2, y };
      if (pointInPolygon(p, outline)) return p;
    }
  }
  return middle;
}

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const d = Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y);
  return w > 0 && d > 0 ? w * d : 0;
}

/** Smallest side of a room drawn as a rectangle, in metres. */
export const MIN_ROOM_SIDE = 0.5;

/**
 * Adds a room drawn as a rectangle (room first): its four walls are put in,
 * sharing walls and corners with what is already there, and the rooms of the
 * floor are found again. The room at the rectangle's middle gets `name` and
 * `use`; other areas the new walls close in (the rest of a hull, say) become
 * rooms named by `newName`. Drawn over a room that is there without walls,
 * that room gets the walls and keeps its name and use. Refused (no `roomId`)
 * if a side is too short.
 */
export function addRoom(
  house: House,
  floorId: string,
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly depth: number },
  room: { readonly name: LocalizedName; readonly use?: RoomUse | undefined },
  newName: (n: number) => LocalizedName,
): { house: House; roomId?: string; added: string[] } {
  const x = Math.min(rect.x, rect.x + rect.width);
  const y = Math.min(rect.y, rect.y + rect.depth);
  const width = Math.abs(rect.width);
  const depth = Math.abs(rect.depth);
  if (width < MIN_ROOM_SIDE || depth < MIN_ROOM_SIDE) return { house, added: [] };
  const corners: Point[] = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + depth },
    { x, y: y + depth },
  ];
  let next = house;
  corners.forEach((start, i) => {
    const end = corners[(i + 1) % 4] ?? start;
    next = addWall(next, { floorId, start, end }).house;
  });
  const found = roomsFromWalls(next, floorId, newName);
  const middle = { x: x + width / 2, y: y + depth / 2 };
  const ours = found.house.apartment.rooms.find(
    (r) => r.floorId === floorId && pointInPolygon(middle, roomOutline(r)),
  );
  if (!ours) return { house: found.house, added: found.added };
  // Drawn over a room that had no walls yet: that room keeps its name and use.
  if (!found.added.includes(ours.id)) {
    return { house: found.house, roomId: ours.id, added: found.added };
  }
  const named: Room = { ...ours, name: room.name, ...(room.use ? { use: room.use } : {}) };
  return {
    house: {
      ...found.house,
      apartment: {
        ...found.house.apartment,
        rooms: found.house.apartment.rooms.map((r) => (r.id === ours.id ? named : r)),
      },
    },
    roomId: ours.id,
    added: found.added.filter((id) => id !== ours.id),
  };
}

/**
 * Divides a room with a wall (#163): the line from `a` to `b` is carried on
 * to the nearest walls on both sides of its middle, so it need not be drawn
 * exactly; then the rooms are found again. The new area that comes off gets
 * `room`'s name and use. Returns the new room ids in `added`.
 */
export function divideRoom(
  house: House,
  floorId: string,
  a: Point,
  b: Point,
  room: { readonly name: LocalizedName; readonly use?: RoomUse | undefined },
  newName: (n: number) => LocalizedName,
): { house: House; added: string[] } {
  const d = { x: b.x - a.x, y: b.y - a.y };
  const length = Math.hypot(d.x, d.y);
  if (length < MIN_WALL) return { house, added: [] };
  // Where the line meets each wall, as a share of a→b (0 at a, 1 at b).
  const hits: number[] = [];
  for (const wall of wallsOnFloor(house, floorId)) {
    const s = { x: wall.end.x - wall.start.x, y: wall.end.y - wall.start.y };
    const denominator = d.x * s.y - d.y * s.x;
    if (Math.abs(denominator) < 1e-9) continue;
    const q = { x: wall.start.x - a.x, y: wall.start.y - a.y };
    const t = (q.x * s.y - q.y * s.x) / denominator;
    const u = (q.x * d.y - q.y * d.x) / denominator;
    if (u >= -1e-6 && u <= 1 + 1e-6) hits.push(t);
  }
  const before = Math.max(...hits.filter((t) => t < 0.5), -Infinity);
  const after = Math.min(...hits.filter((t) => t > 0.5), Infinity);
  const at = (t: number, fallback: Point) =>
    Number.isFinite(t) ? roundPoint({ x: a.x + t * d.x, y: a.y + t * d.y }) : fallback;
  const start = at(before, a);
  const end = at(after, b);
  const { house: walled, wallId } = addWall(house, { floorId, start, end });
  if (!wallId) return { house, added: [] };
  const found = roomsFromWalls(walled, floorId, newName);
  if (found.added.length === 0) return { house: found.house, added: [] };
  const rooms = found.house.apartment.rooms.map((r) =>
    found.added.includes(r.id)
      ? { ...r, name: room.name, ...(room.use ? { use: room.use } : {}) }
      : r,
  );
  return {
    house: { ...found.house, apartment: { ...found.house.apartment, rooms } },
    added: found.added,
  };
}

/**
 * Removes a room (#155) with its furniture; walls, doors and windows forget
 * it. A room with devices is kept, since the devices need a room: the ids of
 * those devices come back in `devices`.
 */
export function removeRoom(house: House, roomId: string): { house: House; devices: string[] } {
  const devices = house.household.devices.filter((d) => d.roomId === roomId).map((d) => d.id);
  if (devices.length > 0) return { house, devices };
  const forget = (ids: readonly string[]) => ids.filter((id) => id !== roomId);
  const { walls, openings, furniture } = house.apartment;
  return {
    house: {
      ...house,
      apartment: {
        ...house.apartment,
        rooms: house.apartment.rooms.filter((r) => r.id !== roomId),
        ...(walls ? { walls: walls.map((w) => ({ ...w, roomIds: forget(w.roomIds) })) } : {}),
        ...(openings
          ? { openings: openings.map((o) => ({ ...o, roomIds: forget(o.roomIds) })) }
          : {}),
        ...(furniture ? { furniture: furniture.filter((f) => f.roomId !== roomId) } : {}),
      },
    },
    devices: [],
  };
}

/** A side of a room's rectangle on the plan, north up. */
export type RoomEdge = "north" | "east" | "south" | "west";
export const ROOM_EDGES: readonly RoomEdge[] = ["north", "east", "south", "west"];

/** Which way each side faces, out of the room. */
const SIDE_OUT: Readonly<Record<RoomEdge, Point>> = {
  north: { x: 0, y: -1 },
  east: { x: 1, y: 0 },
  south: { x: 0, y: 1 },
  west: { x: -1, y: 0 },
};

/** The walls along one side of a room's rectangle (#179). */
export function roomSideWalls(house: House, roomId: string, side: RoomEdge): Wall[] {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  if (!room) return [];
  const { x, y, width, depth } = room.area;
  const tolerance = 0.01;
  const across = side === "north" || side === "south";
  const line = { north: y, south: y + depth, west: x, east: x + width }[side];
  const [from, to] = across ? [x, x + width] : [y, y + depth];
  const on = (p: Point) => {
    const [at, along] = across ? [p.y, p.x] : [p.x, p.y];
    return Math.abs(at - line) <= tolerance && along >= from - tolerance && along <= to + tolerance;
  };
  return floorWalls(house, room.floorId).filter(
    (w) => wallLength(w) > SAME_POINT && on(w.start) && on(w.end),
  );
}

/** Whether two segments cross or lie on each other, more than touching at an end. */
function segmentsClash(a: Point, b: Point, c: Point, d: Point): boolean {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const q = { x: c.x - a.x, y: c.y - a.y };
  const denominator = r.x * s.y - r.y * s.x;
  const lengthR = Math.hypot(r.x, r.y) || 1;
  if (Math.abs(denominator) < 1e-9) {
    // Parallel: a clash only if on the same line and overlapping.
    if (Math.abs(q.x * r.y - q.y * r.x) / lengthR > SAME_POINT) return false;
    const along = (p: Point) => ((p.x - a.x) * r.x + (p.y - a.y) * r.y) / lengthR;
    const [lo, hi] = [along(c), along(d)].sort((m, n) => m - n) as [number, number];
    return Math.min(hi, lengthR) - Math.max(lo, 0) > SAME_POINT;
  }
  const t = (q.x * s.y - q.y * s.x) / denominator;
  const u = (q.x * r.y - q.y * r.x) / denominator;
  const inner = (k: number, length: number) =>
    k * length > SAME_POINT && (1 - k) * length > SAME_POINT;
  return inner(t, lengthR) && inner(u, Math.hypot(s.x, s.y));
}

/** The house with one room changed. */
function withRoom(house: House, room: Room): House {
  return {
    ...house,
    apartment: {
      ...house.apartment,
      rooms: house.apartment.rooms.map((r) => (r.id === room.id ? room : r)),
    },
  };
}

/**
 * Moves the walls along one side of a room by `by` towards `out` (a unit
 * vector across them), as `moveRoomSide` describes; undefined if refused.
 */
export function shiftSideWalls(
  house: House,
  floorId: string,
  sideWalls: readonly Wall[],
  out: Point,
  by: number,
): House | undefined {
  const v = { x: out.x * by, y: out.y * by };
  const shift = (p: Point) => roundPoint({ x: p.x + v.x, y: p.y + v.y });
  const ids = new Set(sideWalls.map((w) => w.id));
  const moving = sideWalls.flatMap((w) => [w.start, w.end]);
  const isMoving = (p: Point) => moving.some((m) => samePoint(m, p));
  const changed = new Map<string, Wall | null>();
  const added: Wall[] = [];
  const joined: Point[] = [];
  const thickness = sideWalls[0]?.thickness;
  let next = house;
  for (const w of floorWalls(house, floorId)) {
    const s = isMoving(w.start);
    const e = isMoving(w.end);
    if (ids.has(w.id) || (s && e)) {
      changed.set(w.id, { ...w, start: shift(w.start), end: shift(w.end) });
      continue;
    }
    if (!s && !e) continue;
    const [p, other] = s ? [w.start, w.end] : [w.end, w.start];
    const length = distance(p, other) || 1;
    const sideways = Math.abs(((other.x - p.x) * out.y - (other.y - p.y) * out.x) / length);
    if (sideways < 0.01) {
      // Along the move: the wall stretches; a short joining wall that shrinks to nothing goes.
      const to = shift(p);
      const left = distance(to, other);
      if (left <= SAME_POINT) changed.set(w.id, null);
      else if (left < MIN_WALL) return undefined;
      else changed.set(w.id, s ? { ...w, start: to } : { ...w, end: to });
    } else if (!joined.some((j) => samePoint(j, p))) {
      // Across the move (it carries on past the corner): it stays, a short wall joins it.
      if (Math.abs(by) < MIN_WALL) return undefined;
      joined.push(p);
      const id = newId(next, "wall");
      const join: Wall = {
        id,
        floorId: floorId,
        roomIds: [],
        start: p,
        end: shift(p),
        ...(thickness !== undefined ? { thickness } : {}),
      };
      added.push(join);
      next = withWalls(next, [...(next.apartment.walls ?? []), join]);
    }
  }
  // The moved side must not run into a wall that stays.
  const staying = floorWalls(house, floorId).filter((w) => !changed.has(w.id));
  for (const w of sideWalls) {
    const moved = changed.get(w.id);
    if (!moved) continue;
    if (staying.some((o) => segmentsClash(moved.start, moved.end, o.start, o.end)))
      return undefined;
  }
  // Doors and windows move with their wall, and must stay inside it.
  const openings: Opening[] = [];
  for (const o of house.apartment.openings ?? []) {
    const wall = o.wallId ? changed.get(o.wallId) : undefined;
    if (wall === undefined) {
      openings.push(o);
      continue;
    }
    if (wall === null) continue;
    if (o.wallId && ids.has(o.wallId)) {
      openings.push({ ...o, start: shift(o.start), end: shift(o.end) });
      continue;
    }
    const inside = (p: Point) =>
      distance(nearestOnSegment(p, wall.start, wall.end).point, p) <= SAME_POINT;
    if (!inside(o.start) || !inside(o.end)) return undefined;
    openings.push(o);
  }
  const walls = [
    ...(house.apartment.walls ?? []).flatMap((w) => {
      const c = changed.get(w.id);
      return c === undefined ? [w] : c === null ? [] : [c];
    }),
    ...added,
  ];
  return withWalls(house, walls, openings);
}

/**
 * Moves one side of a room out (positive `by`) or in (#179). The walls on that
 * side move with it, so a room next door that shares one grows or shrinks too;
 * walls meeting the side stretch along. A wall that carries on past the room's
 * corner stays where it is and a short wall joins it to the moved side. Then the
 * rooms are found again. Refused (the same house back) if the room or a wall
 * would get too small, a door or window would fall off its wall, or the side
 * would run into another wall.
 */
export function moveRoomSide(
  house: House,
  roomId: string,
  side: RoomEdge,
  by: number,
  newName: (n: number) => LocalizedName,
): House {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  if (!room || !Number.isFinite(by) || Math.abs(by) < SAME_POINT) return house;
  const { x, y, width, depth } = room.area;
  const area = {
    north: { x, y: y - by, width, depth: depth + by },
    south: { x, y, width, depth: depth + by },
    west: { x: x - by, y, width: width + by, depth },
    east: { x, y, width: width + by, depth },
  }[side];
  if (area.width < MIN_ROOM_SIDE || area.depth < MIN_ROOM_SIDE) return house;
  const rect = (r: Rect): Room => {
    const moved: Room = { ...room, area: r };
    // A free outline becomes the new rectangle's corners.
    return room.outline ? { ...moved, outline: roomOutline({ ...moved, outline: [] }) } : moved;
  };

  const sideWalls = roomSideWalls(house, roomId, side);
  if (sideWalls.length === 0) {
    // A room without walls (yet): only its rectangle changes, if it is one.
    if (room.outline && room.outline.length !== 4) return house;
    return withRoom(house, rect(area));
  }
  const shifted = shiftSideWalls(house, room.floorId, sideWalls, SIDE_OUT[side], by);
  if (!shifted) return house;
  const moved = withRoom(shifted, rect(area));
  return roomsFromWalls(moved, room.floorId, newName).house;
}

/** Moves a room as a whole (#179): its sides one after the other, so the walls it shares follow. */
export function moveRoom(
  house: House,
  roomId: string,
  by: Point,
  newName: (n: number) => LocalizedName,
): House {
  const steps: (readonly [RoomEdge, number])[] = [];
  // Grow first, then shrink, so the room never gets too small on the way.
  if (Math.abs(by.x) >= SAME_POINT)
    steps.push(
      ...(by.x > 0
        ? ([
            ["east", by.x],
            ["west", -by.x],
          ] as const)
        : ([
            ["west", -by.x],
            ["east", by.x],
          ] as const)),
    );
  if (Math.abs(by.y) >= SAME_POINT)
    steps.push(
      ...(by.y > 0
        ? ([
            ["south", by.y],
            ["north", -by.y],
          ] as const)
        : ([
            ["north", -by.y],
            ["south", by.y],
          ] as const)),
    );
  let next = house;
  for (const [side, distance] of steps) {
    const after = moveRoomSide(next, roomId, side, distance, newName);
    if (after === next) return house;
    next = after;
  }
  return next;
}

/** Gives a room a width (west–east) and depth (north–south); its north-west corner stays (#179). */
export function setRoomSize(
  house: House,
  roomId: string,
  size: { readonly width: number; readonly depth: number },
  newName: (n: number) => LocalizedName,
): House {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  if (!room) return house;
  let next = house;
  const dw = size.width - room.area.width;
  if (Math.abs(dw) >= SAME_POINT) {
    next = moveRoomSide(next, roomId, "east", dw, newName);
    if (next === house) return house;
  }
  const current = next.apartment.rooms.find((r) => r.id === roomId)?.area.depth ?? room.area.depth;
  const dd = size.depth - current;
  if (Math.abs(dd) >= SAME_POINT) {
    const after = moveRoomSide(next, roomId, "south", dd, newName);
    if (after === next) return house;
    next = after;
  }
  return next;
}

/** A room of a typical size for its use, in metres (#180): a start that is then adjusted. */
export const TYPICAL_ROOM_SIZE: Readonly<
  Record<RoomUse, { readonly width: number; readonly depth: number }>
> = {
  living: { width: 5, depth: 4 },
  dining: { width: 4, depth: 3.5 },
  kitchen: { width: 3.5, depth: 3 },
  bedroom: { width: 4, depth: 3.5 },
  children: { width: 3.5, depth: 3 },
  office: { width: 3, depth: 3 },
  bathroom: { width: 2.5, depth: 2 },
  toilet: { width: 1.5, depth: 1.2 },
  hallway: { width: 4, depth: 1.5 },
  laundry: { width: 2, depth: 2 },
  storage: { width: 2, depth: 1.5 },
  other: { width: 3, depth: 3 },
  garden: { width: 8, depth: 6 },
  terrace: { width: 5, depth: 3.5 },
  path: { width: 1.2, depth: 6 },
  driveway: { width: 3.5, depth: 6 },
  carport: { width: 3.5, depth: 5.5 },
  planting: { width: 3, depth: 1.5 },
};

/** How far a room of a typical size moves to sit on a wall nearby, in metres. */
export const TYPICAL_ROOM_SNAP = 0.6;

/**
 * Where a room of a typical size for `use` goes when someone taps at `at`
 * (#180): centred there, inside the room tapped in (made smaller to fit), and
 * moved onto the walls and the house outline nearby, so it shares them.
 */
export function typicalRoomRect(house: House, floorId: string, at: Point, use: RoomUse): Rect {
  const size = TYPICAL_ROOM_SIZE[use];
  let width = size.width;
  let depth = size.depth;
  let x = at.x - width / 2;
  let y = at.y - depth / 2;
  const around = house.apartment.rooms.find(
    (r) => r.floorId === floorId && pointInPolygon(at, roomOutline(r)),
  );
  if (around) {
    const b = around.area;
    width = Math.min(width, b.width);
    depth = Math.min(depth, b.depth);
    x = Math.min(Math.max(x, b.x), b.x + b.width - width);
    y = Math.min(Math.max(y, b.y), b.y + b.depth - depth);
  }
  // The walls, and the outline of the house, which rooms fill from the inside.
  const outline = house.building.site?.outline ?? [];
  const walls: { start: Point; end: Point }[] = [
    ...floorWalls(house, floorId),
    ...outline.map((start, i) => ({ start, end: outline[(i + 1) % outline.length] ?? start })),
  ];
  /** The smallest move that puts an edge on a wall line running the same way. */
  const nudge = (low: number, size: number, lines: number[]) => {
    let best = 0;
    for (const line of lines) {
      for (const d of [line - low, line - (low + size)]) {
        if (Math.abs(d) <= TYPICAL_ROOM_SNAP && (best === 0 || Math.abs(d) < Math.abs(best)))
          best = d;
      }
    }
    return best;
  };
  // Walls just past a corner count too, so a room lines up with the one beside it.
  const overlaps = (a1: number, a2: number, lo: number, hi: number) =>
    Math.min(Math.max(a1, a2), hi + TYPICAL_ROOM_SNAP) -
      Math.max(Math.min(a1, a2), lo - TYPICAL_ROOM_SNAP) >
    SAME_POINT;
  const northSouth = walls
    .filter(
      (w) => Math.abs(w.start.x - w.end.x) < 0.01 && overlaps(w.start.y, w.end.y, y, y + depth),
    )
    .map((w) => w.start.x);
  x += nudge(x, width, northSouth);
  const eastWest = walls
    .filter(
      (w) => Math.abs(w.start.y - w.end.y) < 0.01 && overlaps(w.start.x, w.end.x, x, x + width),
    )
    .map((w) => w.start.y);
  y += nudge(y, depth, eastWest);
  return { x: round(x), y: round(y), width: round(width), depth: round(depth) };
}

/** A wall end that meets no other wall: where a room is not closed (#156). */
export interface WallGap {
  readonly point: Point;
  readonly wallId: string;
  /** How far the nearest other wall is, in metres (Infinity if there is none). */
  readonly distance: number;
}

/** Wall ends on a floor that no other wall meets, nearest gaps first. */
export function wallGaps(house: House, floorId: string): WallGap[] {
  const walls = floorWalls(house, floorId);
  const gaps: WallGap[] = [];
  for (const w of walls) {
    for (const p of [w.start, w.end]) {
      const others = walls.filter((o) => o.id !== w.id);
      const meets = others.some(
        (o) => distance(nearestOnSegment(p, o.start, o.end).point, p) <= SAME_POINT,
      );
      if (meets) continue;
      const near = Math.min(
        ...others.map((o) => distance(nearestOnSegment(p, o.start, o.end).point, p)),
      );
      gaps.push({ point: p, wallId: w.id, distance: round(near) });
    }
  }
  return gaps.sort((a, b) => a.distance - b.distance);
}

/** Where the line of a wall, carried on past `end`, meets another wall within `reach` metres. */
function extension(
  wall: Wall,
  end: Point,
  others: readonly Wall[],
  reach: number,
): { point: Point; wallId: string } | undefined {
  const other = samePoint(end, wall.start) ? wall.end : wall.start;
  const length = distance(end, other) || 1;
  const dir = { x: (end.x - other.x) / length, y: (end.y - other.y) / length };
  let best: { point: Point; wallId: string; d: number } | undefined;
  for (const o of others) {
    const s = { x: o.end.x - o.start.x, y: o.end.y - o.start.y };
    const denominator = dir.x * s.y - dir.y * s.x;
    if (Math.abs(denominator) < 1e-9) continue;
    const q = { x: o.start.x - end.x, y: o.start.y - end.y };
    const t = (q.x * s.y - q.y * s.x) / denominator;
    const u = (q.x * dir.y - q.y * dir.x) / denominator;
    if (t < -SAME_POINT || t > reach || u < -0.001 || u > 1.001) continue;
    if (!best || t < best.d)
      best = { point: { x: end.x + dir.x * t, y: end.y + dir.y * t }, wallId: o.id, d: t };
  }
  return best && { point: best.point, wallId: best.wallId };
}

/**
 * Cuts walls where they cross, so both get a corner there. A wall that runs
 * past another by less than the shortest wall, with nothing else at its end,
 * is trimmed back to the crossing instead (a corner drawn a little long).
 */
function cutCrossings(house: House, floorId: string): House {
  let next = house;
  const skipped = new Set<string>();
  /** Where segments a and b cross, and how far along each (0 to 1). */
  const crossAt = (a: Wall, b: Wall) => {
    const r = { x: a.end.x - a.start.x, y: a.end.y - a.start.y };
    const s = { x: b.end.x - b.start.x, y: b.end.y - b.start.y };
    const denominator = r.x * s.y - r.y * s.x;
    if (Math.abs(denominator) < 1e-9) return undefined;
    const q = { x: b.start.x - a.start.x, y: b.start.y - a.start.y };
    const t = (q.x * s.y - q.y * s.x) / denominator;
    const u = (q.x * r.y - q.y * r.x) / denominator;
    const p = { x: a.start.x + t * r.x, y: a.start.y + t * r.y };
    const strictly = (w: Wall) => !samePoint(p, w.start) && !samePoint(p, w.end);
    if (t <= 0 || t >= 1 || u <= 0 || u >= 1 || !strictly(a) || !strictly(b)) return undefined;
    return { p, t, u };
  };
  for (let changed = true, guard = 0; changed && guard < 500; guard++) {
    changed = false;
    const walls = floorWalls(next, floorId);
    /** Nothing else starts, ends or runs at this wall end. */
    const free = (w: Wall, end: Point) =>
      walls.every(
        (o) =>
          o.id === w.id || distance(nearestOnSegment(end, o.start, o.end).point, end) > SAME_POINT,
      );
    outer: for (const a of walls) {
      for (const b of walls) {
        if (a.id >= b.id || skipped.has(`${a.id}|${b.id}`)) continue;
        const hit = crossAt(a, b);
        if (!hit) continue;
        // For each wall: cut it, trim its free end to the crossing, or give up.
        const plan = (w: Wall, v: number): "cut" | Point | undefined => {
          const length = wallLength(w);
          if (v * length > MIN_WALL && (1 - v) * length > MIN_WALL) return "cut";
          const end = v * length <= MIN_WALL ? w.start : w.end;
          return free(w, end) ? end : undefined;
        };
        const pa = plan(a, hit.t);
        const pb = plan(b, hit.u);
        if (!pa || !pb) {
          skipped.add(`${a.id}|${b.id}`);
          continue;
        }
        let after = next;
        for (const [w, how] of [
          [a, pa],
          [b, pb],
        ] as const) {
          after =
            how === "cut"
              ? splitWall(after, w.id, hit.p).house
              : moveCorner(after, floorId, how, hit.p);
        }
        if (after === next) {
          skipped.add(`${a.id}|${b.id}`);
          continue;
        }
        next = after;
        changed = true;
        break outer;
      }
    }
  }
  return next;
}

/** Joins a wall end to the point `to` on wall `targetId`: moves the end there and splits the target, unless it is the target's corner. */
function joinEnd(house: House, floorId: string, from: Point, to: Point, targetId: string): House {
  const target = house.apartment.walls?.find((w) => w.id === targetId);
  if (!target) return house;
  const corner = [target.start, target.end].find((c) => distance(c, to) < MIN_WALL);
  const point = roundPoint(corner ?? to);
  let next = moveCorner(house, floorId, from, point);
  if (next === house) return house;
  if (!corner) next = splitWall(next, targetId, point).house;
  return next;
}

/**
 * Carries a wall end that stops just short of another wall onto it: the two
 * walls touch as built, their thicknesses meet, but the centre lines do not.
 * Plans from openPlan3D and room scans often end a wall at the face of the
 * next one, a few centimetres off its centre line, and the room behind it
 * was not found. Only ends within half of both walls' thickness move; a wider
 * gap (a passage, a wall drawn short on purpose) stays for closeGaps.
 */
function snapTouchingEnds(house: House, floorId: string): House {
  let next = house;
  const tried = new Set<string>();
  for (let guard = 0; guard < 200; guard++) {
    const walls = floorWalls(next, floorId);
    const gap = wallGaps(next, floorId).find(
      (g) => g.distance > SAME_POINT && !tried.has(`${g.wallId}@${g.point.x},${g.point.y}`),
    );
    if (!gap) break;
    tried.add(`${gap.wallId}@${gap.point.x},${gap.point.y}`);
    const wall = walls.find((w) => w.id === gap.wallId);
    if (!wall) continue;
    const half = (w: Wall) => (w.thickness ?? NEW_WALL_THICKNESS) / 2;
    const touching = walls.filter(
      (o) =>
        o.id !== wall.id &&
        distance(nearestOnSegment(gap.point, o.start, o.end).point, gap.point) <=
          half(wall) + half(o),
    );
    if (touching.length === 0) continue;
    // Along the wall's own line if it meets one of them there, else the nearest point.
    const along = extension(wall, gap.point, touching, half(wall) * 2 + 0.15);
    const nearest = touching
      .map((o) => ({ wallId: o.id, point: nearestOnSegment(gap.point, o.start, o.end).point }))
      .sort((a, b) => distance(a.point, gap.point) - distance(b.point, gap.point))[0];
    const to = along && distance(along.point, gap.point) <= half(wall) * 2 + 0.15 ? along : nearest;
    if (!to) continue;
    const after = joinEnd(next, floorId, gap.point, to.point, to.wallId);
    if (after !== next) next = after;
  }
  return next;
}

/**
 * Splits each wall where another wall's end meets it between its corners, so
 * they share a corner, and drops a wall that lies exactly on another.
 */
function splitAtJoins(house: House, floorId: string): House {
  let next = house;
  const tried = new Set<string>();
  for (let guard = 0; guard < 500; guard++) {
    const walls = floorWalls(next, floorId);
    let hit: { wallId: string; at: Point } | undefined;
    for (const w of walls) {
      for (const p of walls.filter((o) => o.id !== w.id).flatMap((o) => [o.start, o.end])) {
        if (samePoint(p, w.start) || samePoint(p, w.end) || tried.has(`${w.id}@${p.x},${p.y}`))
          continue;
        if (distance(nearestOnSegment(p, w.start, w.end).point, p) <= SAME_POINT) {
          hit = { wallId: w.id, at: p };
          break;
        }
      }
      if (hit) break;
    }
    if (!hit) break;
    tried.add(`${hit.wallId}@${hit.at.x},${hit.at.y}`);
    next = splitWall(next, hit.wallId, hit.at).house;
  }
  // Two walls on the same two corners (e.g. one drawn over another): keep the first.
  const walls = floorWalls(next, floorId);
  const twins = walls.filter((w, k) =>
    walls
      .slice(0, k)
      .some(
        (o) =>
          (samePoint(o.start, w.start) && samePoint(o.end, w.end)) ||
          (samePoint(o.start, w.end) && samePoint(o.end, w.start)),
      ),
  );
  for (const twin of twins) {
    const keep = walls.find(
      (o) =>
        o.id !== twin.id &&
        ((samePoint(o.start, twin.start) && samePoint(o.end, twin.end)) ||
          (samePoint(o.start, twin.end) && samePoint(o.end, twin.start))),
    );
    const openings = (next.apartment.openings ?? []).map((o) =>
      o.wallId === twin.id && keep ? { ...o, wallId: keep.id } : o,
    );
    next = withWalls(
      next,
      (next.apartment.walls ?? []).filter((w) => w.id !== twin.id),
      next.apartment.openings ? openings : undefined,
    );
  }
  return next;
}

export interface CloseGapsResult {
  readonly house: House;
  /** Gaps closed by moving or extending a wall end. */
  readonly closed: number;
  /** Wider gaps between walls in line, now a wall with a passage. */
  readonly passages: number;
}

/**
 * Closes gaps between walls (#156), as room scans leave them: walls that
 * cross are cut where they cross; a wall end within `reach` of another end
 * meets it halfway; one that stops short of a wall, or just beside it, is
 * carried onto it. Two ends of walls in line up to `passage` apart become a
 * wall with an opening across its whole width, i.e. a passage.
 */
export function closeGaps(
  house: House,
  floorId: string,
  reach = 0.3,
  passage = 2,
): CloseGapsResult {
  let next = splitAtJoins(cutCrossings(house, floorId), floorId);
  let closed = 0;
  for (let guard = 0; guard < 500; guard++) {
    const gap = wallGaps(next, floorId).find((g) => g.distance <= reach);
    if (!gap) break;
    const walls = floorWalls(next, floorId);
    const wall = walls.find((w) => w.id === gap.wallId);
    if (!wall) break;
    const others = walls.filter((o) => o.id !== wall.id);
    // Another loose end close by: both meet halfway.
    const partner = wallGaps(next, floorId).find(
      (g) => g.wallId !== wall.id && distance(g.point, gap.point) <= reach,
    );
    let after = next;
    if (wallLength(wall) <= reach) {
      // A short stub left where a wall ran past another: trim it off.
      after = deleteWall(next, wall.id);
    } else if (partner) {
      const middle = {
        x: (gap.point.x + partner.point.x) / 2,
        y: (gap.point.y + partner.point.y) / 2,
      };
      after = moveCorner(
        moveCorner(next, floorId, gap.point, middle),
        floorId,
        partner.point,
        middle,
      );
    } else {
      const hit = extension(wall, gap.point, others, reach);
      if (hit) after = joinEnd(next, floorId, gap.point, hit.point, hit.wallId);
      else {
        const nearest = others
          .map((o) => ({ o, p: nearestOnSegment(gap.point, o.start, o.end).point }))
          .sort((x, y) => distance(x.p, gap.point) - distance(y.p, gap.point))[0];
        if (nearest) after = joinEnd(next, floorId, gap.point, nearest.p, nearest.o.id);
      }
    }
    if (after === next) {
      // Cannot be closed (a wall would get too short): leave this one.
      reach = Math.min(reach, gap.distance - 0.001);
      continue;
    }
    next = after;
    closed++;
  }
  let passages = 0;
  const lineOf = (wall: Wall, p: Point) => {
    const other = samePoint(p, wall.start) ? wall.end : wall.start;
    const length = distance(p, other) || 1;
    return { x: (p.x - other.x) / length, y: (p.y - other.y) / length };
  };
  for (let guard = 0; guard < 100; guard++) {
    const gaps = wallGaps(next, floorId);
    const walls = floorWalls(next, floorId);
    let made = false;
    for (const a of gaps) {
      for (const b of gaps) {
        if (a.wallId === b.wallId) continue;
        const d = distance(a.point, b.point);
        if (d < MIN_OPENING || d > passage) continue;
        const wa = walls.find((w) => w.id === a.wallId);
        const wb = walls.find((w) => w.id === b.wallId);
        if (!wa || !wb) continue;
        const across = { x: (b.point.x - a.point.x) / d, y: (b.point.y - a.point.y) / d };
        const da = lineOf(wa, a.point);
        const db = lineOf(wb, b.point);
        // Both walls point at each other along the gap (within about 10 degrees).
        if (
          da.x * across.x + da.y * across.y < 0.985 ||
          -(db.x * across.x + db.y * across.y) < 0.985
        )
          continue;
        const thickness = ((wa.thickness ?? 0) + (wb.thickness ?? 0)) / 2 || NEW_WALL_THICKNESS;
        const added = addWall(next, { floorId, start: a.point, end: b.point, thickness });
        if (!added.wallId) continue;
        next = addOpeningToWall(added.house, added.wallId, "opening", { width: d }).house;
        passages++;
        made = true;
        break;
      }
      if (made) break;
    }
    if (!made) break;
  }
  return { house: splitAtJoins(next, floorId), closed, passages };
}
