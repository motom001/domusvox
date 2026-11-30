/**
 * Aligns the outside walls of a floor with the building outline (from the
 * address assistant). The outline is the reference for the outer shell, the
 * scan for the inside: an outside wall the scan placed a little off is moved
 * onto the outline, a bay the scan missed becomes a step in the wall, windows
 * and doors move with their wall, and pieces of outside wall the scan missed
 * are added. The result is a proposal for the person to confirm.
 */
import {
  distanceToPolygon,
  openRing,
  pointInPolygon,
  roomOutline,
  roomsOnFloor,
  wallsOnFloor,
  boundingRect,
  type House,
  type Opening,
  type Point,
  type Room,
  type Wall,
} from "@domusvox/core";
import { lineIntersection, mm } from "./geometry.ts";

/** Usual thickness of an outside wall, used when the scan has none. */
const OUTER_THICKNESS = 0.36;
/** Walls further than this from the outline are left alone (metres). */
const MAX_SHIFT = 0.6;
/** Walls and outline sides count as parallel below this angle. */
const PARALLEL = Math.sin((8 * Math.PI) / 180);
/** Gaps in the outside wall shorter than this are not filled (metres). */
const MIN_GAP = 0.4;
/** A new wall piece belongs to a room this close to it (metres). */
const ROOM_REACH = 1;
/** Walls shorter than this are not moved on their own (metres). */
const MIN_PIECE = 0.1;
/** Wall ends this close are joined at a corner (metres). */
const JOIN = 0.6;

export interface OuterWallChanges {
  /** Outside walls moved onto the outline. */
  readonly moved: number;
  /** The largest move, in metres. */
  readonly largest: number;
  /** Steps added where the outline has a bay or recess the scan missed. */
  readonly steps: number;
  /** Windows and doors that moved with their wall. */
  readonly openings: number;
  /** Pieces of outside wall added where the scan had none, and their length in metres. */
  readonly added: number;
  readonly addedLength: number;
}

interface Side {
  readonly a: Point;
  readonly u: Point;
  /** Points into the building. */
  readonly n: Point;
  readonly length: number;
}

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const scale = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const round = (p: Point): Point => ({ x: mm(p.x), y: mm(p.y) });

function sidesOf(outline: readonly Point[]): Side[] {
  const ring = openRing(outline);
  const area = ring.reduce((s, p, i) => s + cross(p, ring[(i + 1) % ring.length] ?? p), 0);
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.05) return [];
    const u = scale(sub(b, a), 1 / length);
    // With a positive shoelace sum the inside lies to the left of each side (x right, y down: rotate +90°).
    const n = area > 0 ? { x: -u.y, y: u.x } : { x: u.y, y: -u.x };
    return [{ a, u, n, length }];
  });
}

/** A stretch of a wall that belongs to one side of the outline, and how far it moves. */
interface Piece {
  from: number;
  to: number;
  readonly side: number;
  readonly shift: Point;
  readonly size: number;
}

/** The pieces of a wall along the outline sides it runs next to, covering the whole wall. */
function piecesOf(wall: Wall, sides: readonly Side[], thickness: number): Piece[] {
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
  if (length < MIN_PIECE) return [];
  const w = scale(sub(wall.end, wall.start), 1 / length);
  const found: Piece[] = [];
  sides.forEach((side, index) => {
    if (Math.abs(cross(w, side.u)) > PARALLEL) return;
    // Distance of the wall's centre line from the side, measured into the building.
    const mid = scale(add(wall.start, wall.end), 0.5);
    const inside = dot(sub(mid, side.a), side.n);
    const move = thickness / 2 - inside;
    if (Math.abs(move) > MAX_SHIFT) return;
    // The part of the wall alongside this side, in the wall's own coordinate.
    const along = (p: Point) => dot(sub(p, wall.start), w);
    const s0 = along(side.a);
    const s1 = along(add(side.a, scale(side.u, side.length)));
    const from = Math.max(0, Math.min(s0, s1));
    const to = Math.min(length, Math.max(s0, s1));
    if (to - from < 0.1) return;
    found.push({ from, to, side: index, shift: scale(side.n, move), size: Math.abs(move) });
  });
  if (found.length === 0) return [];
  // Where two sides overlap the same stretch, the nearer one wins.
  found.sort((p, q) => p.from - q.from || p.size - q.size);
  const pieces: Piece[] = [];
  for (const piece of found) {
    const last = pieces.at(-1);
    if (last && piece.from < last.to) {
      if (piece.size < last.size) {
        last.to = piece.from;
        if (last.to - last.from < 0.05) pieces.pop();
        pieces.push(piece);
      } else if (piece.to > last.to) {
        pieces.push({ ...piece, from: last.to });
      }
    } else {
      pieces.push(piece);
    }
  }
  // Close the gaps between pieces (e.g. at a step) halfway, and run to both ends.
  const first = pieces[0];
  const last = pieces.at(-1);
  if (first) first.from = 0;
  if (last) last.to = length;
  for (let i = 1; i < pieces.length; i++) {
    const before = pieces[i - 1];
    const piece = pieces[i];
    if (before && piece && piece.from > before.to) {
      const middle = (before.to + piece.from) / 2;
      before.to = middle;
      piece.from = middle;
    }
  }
  return pieces;
}

