/**
 * Splits a whole floor into rooms. RoomPlan's multi-room export gives all walls
 * in one frame, one floor and a label with a centre point per room, but no room
 * outlines (issue #32).
 *
 * Real scans have gaps: a wall piece was not captured, a passage has no wall.
 * So instead of looking for closed wall rings, the floor is laid out as a fine
 * grid, the walls block cells, and every room grows from its label at the same
 * speed until it meets a wall or another room. A gap is shared fairly between
 * the rooms on both sides; open-plan rooms meet halfway.
 */
import { distance, lineIntersection, polygonArea, toSegment, type Point } from "./geometry.ts";

export interface FloorWall {
  readonly start: Point;
  readonly end: Point;
  readonly thickness: number;
}

export interface RoomSeed {
  /** Room label, e.g. "kitchen". */
  readonly label: string;
  readonly at: Point;
  /** The room's own floor, when the scan app drew it (Polycam): its cells start in this room. */
  readonly area?: readonly Triangle[];
}

export interface FloorArea {
  /** Index into the seeds, or undefined for an enclosed area without a label. */
  readonly seed?: number;
  readonly outline: Point[];
  /** Indexes of the walls that bound this area. */
  readonly walls: number[];
}

const CELL = 0.05;
/** Walls block at least this far from their centre line, so thin scans still separate rooms. */
const MIN_HALF_WALL = 0.06;
/** Unlabelled areas narrower than this (roughly) are wall cavities, not rooms. */
const MIN_WIDTH = 0.45;
/** A wall counts for a room if it bounds the room over at least this length. */
const MIN_CONTACT = 0.4;

type Triangle = readonly [Point, Point, Point];

function inTriangle(p: Point, [a, b, c]: Triangle): boolean {
  const side = (u: Point, v: Point) => (v.x - u.x) * (p.y - u.y) - (v.y - u.y) * (p.x - u.x);
  const d1 = side(a, b);
  const d2 = side(b, c);
  const d3 = side(c, a);
  const negative = d1 < 0 || d2 < 0 || d3 < 0;
  const positive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(negative && positive);
}

const perimeter = (points: readonly Point[]): number =>
  points.reduce((sum, p, i) => sum + distance(p, points[(i + 1) % points.length] ?? p), 0);

