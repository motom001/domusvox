/**
 * Walking through the house (#772): how long it takes from one place to
 * another over doors, hallways and stairs, floor to floor.
 *
 * The way is a graph. Its points are the middles of doors and passages and
 * both ends of every stair's walking line; two points are joined when they
 * share a room, as a straight line across it, and the two ends of a stair are
 * joined by its walking line. Rooms are crossed in a straight line, so a time
 * is a good estimate, not a measured walk. Escape routes (#759) and the reach
 * of fire extinguishers, call points and defibrillators (#769, #770, #771)
 * build on it.
 */
import { roomOutline, type House, type Point, type Room } from "./model.ts";
import { pointInPolygon } from "./site.ts";

/** Walking speed on the level, in metres per second: an adult walking briskly, not running. */
export const WALK_SPEED = 1.2;
/**
 * Speed along a stair's walking line as drawn on the plan, in metres per
 * second: going up or down a flight takes about twice as long as the same
 * length on the level.
 */
export const STAIR_SPEED = 0.6;
/** A point this close outside a room (on its wall, in a door) still counts as in it, in metres. */
const ROOM_SLACK = 0.3;

/** A place in the house: a point on a floor, in metres on the plan. */
export interface Place {
  readonly floorId: string;
  readonly point: Point;
}

/** A point of the way: a door, or one end of a stair. */
export interface WalkNode extends Place {
  readonly id: string;
  /** The rooms it joins: both sides of a door, the room a stair end lies in. */
  readonly rooms: readonly string[];
  /** The door or stair it belongs to. */
  readonly of:
    | { readonly kind: "door"; readonly id: string }
    | {
        readonly kind: "stair";
        readonly id: string;
        readonly end: "foot" | "head";
      };
}

const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** How far a point lies outside a room's box, 0 inside it. */
function outside(room: Room, p: Point): number {
  const { x, y, width, depth } = room.area;
  const dx = Math.max(x - p.x, 0, p.x - (x + width));
  const dy = Math.max(y - p.y, 0, p.y - (y + depth));
  return Math.hypot(dx, dy);
}

/** The rooms a place lies in: inside the outline, or else the nearest within a step of its wall. */
export function roomsAt(house: House, place: Place): string[] {
  const rooms = house.apartment.rooms.filter((r) => r.floorId === place.floorId);
  const inside = rooms.filter((r) => pointInPolygon(place.point, roomOutline(r)));
  if (inside.length > 0) return inside.map((r) => r.id);
  const near = rooms
    .map((r) => ({ id: r.id, d: outside(r, place.point) }))
    .filter((r) => r.d <= ROOM_SLACK)
    .sort((a, b) => a.d - b.d);
  return near[0] ? [near[0].id] : [];
}

/** The way through a house: its points and, from any place, the time to each of them. */
export interface WalkGraph {
  readonly nodes: readonly WalkNode[];
  /** Fastest times from a place to every point of the way it reaches, and the point before each. */
  run(from: Place): {
    readonly seconds: ReadonlyMap<string, number>;
    readonly back: ReadonlyMap<string, string | undefined>;
  };
}

export function walkGraph(house: House): WalkGraph {
  const nodes: WalkNode[] = [];
  for (const o of house.apartment.openings ?? []) {
    if (o.kind === "window") continue;
    nodes.push({
      id: `door:${o.id}`,
      floorId: o.floorId,
      point: { x: (o.start.x + o.end.x) / 2, y: (o.start.y + o.end.y) / 2 },
      rooms: o.roomIds,
      of: { kind: "door", id: o.id },
    });
  }
  for (const s of house.building.stairs ?? []) {
    for (const [end, floorId, point] of [
      ["foot", s.floorId, s.foot],
      ["head", s.toFloorId, s.head],
    ] as const) {
      nodes.push({
        id: `stair:${s.id}:${end}`,
        floorId,
        point,
        rooms: roomsAt(house, { floorId, point }),
        of: { kind: "stair", id: s.id, end },
      });
    }
  }
  const byRoom = new Map<string, WalkNode[]>();
  for (const n of nodes) {
    for (const r of n.rooms) byRoom.set(r, [...(byRoom.get(r) ?? []), n]);
  }
  const stairs = new Map((house.building.stairs ?? []).map((s) => [s.id, s]));
  /** The points one step on from a point, and how long that step takes. */
  const steps = (n: WalkNode): [WalkNode, number][] => {
    const out: [WalkNode, number][] = [];
    for (const r of n.rooms) {
      for (const m of byRoom.get(r) ?? []) {
        if (m !== n) out.push([m, dist(n.point, m.point) / WALK_SPEED]);
      }
    }
    if (n.of.kind === "stair") {
      const s = stairs.get(n.of.id);
      const other = nodes.find(
        (m) => m.of.kind === "stair" && m.of.id === n.of.id && m.id !== n.id,
      );
      if (s && other) out.push([other, s.run / STAIR_SPEED]);
    }
    return out;
  };
  const run = (from: Place) => {
    const seconds = new Map<string, number>();
    const back = new Map<string, string | undefined>();
    const done = new Set<string>();
    for (const r of roomsAt(house, from)) {
      for (const n of byRoom.get(r) ?? []) {
        const t = dist(from.point, n.point) / WALK_SPEED;
        if (t < (seconds.get(n.id) ?? Infinity)) {
          seconds.set(n.id, t);
          back.set(n.id, undefined);
        }
      }
    }
    const byId = new Map(nodes.map((n) => [n.id, n]));
    for (;;) {
      let next: WalkNode | undefined;
      let best = Infinity;
      for (const [id, t] of seconds) {
        if (!done.has(id) && t < best) {
          best = t;
          next = byId.get(id);
        }
      }
      if (!next) break;
      done.add(next.id);
      for (const [m, t] of steps(next)) {
        if (done.has(m.id)) continue;
        if (best + t < (seconds.get(m.id) ?? Infinity)) {
          seconds.set(m.id, best + t);
          back.set(m.id, next.id);
        }
      }
    }
    return { seconds, back };
  };
  return { nodes, run };
}

/**
 * Seconds to walk from one place to another, over doors, hallways and stairs;
 * undefined when there is no way (a room without a door, a floor without a
 * stair drawn).
 */
export function walkingTime(house: House, from: Place, to: Place): number | undefined {
  const fromRooms = roomsAt(house, from);
  const toRooms = roomsAt(house, to);
  if (from.floorId === to.floorId && fromRooms.some((r) => toRooms.includes(r))) {
    return dist(from.point, to.point) / WALK_SPEED;
  }
  const graph = walkGraph(house);
  const { seconds } = graph.run(from);
  let best: number | undefined;
  for (const n of graph.nodes) {
    const t = seconds.get(n.id);
    if (t === undefined || n.floorId !== to.floorId || !n.rooms.some((r) => toRooms.includes(r)))
      continue;
    const total = t + dist(n.point, to.point) / WALK_SPEED;
    if (best === undefined || total < best) best = total;
  }
  return best;
}