const at = (wall: Wall, s: number): Point => {
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) || 1;
  return add(wall.start, scale(sub(wall.end, wall.start), s / length));
};

const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 0.02;

/** A wall that moves, and how its stretches move. */
interface Entry {
  readonly wall: Wall;
  readonly pieces: Piece[];
}

/** Distance of a point from the infinite line of a wall, and where along the wall it lies. */
function fromLine(p: Point, wall: Wall): { distance: number; along: number; length: number } {
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) || 1;
  const w = scale(sub(wall.end, wall.start), 1 / length);
  const d = sub(p, wall.start);
  return { distance: Math.abs(cross(w, d)), along: dot(d, w), length };
}

/**
 * True if the segment p-q lies on a wall: parallel, within half the wall's
 * thickness of its centre line (room outlines may follow the wall's face),
 * and overlapping it. Scanned walls often stop short of the room's corners.
 */
function onLine(p: Point, q: Point, wall: Wall): boolean {
  const reach = Math.max(0.06, (wall.thickness ?? 0) / 2 + 0.03);
  const hp = fromLine(p, wall);
  const hq = fromLine(q, wall);
  if (hp.distance > reach || hq.distance > reach) return false;
  const lo = Math.min(hp.along, hq.along);
  const hi = Math.max(hp.along, hq.along);
  return Math.min(hi, hp.length) - Math.max(lo, 0) > 0.05;
}

/** A stand-in wall along a segment, to work out how a room edge or window without a wall moves. */
const pseudo = (start: Point, end: Point, floorId: string): Wall => ({
  id: "",
  floorId,
  roomIds: [],
  start,
  end,
  thickness: OUTER_THICKNESS,
});

/** Moves an edge of a room outline that lies on a wall: its points and the steps along it. */
function moveOutline(
  room: Room,
  moved: ReadonlyMap<string, Entry>,
  own: (p: Point, q: Point) => Entry | undefined,
) {
  const points = [...openRing(roomOutline(room))];
  if (points.length < 3) return room;
  // For each edge: the wall it lies on, if that wall moves, else the outline sides it runs along.
  const onWall = points.map((p, i) => {
    const q = points[(i + 1) % points.length] ?? p;
    if (Math.hypot(q.x - p.x, q.y - p.y) <= 0.05) return undefined;
    for (const entry of moved.values()) {
      if (onLine(p, q, entry.wall)) return entry;
    }
    return own(p, q);
  });
  const shiftAt = (entry: Entry, p: Point): Point => {
    const length = Math.hypot(
      entry.wall.end.x - entry.wall.start.x,
      entry.wall.end.y - entry.wall.start.y,
    );
    const s = dot(
      sub(p, entry.wall.start),
      scale(sub(entry.wall.end, entry.wall.start), 1 / length),
    );
    const piece =
      entry.pieces.find((x) => s >= x.from - 1e-6 && s <= x.to + 1e-6) ??
      (s < 0 ? entry.pieces[0] : entry.pieces.at(-1));
    return piece?.shift ?? { x: 0, y: 0 };
  };
  const result: Point[] = [];
  points.forEach((p, i) => {
    const previous = points[(i + points.length - 1) % points.length] ?? p;
    const next = points[(i + 1) % points.length] ?? p;
    const before = onWall[(i + points.length - 1) % points.length];
    const after = onWall[i];
    // The corner moves to where the two moved edges meet.
    let corner = p;
    if (before && after) {
      const v1 = shiftAt(before, p);
      const v2 = shiftAt(after, p);
      corner =
        lineIntersection(add(previous, v1), add(p, v1), add(p, v2), add(next, v2)) ?? add(p, v1);
    } else if (before) {
      corner = add(p, shiftAt(before, p));
    } else if (after) {
      corner = add(p, shiftAt(after, p));
    }
    result.push(round(corner));
    // Steps inside the edge, where the wall changes from one side of the outline to another.
    if (after) {
      const { wall, pieces } = after;
      const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
      const w = scale(sub(wall.end, wall.start), 1 / length);
      const sp = dot(sub(p, wall.start), w);
      const sq = dot(sub(next, wall.start), w);
      const forward = sq > sp;
      const bounds = pieces
        .slice(0, -1)
        .map((piece, k) => ({
          s: piece.to,
          from: piece.shift,
          to: pieces[k + 1]?.shift ?? piece.shift,
        }))
        .filter((b) => b.s > Math.min(sp, sq) + 0.01 && b.s < Math.max(sp, sq) - 0.01)
        .sort((x, y) => (forward ? x.s - y.s : y.s - x.s));
      for (const b of bounds) {
        const point = at(wall, b.s);
        const [first, second] = forward ? [b.from, b.to] : [b.to, b.from];
        if (!near(first, second)) {
          result.push(round(add(point, first)), round(add(point, second)));
        }
      }
    }
  });
  const outline = result.filter((p, i) => !near(p, result[(i + 1) % result.length] ?? p));
  return { ...room, outline, area: boundingRect(outline) };
}