/** Douglas–Peucker on a closed outline. */
function simplify(points: readonly Point[], tolerance: number): Point[] {
  const reduce = (list: readonly Point[]): Point[] => {
    if (list.length < 3) return [...list];
    const first = list[0] ?? { x: 0, y: 0 };
    const last = list.at(-1) ?? first;
    let worst = 0;
    let index = 0;
    for (let i = 1; i < list.length - 1; i++) {
      const d = toSegment(list[i] ?? first, first, last).distance;
      if (d > worst) {
        worst = d;
        index = i;
      }
    }
    if (worst <= tolerance) return [first, last];
    return [...reduce(list.slice(0, index + 1)).slice(0, -1), ...reduce(list.slice(index))];
  };
  // Split the ring at its two most distant points, simplify both halves.
  const start = 0;
  let far = 0;
  points.forEach((p, i) => {
    if (distance(p, points[start] ?? p) > distance(points[far] ?? p, points[start] ?? p)) far = i;
  });
  const a = reduce(points.slice(start, far + 1));
  const b = reduce([...points.slice(far), points[start] ?? { x: 0, y: 0 }]);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

export function splitFloor(
  walls: readonly FloorWall[],
  seeds: readonly RoomSeed[],
  floor: readonly Triangle[],
  minArea = 1,
): FloorArea[] {
  const all = walls.flatMap((w) => [w.start, w.end]);
  if (all.length === 0) return [];
  const minX = Math.min(...all.map((p) => p.x)) - 0.5;
  const minY = Math.min(...all.map((p) => p.y)) - 0.5;
  const cols = Math.ceil((Math.max(...all.map((p) => p.x)) + 0.5 - minX) / CELL);
  const rows = Math.ceil((Math.max(...all.map((p) => p.y)) + 0.5 - minY) / CELL);
  const centre = (i: number): Point => ({
    x: minX + ((i % cols) + 0.5) * CELL,
    y: minY + (Math.floor(i / cols) + 0.5) * CELL,
  });
  const cellAt = (p: Point) =>
    Math.floor((p.y - minY) / CELL) * cols + Math.floor((p.x - minX) / CELL);

  // -1 outside, -2 free, >= 1000 blocked by wall (1000 + index), >= 0 room
  const OUTSIDE = -1;
  const FREE = -2;
  const WALL = 1000;
  const grid = new Int32Array(cols * rows).fill(OUTSIDE);
  // Inside: on the floor if the scan has one, else between the walls (their bounding box).
  for (let i = 0; i < grid.length; i++) {
    const p = centre(i);
    if (floor.length === 0 || floor.some((t) => inTriangle(p, t))) grid[i] = FREE;
  }
  walls.forEach((wall, w) => {
    const half = Math.max(wall.thickness / 2, MIN_HALF_WALL);
    const x0 = Math.min(wall.start.x, wall.end.x) - half;
    const x1 = Math.max(wall.start.x, wall.end.x) + half;
    const y0 = Math.min(wall.start.y, wall.end.y) - half;
    const y1 = Math.max(wall.start.y, wall.end.y) + half;
    for (let y = y0; y <= y1 + CELL; y += CELL) {
      for (let x = x0; x <= x1 + CELL; x += CELL) {
        const i = cellAt({ x, y });
        if (i < 0 || i >= grid.length) continue;
        if (toSegment(centre(i), wall.start, wall.end).distance <= half) grid[i] = WALL + w;
      }
    }
  });

  // Grow all rooms at once from their labels (breadth first = same speed).
  const neighbours = (i: number) => {
    const x = i % cols;
    const list: number[] = [];
    if (x > 0) list.push(i - 1);
    if (x < cols - 1) list.push(i + 1);
    if (i >= cols) list.push(i - cols);
    if (i < grid.length - cols) list.push(i + cols);
    return list;
  };
  const queue: number[] = [];
  // Rooms whose floor the app drew take their own floor first; growth then fills the gaps.
  if (seeds.some((seed) => seed.area && seed.area.length > 0)) {
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] !== FREE) continue;
      const p = centre(i);
      const s = seeds.findIndex((seed) => seed.area?.some((t) => inTriangle(p, t)));
      if (s >= 0) {
        grid[i] = s;
        queue.push(i);
      }
    }
  }
  seeds.forEach((seed, s) => {
    if (seed.area && queue.some((i) => grid[i] === s)) return;
    // The label may sit on furniture or a wall edge: start at the nearest free cell.
    let best = -1;
    let bestGap = Infinity;
    const c = cellAt(seed.at);
    for (let dy = -20; dy <= 20; dy++) {
      for (let dx = -20; dx <= 20; dx++) {
        const i = c + dy * cols + dx;
        if (i < 0 || i >= grid.length || grid[i] !== FREE) continue;
        const gap = Math.hypot(dx, dy);
        if (gap < bestGap) {
          bestGap = gap;
          best = i;
        }
      }
    }
    if (best >= 0) {
      grid[best] = s;
      queue.push(best);
    }
  });
  let next = seeds.length;
  const grow = (from: number[]) => {
    // The loop also visits cells pushed while it runs (breadth first).
    for (const i of from) {
      for (const n of neighbours(i)) {
        if (grid[n] === FREE) {
          grid[n] = grid[i] ?? FREE;
          from.push(n);
        }
      }
    }
  };
  grow(queue);
  // Enclosed areas without a label (a closet, a shaft) become rooms of their own.
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === FREE) {
      grid[i] = next++;
      grow([i]);
    }
  }
  // Rooms reach to the middle of their walls: give wall cells to the nearer room.
  const owner = Int32Array.from(grid);
  for (let i = 0; i < grid.length; i++) {
    if ((grid[i] ?? 0) < WALL) continue;
    const wall = walls[(grid[i] ?? WALL) - WALL];
    if (!wall) continue;
    // Look across the wall on both sides for the nearest room cell.
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const length = Math.hypot(dx, dy) || 1;
    const normal = { x: -dy / length, y: dx / length };
    const p = centre(i);
    const offset = (p.x - wall.start.x) * normal.x + (p.y - wall.start.y) * normal.y;
    const side = offset >= 0 ? 1 : -1;
    const reach = Math.max(wall.thickness / 2, MIN_HALF_WALL) + 2 * CELL;
    const probe = cellAt({
      x: p.x + normal.x * side * (reach - Math.abs(offset)),
      y: p.y + normal.y * side * (reach - Math.abs(offset)),
    });
    const room = grid[probe] ?? OUTSIDE;
    if (room >= 0 && room < WALL) owner[i] = room;
  }

  const areas: FloorArea[] = [];
  for (let room = 0; room < next; room++) {
    const cells: number[] = [];
    for (let i = 0; i < owner.length; i++) if (owner[i] === room) cells.push(i);
    if (cells.length * CELL * CELL < minArea) continue;
    const outline = snapToWalls(traceOutline(cells, owner, room, cols, minX, minY), walls);
    const size = polygonArea(outline);
    if (outline.length < 3 || size < minArea) continue;
    // An unlabelled sliver between two walls (a cavity, a shaft) is not a room.
    if (room >= seeds.length && size / (perimeter(outline) / 2) < MIN_WIDTH) continue;
    // Walls touching the room's free cells.
    const contact = new Map<number, number>();
    for (const i of cells) {
      if ((grid[i] ?? 0) >= 0 && (grid[i] ?? 0) < WALL) {
        for (const n of neighbours(i)) {
          const g = grid[n] ?? 0;
          if (g >= WALL) contact.set(g - WALL, (contact.get(g - WALL) ?? 0) + 1);
        }
      }
    }
    areas.push({
      ...(room < seeds.length ? { seed: room } : {}),
      outline,
      walls: [...contact]
        .filter(([, n]) => n * CELL >= MIN_CONTACT)
        .map(([w]) => w)
        .sort((a, b) => a - b),
    });
  }
  return areas;
}

