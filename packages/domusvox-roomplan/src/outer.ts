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
import { lineIntersection, mm, toSegment } from "./geometry.ts";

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
  if (length < 0.3) return [];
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

/** Moves an edge of a room outline that lies on a wall: its points and the steps along it. */
function moveOutline(room: Room, moved: ReadonlyMap<string, { wall: Wall; pieces: Piece[] }>) {
  const points = [...openRing(roomOutline(room))];
  if (points.length < 3) return room;
  // For each edge: the wall it lies on, if that wall moves.
  const onWall = points.map((p, i) => {
    const q = points[(i + 1) % points.length] ?? p;
    for (const entry of moved.values()) {
      const { wall } = entry;
      const hp = toSegment(p, wall.start, wall.end);
      const hq = toSegment(q, wall.start, wall.end);
      const line = (h: { distance: number }) => h.distance < 0.06;
      // Both ends on the wall's line (allowing a little beyond its ends).
      if (line(hp) && line(hq) && Math.hypot(q.x - p.x, q.y - p.y) > 0.05) return entry;
    }
    return undefined;
  });
  const shiftAt = (entry: { wall: Wall; pieces: Piece[] }, p: Point): Point => {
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

  const moved = new Map<string, { wall: Wall; pieces: Piece[] }>();
  const newWalls = new Map<string, Wall[]>();
  // Which stretches of each outline side have a wall now, in the side's own coordinate.
  const covered = sides.map(() => [] as [number, number][]);
  let steps = 0;
  let largest = 0;
  for (const wall of wallsOnFloor(house, floorId)) {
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

  // Windows and doors move with the piece of wall they sit in.
  let openingsMoved = 0;
  const openings = (house.apartment.openings ?? []).map((o): Opening => {
    const entry = o.wallId ? moved.get(o.wallId) : undefined;
    if (!entry || o.floorId !== floorId) return o;
    const { wall, pieces } = entry;
    const centre = scale(add(o.start, o.end), 0.5);
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    const s = dot(sub(centre, wall.start), scale(sub(wall.end, wall.start), 1 / length));
    const index = Math.max(
      0,
      pieces.findIndex((p) => s >= p.from && s <= p.to),
    );
    const piece = pieces[index];
    if (!piece || piece.size < 0.005) return o;
    openingsMoved++;
    const parts = newWalls.get(wall.id);
    return {
      ...o,
      wallId: parts?.[index]?.id ?? wall.id,
      start: round(add(o.start, piece.shift)),
      end: round(add(o.end, piece.shift)),
    };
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
      const height = Math.max(0, ...wallsOnFloor(house, floorId).map((w) => w.height ?? 0));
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

  if (moved.size === 0 && added.length === 0) return { house, changes: none };
  const ids = new Set(rooms.map((r) => r.id));
  return {
    house: {
      ...house,
      apartment: {
        ...house.apartment,
        rooms: house.apartment.rooms.map((r) => (ids.has(r.id) ? moveOutline(r, moved) : r)),
        walls: [
          ...(house.apartment.walls ?? []).flatMap((w) => newWalls.get(w.id) ?? [w]),
          ...added,
        ],
        openings,
      },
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