/**
 * Proposes outside walls of a floor that follow the building outline. Returns
 * the changed house and what changed; the house is unchanged if nothing fits.
 */
export function alignOuterWalls(
  house: House,
  floorId: string,
): { house: House; changes: OuterWallChanges } {
  const none: OuterWallChanges = {
    moved: 0,
    largest: 0,
    steps: 0,
    openings: 0,
    added: 0,
    addedLength: 0,
  };
  const outline = house.building.site?.outline;
  if (!outline || openRing(outline).length < 3) return { house, changes: none };
  const sides = sidesOf(outline);
  const rooms = roomsOnFloor(house, floorId);
  const taken = new Set([
    ...house.apartment.rooms.map((r) => r.id),
    ...(house.apartment.walls ?? []).map((w) => w.id),
    ...(house.apartment.openings ?? []).map((o) => o.id),
  ]);
  const freshId = (base: string) => {
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    taken.add(id);
    return id;
  };

  const moved = new Map<string, Entry>();
  const newWalls = new Map<string, Wall[]>();
  // Which stretches of each outline side have a wall now, in the side's own coordinate.
  const covered = sides.map(() => [] as [number, number][]);
  let steps = 0;
  let largest = 0;
  const floorWalls = wallsOnFloor(house, floorId);
  for (const wall of floorWalls) {
    const thickness =
      (wall.thickness ?? 0) >= 0.2 ? (wall.thickness ?? OUTER_THICKNESS) : OUTER_THICKNESS;
    const pieces = piecesOf(wall, sides, thickness);
    if (pieces.length === 0) continue;
    moved.set(wall.id, { wall, pieces });
    const parts: Wall[] = pieces.map((piece, i) => ({
      ...wall,
      id: i === 0 ? wall.id : freshId(`${wall.id}-${i + 1}`),
      start: round(add(at(wall, piece.from), piece.shift)),
      end: round(add(at(wall, piece.to), piece.shift)),
      thickness,
    }));
    // A step where the wall changes from one side of the outline to the next.
    pieces.slice(0, -1).forEach((piece, i) => {
      const next = pieces[i + 1];
      if (!next) return;
      const point = at(wall, piece.to);
      const a = round(add(point, piece.shift));
      const b = round(add(point, next.shift));
      if (Math.hypot(b.x - a.x, b.y - a.y) < 0.03) return;
      steps++;
      parts.push({ ...wall, id: freshId(`${wall.id}-step`), start: a, end: b, thickness });
    });
    newWalls.set(wall.id, parts);
    for (const piece of pieces) {
      largest = Math.max(largest, piece.size);
      const side = sides[piece.side];
      if (!side) continue;
      const s = (p: Point) => dot(sub(p, side.a), side.u);
      const s0 = s(at(wall, piece.from));
      const s1 = s(at(wall, piece.to));
      covered[piece.side]?.push([Math.min(s0, s1), Math.max(s0, s1)]);
    }
  }

  // Close the corners: two outside walls that came near each other meet where their lines cross.
  const ends = [...moved.values()].flatMap(({ wall, pieces }) => {
    const parts = newWalls.get(wall.id) ?? [];
    const first = parts[0];
    const last = parts[pieces.length - 1];
    return first && last
      ? [
          { wall: wall.id, part: first, key: "start" as const },
          { wall: wall.id, part: last, key: "end" as const },
        ]
      : [];
  });
  const joined = new Set<(typeof ends)[number]>();
  const pairs = ends
    .flatMap((e, i) =>
      ends.slice(i + 1).map((f) => ({
        e,
        f,
        gap: Math.hypot(e.part[e.key].x - f.part[f.key].x, e.part[e.key].y - f.part[f.key].y),
      })),
    )
    .filter((x) => x.e.wall !== x.f.wall && x.gap < JOIN)
    .sort((x, y) => x.gap - y.gap);
  for (const { e, f } of pairs) {
    if (joined.has(e) || joined.has(f)) continue;
    const d1 = sub(e.part.end, e.part.start);
    const d2 = sub(f.part.end, f.part.start);
    const sin = Math.abs(cross(d1, d2)) / (Math.hypot(d1.x, d1.y) * Math.hypot(d2.x, d2.y) || 1);
    if (sin < PARALLEL) continue;
    const x = lineIntersection(e.part.start, e.part.end, f.part.start, f.part.end);
    if (!x) continue;
    const pe = e.part[e.key];
    const pf = f.part[f.key];
    if (Math.hypot(x.x - pe.x, x.y - pe.y) > JOIN || Math.hypot(x.x - pf.x, x.y - pf.y) > JOIN) {
      continue;
    }
    const corner = round(x);
    replacePart(e.wall, e.part, { ...e.part, [e.key]: corner });
    replacePart(f.wall, f.part, { ...f.part, [f.key]: corner });
    joined.add(e).add(f);
  }
  function replacePart(wallId: string, part: Wall, next: Wall) {
    const parts = newWalls.get(wallId);
    if (!parts) return;
    const index = parts.indexOf(part);
    if (index >= 0) parts[index] = next;
    for (const end of ends) if (end.part === part) end.part = next;
  }

  // Inside walls that met a moved outside wall follow it, so no gap opens at the junction.
  const kept = floorWalls.filter((w) => !moved.has(w.id));
  const reached = new Map<string, Wall>();
  for (const wall of kept) {
    let next = wall;
    for (const key of ["start", "end"] as const) {
      const p = wall[key];
      for (const { wall: outer, pieces } of moved.values()) {
        const hit = fromLine(p, outer);
        const reach = Math.max(0.06, (outer.thickness ?? 0) / 2 + 0.03);
        if (hit.distance > reach || hit.along < -0.05 || hit.along > hit.length + 0.05) continue;
        const piece =
          pieces.find((x) => hit.along >= x.from - 1e-6 && hit.along <= x.to + 1e-6) ?? pieces[0];
        if (!piece || piece.size < 0.005) break;
        const x = lineIntersection(
          wall.start,
          wall.end,
          add(outer.start, piece.shift),
          add(outer.end, piece.shift),
        );
        if (x) next = { ...next, [key]: round(x) };
        break;
      }
    }
    if (next !== wall) reached.set(wall.id, next);
  }

  // A room edge on a moved wall moves with it; an edge along the outline without a wall moves onto it too.
  const ids = new Set(rooms.map((r) => r.id));
  const alongOutline = (room: Room) => (p: Point, q: Point) => {
    const wall = pseudo(p, q, floorId);
    const pieces = piecesOf(wall, sides, OUTER_THICKNESS);
    const mid = scale(add(p, q), 0.5);
    // Not when another room lies between this edge and the outline.
    const between = pieces.some((piece) => {
      if (piece.size < 0.02) return false;
      const probe = add(mid, scale(piece.shift, Math.min(1, 0.1 / piece.size)));
      return rooms.some((r) => r.id !== room.id && pointInPolygon(probe, roomOutline(r)));
    });
    return pieces.length > 0 && !between ? { wall, pieces } : undefined;
  };
  const movedRooms = house.apartment.rooms.map((r) =>
    ids.has(r.id) ? moveOutline(r, moved, alongOutline(r)) : r,
  );

  // Windows and doors move with their wall, found by its id or where they lie;
  // one without a wall moves onto the outline like the wall it sits in would.
  let openingsMoved = 0;
  const shiftOf = (o: Opening): Point | undefined => {
    const centre = scale(add(o.start, o.end), 0.5);
    const byId = o.wallId ? moved.get(o.wallId) : undefined;
    const entry =
      (byId && onLine(o.start, o.end, byId.wall) ? byId : undefined) ??
      [...moved.values()].find((m) => onLine(o.start, o.end, m.wall));
    if (entry) {
      const hit = fromLine(centre, entry.wall);
      const piece =
        entry.pieces.find((x) => hit.along >= x.from - 1e-6 && hit.along <= x.to + 1e-6) ??
        (hit.along < 0 ? entry.pieces[0] : entry.pieces.at(-1));
      return piece?.shift;
    }
    const own = piecesOf(pseudo(o.start, o.end, floorId), sides, OUTER_THICKNESS);
    const hit = own.find((x) => {
      const s = dot(
        sub(centre, o.start),
        scale(sub(o.end, o.start), 1 / (Math.hypot(o.end.x - o.start.x, o.end.y - o.start.y) || 1)),
      );
      return s >= x.from - 1e-6 && s <= x.to + 1e-6;
    });
    return (hit ?? own[0])?.shift;
  };
  const shifted = (house.apartment.openings ?? []).map((o): Opening => {
    if (o.floorId !== floorId) return o;
    const shift = shiftOf(o);
    if (!shift || Math.hypot(shift.x, shift.y) < 0.005) return o;
    openingsMoved++;
    return { ...o, start: round(add(o.start, shift)), end: round(add(o.end, shift)) };
  });

  // Pieces of outside wall the scan missed, next to a room of this floor.
  const added: Wall[] = [];
  let addedLength = 0;
  sides.forEach((side, k) => {
    // Only along the rooms of this home: where their corners come close to this side.
    const along = rooms
      .flatMap((r) => openRing(roomOutline(r)))
      .filter((p) => Math.abs(dot(sub(p, side.a), side.n)) <= ROOM_REACH)
      .map((p) => dot(sub(p, side.a), side.u));
    if (along.length < 2) return;
    // A little beyond the rooms, to the walls around the corner, but not into the corner itself.
    const reach: [number, number] = [
      Math.max(OUTER_THICKNESS / 2, Math.min(...along) - 0.3),
      Math.min(side.length - OUTER_THICKNESS / 2, Math.max(...along) + 0.3),
    ];
    const spans = [...(covered[k] ?? [])].sort((p, q) => p[0] - q[0]);
    const gaps: [number, number][] = [];
    let from = reach[0];
    for (const [s0, s1] of spans) {
      const end = Math.min(s0, reach[1]);
      if (end - from >= MIN_GAP) gaps.push([from, end]);
      from = Math.max(from, s1);
    }
    if (reach[1] - from >= MIN_GAP) gaps.push([from, reach[1]]);
    for (const [g0, g1] of gaps) {
      const inset = scale(side.n, OUTER_THICKNESS / 2);
      const start = add(add(side.a, scale(side.u, g0)), inset);
      const end = add(add(side.a, scale(side.u, g1)), inset);
      const middle = scale(add(start, end), 0.5);
      const nearest = rooms
        .map((r) => ({ room: r, gap: distanceToPolygon(middle, roomOutline(r)) }))
        .sort((p, q) => p.gap - q.gap)[0];
      // Only where a room of this home lies next to it, not along a neighbour's flat.
      if (!nearest || nearest.gap > ROOM_REACH) continue;
      const height = Math.max(0, ...floorWalls.map((w) => w.height ?? 0));
      added.push({
        id: freshId(`outer-wall-${k + 1}`),
        floorId,
        roomIds: [nearest.room.id],
        start: round(start),
        end: round(end),
        thickness: OUTER_THICKNESS,
        ...(height > 0 ? { height } : {}),
      });
      addedLength += g1 - g0;
    }
  });

  if (moved.size === 0 && added.length === 0 && openingsMoved === 0) {
    return { house, changes: none };
  }
  const walls = dropDoubles(floorId, [
    ...(house.apartment.walls ?? []).flatMap((w) => newWalls.get(w.id) ?? [reached.get(w.id) ?? w]),
    ...added,
  ]);
  // Every window and door sits in the wall now under it.
  const openings = shifted.map((o): Opening => {
    if (o.floorId !== floorId) return o;
    const centre = scale(add(o.start, o.end), 0.5);
    const under = walls.find(
      (w) =>
        w.floorId === floorId &&
        (() => {
          const hit = fromLine(centre, w);
          return hit.distance < 0.05 && hit.along > -0.05 && hit.along < hit.length + 0.05;
        })(),
    );
    if (under) return { ...o, wallId: under.id };
    if (o.wallId && walls.some((w) => w.id === o.wallId)) return o;
    const rest = { ...o };
    delete rest.wallId;
    return rest;
  });
  return {
    house: {
      ...house,
      apartment: { ...house.apartment, rooms: movedRooms, walls, openings },
    },
    changes: {
      moved: moved.size,
      largest: Math.round(largest * 100) / 100,
      steps,
      openings: openingsMoved,
      added: added.length,
      addedLength: Math.round(addedLength * 100) / 100,
    },
  };
}