/**
 * Puts outline corners exactly on the wall centre lines: onto the crossing of two
 * walls at a corner, or onto the one wall nearby. Removes the steps of the grid.
 */
function snapToWalls(outline: readonly Point[], walls: readonly FloorWall[]): Point[] {
  const SNAP = 0.15;
  const snapped = outline.map((p) => {
    const near = walls
      .map((w) => ({ w, hit: toSegment(p, w.start, w.end) }))
      .filter(({ hit, w }) => {
        const reach = SNAP / (distance(w.start, w.end) || 1);
        return hit.distance <= SNAP && hit.t >= -reach && hit.t <= 1 + reach;
      })
      .sort((a, b) => a.hit.distance - b.hit.distance);
    const [first, ...others] = near;
    if (!first) return p;
    for (const other of others) {
      const corner = lineIntersection(first.w.start, first.w.end, other.w.start, other.w.end);
      if (corner && distance(corner, p) <= SNAP * 1.5) return corner;
    }
    const { start, end } = first.w;
    const t = toSegment(p, start, end).t;
    return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
  });
  // Drop repeated corners and corners on a straight line.
  const unique = snapped.filter(
    (p, i) => distance(p, snapped[(i + 1) % snapped.length] ?? p) > 0.02,
  );
  const straight = unique.filter((p, i) => {
    const prev = unique[(i + unique.length - 1) % unique.length] ?? p;
    const next = unique[(i + 1) % unique.length] ?? p;
    return Math.abs((p.x - prev.x) * (next.y - p.y) - (p.y - prev.y) * (next.x - p.x)) > 1e-4;
  });
  return (straight.length >= 3 ? straight : [...outline]).map((p) => ({
    x: Math.round(p.x * 1000) / 1000 + 0,
    y: Math.round(p.y * 1000) / 1000 + 0,
  }));
}

/** The outer boundary of a set of grid cells, simplified to its corners. */
function traceOutline(
  cells: readonly number[],
  owner: Int32Array,
  room: number,
  cols: number,
  minX: number,
  minY: number,
): Point[] {
  const inside = (x: number, y: number) =>
    x >= 0 && x < cols && y >= 0 && owner[y * cols + x] === room;
  // Directed boundary edges with the room on the left, keyed by start corner.
  const edges = new Map<string, [number, number][]>();
  const add = (ax: number, ay: number, bx: number, by: number) => {
    const key = `${ax},${ay}`;
    (edges.get(key) ?? edges.set(key, []).get(key))?.push([bx, by]);
  };
  for (const i of cells) {
    const x = i % cols;
    const y = Math.floor(i / cols);
    if (!inside(x, y - 1)) add(x + 1, y, x, y);
    if (!inside(x, y + 1)) add(x, y + 1, x + 1, y + 1);
    if (!inside(x - 1, y)) add(x, y, x, y + 1);
    if (!inside(x + 1, y)) add(x + 1, y + 1, x + 1, y);
  }
  let best: Point[] = [];
  while (edges.size > 0) {
    const [startKey] = edges.keys();
    if (startKey === undefined) break;
    const loop: Point[] = [];
    let key = startKey;
    for (let guard = 0; guard < 1_000_000; guard++) {
      const list = edges.get(key);
      const step = list?.pop();
      if (!list || !step) break;
      if (list.length === 0) edges.delete(key);
      const [cx, cy] = key.split(",").map(Number);
      loop.push({ x: minX + (cx ?? 0) * CELL, y: minY + (cy ?? 0) * CELL });
      key = `${step[0]},${step[1]}`;
      if (key === startKey) break;
    }
    if (loop.length > best.length && polygonArea(loop) > polygonArea(best)) best = loop;
  }
  return simplify(best, CELL * 1.5).map((p) => ({
    x: Math.round(p.x * 1000) / 1000,
    y: Math.round(p.y * 1000) / 1000,
  }));
}
