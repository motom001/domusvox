import {
  boundingRect,
  roomOutline,
  type House,
  type LocalizedName,
  type Opening,
  type OpeningKind,
  type Point,
  type Room,
  type Wall,
} from "./model.ts";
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
  return {
    ...house,
    apartment: {
      ...house.apartment,
      walls,
      ...(openings || house.apartment.openings
        ? { openings: openings ?? house.apartment.openings ?? [] }
        : {}),
    },
  };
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
  return next;
}

/** Walls along the house outline, e.g. to start a plan from scratch. */
export function wallsFromOutline(
  house: House,
  floorId: string,
  outline: readonly Point[],
  thickness = 0.3,
): House {
  let next = house;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length] ?? a;
    next = addWall(next, { floorId, start: a, end: b, thickness }).house;
  });
  return next;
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

/** Smallest area walls must close in to become a room, in square metres. */
export const MIN_ROOM_AREA = 0.5;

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
      if (outline.length >= 3 && signedArea(outline) >= MIN_ROOM_AREA) {
        areas.push({ outline, wallIds: [...new Set(wallIds)] });
      }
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
  for (const area of areas) {
    const existing = onFloor.find((r) => {
      if (taken.has(r.id)) return false;
      const { x, y, width, depth } = r.area;
      return pointInPolygon({ x: x + width / 2, y: y + depth / 2 }, area.outline);
    });
    const outline = area.outline.map(roundPoint);
    let room: Room;
    if (existing) {
      taken.add(existing.id);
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
    house: {
      ...house,
      apartment: { ...house.apartment, rooms, walls, ...(openings ? { openings } : {}) },
    },
    added,
    notClosed: onFloor.filter((r) => !taken.has(r.id)).map((r) => r.id),
  };
}