/** Removes a wall that lies on a longer one of the same floor (a scan that saw one wall twice). */
function dropDoubles(floorId: string, walls: readonly Wall[]): Wall[] {
  const length = (w: Wall) => Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
  const inside = (a: Wall, b: Wall) => {
    const hs = fromLine(a.start, b);
    const he = fromLine(a.end, b);
    return (
      a.floorId === floorId &&
      b.floorId === floorId &&
      hs.distance < 0.05 &&
      he.distance < 0.05 &&
      Math.min(hs.along, he.along) > -0.05 &&
      Math.max(hs.along, he.along) < hs.length + 0.05
    );
  };
  return walls.filter(
    (a, i) =>
      !walls.some(
        (b, j) =>
          j !== i &&
          inside(a, b) &&
          (length(b) > length(a) + 1e-6 || (length(b) >= length(a) - 1e-6 && j < i)),
      ),
  );
}

const WORDS = {
  en: {
    nothing: "The outside walls already follow the house outline.",
    moved: (n: number, cm: number) =>
      `${n === 1 ? "One outside wall moves" : `${n} outside walls move`} onto the house outline, by up to ${cm} cm.`,
    steps: (n: number) =>
      n === 1
        ? "One step added where the house has a bay or recess."
        : `${n} steps added where the house has bays or recesses.`,
    openings: (n: number) =>
      n === 1
        ? "One window or door moves with its wall."
        : `${n} windows and doors move with their walls.`,
    added: (n: number, m: string) =>
      n === 1
        ? `One missing piece of outside wall added (${m} m).`
        : `${n} missing pieces of outside wall added (${m} m).`,
  },
  de: {
    nothing: "Die Außenwände folgen schon dem Hausumriss.",
    moved: (n: number, cm: number) =>
      `${n === 1 ? "Eine Außenwand rückt" : `${n} Außenwände rücken`} auf den Hausumriss, um bis zu ${cm} cm.`,
    steps: (n: number) =>
      n === 1
        ? "Eine Stufe ergänzt, wo das Haus einen Vorsprung oder Rücksprung hat."
        : `${n} Stufen ergänzt, wo das Haus Vorsprünge oder Rücksprünge hat.`,
    openings: (n: number) =>
      n === 1
        ? "Ein Fenster oder eine Tür wandert mit der Wand mit."
        : `${n} Fenster und Türen wandern mit ihren Wänden mit.`,
    added: (n: number, m: string) =>
      n === 1
        ? `Ein fehlendes Stück Außenwand ergänzt (${m} m).`
        : `${n} fehlende Stücke Außenwand ergänzt (${m} m).`,
  },
} as const;

/** What the alignment changes, as short sentences (English and German; others fall back to English). */
export function describeOuterWalls(changes: OuterWallChanges, language: string): string[] {
  const lang = language.toLowerCase().startsWith("de") ? "de" : "en";
  const words = WORDS[lang];
  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const lines: string[] = [];
  if (changes.moved > 0) lines.push(words.moved(changes.moved, Math.round(changes.largest * 100)));
  if (changes.steps > 0) lines.push(words.steps(changes.steps));
  if (changes.openings > 0) lines.push(words.openings(changes.openings));
  if (changes.added > 0) lines.push(words.added(changes.added, number.format(changes.addedLength)));
  return lines.length > 0 ? lines : [words.nothing];
}
