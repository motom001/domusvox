/**
 * The plot around the house (FloorKind "plot"): can a person get everywhere
 * in the garden? A person walks on paths, the lawn, the terrace, the
 * driveway and in the carport, not through a bed full of shrubs. Every one of
 * these areas must be reachable from a door of the house or from the street,
 * (a gate), and every piece standing on the plot (a bench, a lamp post, the pool, a
 * wallbox) must stand on such an area or right beside one.
 */
import {
  OUTDOOR_USES_OF_ROOMS,
  WALKABLE_USES,
  roomOutline,
  type House,
  type Point,
  type Room,
} from "./model.ts";

export interface PlotFinding {
  readonly code: "plot-area-unreachable" | "plot-piece-unreachable";
  readonly floorId: string;
  /** The area or the piece that cannot be reached. */
  readonly id: string;
}

/** Two areas join where they share an edge at least this long, in metres: a narrow path. */
export const PASSABLE = 0.8;
/** A door of the house leads onto an area this close to it, in metres (over steps, a wall). */
const DOOR_REACH = 1.5;
/** A piece beside an area is reached from it within this, in metres (arm's length from the lawn). */
const PIECE_REACH = 1.0;
/** Points closer than this lie on one line, in metres. */
const ON_LINE = 0.05;

/** Length along which two outlines share an edge (edges on one line, overlapping). */
export function sharedEdge(a: readonly Point[], b: readonly Point[]): number {
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const q = a[(i + 1) % a.length];
    if (!p || !q) continue;
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len < 1e-9) continue;
    const u = { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
    for (let j = 0; j < b.length; j++) {
      const r = b[j];
      const s = b[(j + 1) % b.length];
      if (!r || !s) continue;
      // Both ends of the other edge on this edge's line.
      const off = (o: Point) => Math.abs((o.x - p.x) * u.y - (o.y - p.y) * u.x);
      if (off(r) > ON_LINE || off(s) > ON_LINE) continue;
      const t = (o: Point) => (o.x - p.x) * u.x + (o.y - p.y) * u.y;
      const lo = Math.max(0, Math.min(t(r), t(s)));
      const hi = Math.min(len, Math.max(t(r), t(s)));
      if (hi > lo) total += hi - lo;
    }
  }
  return total;
}

function distanceToOutline(p: Point, ring: readonly Point[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t =
      len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  }
  return best;
}

function inside(p: Point, ring: readonly Point[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (!a || !b) continue;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      hit = !hit;
  }
  return hit;
}

/** Pieces that are a way in from the street: a gate. */
const GATE = /gate|tor\b/i;

/**
 * Areas and pieces of one plot floor that cannot be reached: none when the
 * floor has no walkable area yet.
 */
export function plotChecks(house: House, floorId: string): PlotFinding[] {
  const rooms = house.apartment.rooms.filter((r) => r.floorId === floorId);
  const walkable = rooms.filter((r) => r.use !== undefined && WALKABLE_USES.has(r.use));
  if (walkable.length === 0) return [];
  const rings = new Map(walkable.map((r) => [r.id, roomOutline(r)]));
  const reached = new Set<string>();
  const queue: Room[] = [];
  const enter = (room: Room) => {
    if (reached.has(room.id)) return;
    reached.add(room.id);
    queue.push(room);
  };
  // Ways in: a door of the house to the outside, and a gate at the street.
  const doors = (house.apartment.openings ?? []).filter(
    (o) => o.kind !== "window" && o.roomIds.length === 1 && o.floorId !== floorId,
  );
  const furniture = house.apartment.furniture ?? [];
  const gates = furniture.filter(
    (f) => rooms.some((r) => r.id === f.roomId) && GATE.test(`${f.category} ${f.element ?? ""}`),
  );
  const middle = (ps: readonly Point[]): Point => ({
    x: ps.reduce((s, p) => s + p.x, 0) / (ps.length || 1),
    y: ps.reduce((s, p) => s + p.y, 0) / (ps.length || 1),
  });
  for (const room of walkable) {
    const ring = rings.get(room.id) ?? [];
    const byDoor = doors.some(
      (d) => distanceToOutline(middle([d.start, d.end]), ring) <= DOOR_REACH,
    );
    const byGate = gates.some((g) => {
      const at = middle(g.footprint);
      return inside(at, ring) || distanceToOutline(at, ring) <= PIECE_REACH;
    });
    if (byDoor || byGate) enter(room);
  }
  if (reached.size === 0) return []; // no way in known: nothing to say yet
  while (queue.length > 0) {
    const room = queue.shift();
    if (!room) break;
    const ring = rings.get(room.id) ?? [];
    for (const other of walkable)
      if (!reached.has(other.id) && sharedEdge(ring, rings.get(other.id) ?? []) >= PASSABLE)
        enter(other);
  }
  const findings: PlotFinding[] = walkable
    .filter((r) => !reached.has(r.id))
    .map((r) => ({ code: "plot-area-unreachable", floorId, id: r.id }));
  const open = walkable.filter((r) => reached.has(r.id)).map((r) => rings.get(r.id) ?? []);
  const outdoor = new Set(
    rooms.filter((r) => r.use === undefined || OUTDOOR_USES_OF_ROOMS.has(r.use)).map((r) => r.id),
  );
  for (const piece of furniture) {
    if (!outdoor.has(piece.roomId)) continue;
    const at = middle(piece.footprint);
    const near = open.some(
      (ring) =>
        inside(at, ring) ||
        piece.footprint.some((p) => inside(p, ring) || distanceToOutline(p, ring) <= PIECE_REACH),
    );
    if (!near) findings.push({ code: "plot-piece-unreachable", floorId, id: piece.id });
  }
  return findings;
}
