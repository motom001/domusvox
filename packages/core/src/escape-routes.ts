/**
 * Escape routes (#759): the shortest way from each room people sleep in
 * through doors and hallways to the way out, drawn in the plan like on an
 * escape plan.
 *
 * On the ground floor (level 0) a route ends at a door to the outside. On
 * other floors it ends in the hallway or landing, where the stairs arrive
 * (until stairs are part of the model), and the ground floor gets a route on
 * from its hallway to the outside. The narrowest spot that furniture leaves
 * in a hallway on the way (#757) goes with the route.
 *
 * Built on the same door graph as the rule `room-unreachable`. Rooms are
 * crossed in a straight line from door to door, bent round the inner corner of
 * an L-shaped hall, so a route is a sketch of the way, not a measured walking
 * line.
 */
import {
  buildingFloors,
  roomOutline,
  type House,
  type Opening,
  type Point,
  type Room,
} from "./model.ts";
import { hallwayPassage, smokeAlarmRooms } from "./plan-rules.ts";
import { pointInPolygon } from "./site.ts";
import { roomsAt, walkGraph, WALK_SPEED, type WalkGraph, type WalkNode } from "./walking.ts";

/** Uses of rooms people sleep in: every one gets an escape route. */
export const SLEEPING_USES: readonly string[] = ["bedroom", "children"];
/** Uses that are not lounge rooms (Aufenthaltsräume): no route of their own at a workplace. */
const NOT_LOUNGE: ReadonlySet<string> = new Set([
  "hallway",
  "bathroom",
  "toilet",
  "storage",
  "laundry",
]);
/** How far the arrow points out past the front door, in metres. */
const OUTSIDE = 0.6;

export interface EscapeRoute {
  /** `<roomId>`, or `stairs-<floorId>` for the ground floor's way on from the stairs. */
  readonly id: string;
  readonly floorId: string;
  /** The room it starts in (the hallway where the stairs arrive, for a way on from the stairs). */
  readonly roomId: string;
  /** Where it ends: a door to the outside, or the hallway where the stairs arrive. */
  readonly to: "outside" | "stairs";
  /** From the middle of the room through the middle of each door, in metres on the plan. */
  readonly points: readonly Point[];
  /** Length of the line, in metres. */
  readonly length: number;
  /** The narrowest spot furniture leaves in a hallway on the way, if it narrows the way. */
  readonly narrow?: {
    readonly roomId: string;
    readonly width: number;
    readonly across: readonly [Point, Point];
  };
}

export interface EscapeRouteOptions {
  /** `workplace`: a route from every lounge room (ASR A2.3), not only from bedrooms. */
  readonly workplace?: boolean;
}

const mid = (o: Opening): Point => ({ x: (o.start.x + o.end.x) / 2, y: (o.start.y + o.end.y) / 2 });
const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** The middle of a room: of its outline's corners, or of its box. */
function centre(room: Room): Point {
  const outline = roomOutline(room);
  if (outline.length < 3) {
    return { x: room.area.x + room.area.width / 2, y: room.area.y + room.area.depth / 2 };
  }
  const x = outline.reduce((s, p) => s + p.x, 0) / outline.length;
  const y = outline.reduce((s, p) => s + p.y, 0) / outline.length;
  return { x, y };
}

/** A point a little outside the door, away from the room it leads out of. */
function outside(door: Opening, room: Room | undefined): Point {
  const m = mid(door);
  const l = dist(door.start, door.end) || 1;
  let nx = -(door.end.y - door.start.y) / l;
  let ny = (door.end.x - door.start.x) / l;
  if (room) {
    const c = centre(room);
    if ((c.x - m.x) * nx + (c.y - m.y) * ny > 0) {
      nx = -nx;
      ny = -ny;
    }
  }
  return { x: m.x + nx * OUTSIDE, y: m.y + ny * OUTSIDE };
}

/**
 * The shortest way from a room through the doors of its floor, door middle to
 * door middle, to where `end` says it is out. Undefined when there is none.
 */
function shortest(
  start: Room,
  doors: readonly Opening[],
  end: (door: Opening, into: string | undefined) => Point | undefined,
): { points: Point[]; rooms: string[] } | undefined {
  const from = centre(start);
  // Dijkstra over the doors; few enough per floor for a plain scan.
  const cost = new Map<string, number>();
  const back = new Map<string, string | undefined>();
  const done = new Set<string>();
  for (const d of doors) {
    if (d.roomIds.includes(start.id)) {
      cost.set(d.id, dist(from, mid(d)));
      back.set(d.id, undefined);
    }
  }
  /** The room a door leads into from the room the way came through. */
  const into = (d: Opening, came: string) => d.roomIds.find((r) => r !== came);
  const cameFrom = new Map<string, string>(); // door id -> room the way was in before it
  for (const d of doors) if (d.roomIds.includes(start.id)) cameFrom.set(d.id, start.id);
  let best: { total: number; door: string; tail: Point } | undefined;
  for (;;) {
    let next: Opening | undefined;
    for (const d of doors) {
      const c = cost.get(d.id);
      if (c === undefined || done.has(d.id)) continue;
      if (!next || c < (cost.get(next.id) ?? Infinity)) next = d;
    }
    if (!next) break;
    const here = cost.get(next.id) ?? 0;
    if (best && here >= best.total) break;
    done.add(next.id);
    const room = into(next, cameFrom.get(next.id) ?? start.id);
    const tail = end(next, room);
    if (tail) {
      const total = here + dist(mid(next), tail);
      if (!best || total < best.total) best = { total, door: next.id, tail };
      continue;
    }
    if (!room) continue;
    for (const d of doors) {
      if (done.has(d.id) || !d.roomIds.includes(room)) continue;
      const c = here + dist(mid(next), mid(d));
      if (c < (cost.get(d.id) ?? Infinity)) {
        cost.set(d.id, c);
        back.set(d.id, next.id);
        cameFrom.set(d.id, room);
      }
    }
  }
  if (!best) return undefined;
  const byId = new Map(doors.map((d) => [d.id, d]));
  const chain: Opening[] = [];
  for (let id: string | undefined = best.door; id; id = back.get(id)) {
    const d = byId.get(id);
    if (d) chain.unshift(d);
  }
  const rooms = [start.id];
  for (const d of chain) {
    const r = into(d, rooms[rooms.length - 1] ?? start.id);
    if (r) rooms.push(r);
  }
  return { points: [from, ...chain.map(mid), best.tail], rooms };
}

/** How far a bend keeps off the corner it goes round, in metres. */
const CORNER_CLEARANCE = 0.3;

/** Whether the line from a to b stays in the outline (checked at a few points along it). */
function staysIn(a: Point, b: Point, outline: readonly Point[]): boolean {
  for (const t of [0.2, 0.4, 0.5, 0.6, 0.8]) {
    if (!pointInPolygon({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, outline))
      return false;
  }
  return true;
}

/**
 * The way through a room from a to b: straight, or, where the straight line
 * would cut through a neighbour (an L-shaped hall), bent round the inner corner
 * the shortest way that stays in the room.
 */
function through(a: Point, b: Point, room: Room | undefined): Point[] {
  if (!room) return [];
  const outline = roomOutline(room);
  if (outline.length < 4 || staysIn(a, b, outline)) return [];
  const c = centre(room);
  let best: { at: Point; length: number } | undefined;
  for (const corner of outline) {
    const l = dist(corner, c) || 1;
    const at = {
      x: corner.x + ((c.x - corner.x) / l) * CORNER_CLEARANCE,
      y: corner.y + ((c.y - corner.y) / l) * CORNER_CLEARANCE,
    };
    if (!pointInPolygon(at, outline) || !staysIn(a, at, outline) || !staysIn(at, b, outline))
      continue;
    const length = dist(a, at) + dist(at, b);
    if (!best || length < best.length) best = { at, length };
  }
  return best ? [best.at] : [];
}

function lineLength(points: readonly Point[]): number {
  let l = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (a && b) l += dist(a, b);
  }
  return l;
}

/** The narrowest spot furniture leaves in the hallways the way goes through. */
function narrowest(house: House, rooms: readonly Room[], ids: readonly string[]) {
  let out: EscapeRoute["narrow"];
  for (const id of ids) {
    const room = rooms.find((r) => r.id === id);
    if (room?.use !== "hallway") continue;
    const passage = hallwayPassage(house, room);
    if (!passage?.across) continue;
    // Only where furniture narrows the way, not a narrow hallway as built.
    if (passage.width >= Math.min(room.area.width, room.area.depth) - 0.01) continue;
    if (!out || passage.width < out.width) {
      out = { roomId: id, width: Math.round(passage.width * 100) / 100, across: passage.across };
    }
  }
  return out;
}

/**
 * The way out from a room over the stairs drawn in the house (#772): the
 * fastest way to a door to the outside on the ground floor, cut into one line
 * per floor at each stair. Undefined when no door to the outside is reached.
 */
function acrossFloors(
  house: House,
  graph: WalkGraph,
  start: Room,
): { lines: { floorId: string; points: Point[]; rooms: string[]; via?: string }[] } | undefined {
  const ground = new Set(
    buildingFloors(house)
      .filter((f) => f.level === 0)
      .map((f) => f.id),
  );
  const from = centre(start);
  const { seconds, back } = graph.run({ floorId: start.floorId, point: from });
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  const doors = new Map((house.apartment.openings ?? []).map((o) => [o.id, o]));
  let best: { node: WalkNode; total: number; tail: Point } | undefined;
  for (const n of graph.nodes) {
    const t = seconds.get(n.id);
    if (t === undefined || n.of.kind !== "door" || !ground.has(n.floorId)) continue;
    const door = doors.get(n.of.id);
    if (door?.roomIds.length !== 1) continue;
    const tail = outside(door, rooms.get(door.roomIds[0] ?? ""));
    const total = t + dist(n.point, tail) / WALK_SPEED;
    if (!best || total < best.total) best = { node: n, total, tail };
  }
  if (!best) return undefined;
  const chain: WalkNode[] = [];
  for (let id: string | undefined = best.node.id; id; id = back.get(id)) {
    const n = byId.get(id);
    if (n) chain.unshift(n);
  }
  const lines: { floorId: string; points: Point[]; rooms: string[]; via?: string }[] = [
    { floorId: start.floorId, points: [from], rooms: [start.id] },
  ];
  let prev: WalkNode | undefined;
  for (const n of chain) {
    const line = lines[lines.length - 1];
    if (!line) break;
    // The two ends of one stair: the line on this floor ends, the next starts at the other end.
    if (prev?.of.kind === "stair" && n.of.kind === "stair" && prev.of.id === n.of.id) {
      lines.push({ floorId: n.floorId, points: [n.point], rooms: [...n.rooms], via: n.of.id });
    } else {
      line.points.push(n.point);
      if (prev) for (const r of n.rooms) if (prev.rooms.includes(r)) line.rooms.push(r);
    }
    prev = n;
  }
  lines[lines.length - 1]?.points.push(best.tail);
  return { lines };
}

/** The escape routes of a house, floor by floor from the top. */
export function escapeRoutes(house: House, options: EscapeRouteOptions = {}): EscapeRoute[] {
  const routes: EscapeRoute[] = [];
  // The plot around the house has no rooms to lead out of: it is the outside.
  const floors = buildingFloors(house).sort((a, b) => b.level - a.level);
  const ground = floors.find((f) => f.level === 0);
  let upstairs = false;
  const wanted = (r: Room) =>
    r.use !== undefined &&
    (SLEEPING_USES.includes(r.use) || (options.workplace === true && !NOT_LOUNGE.has(r.use)));
  const route = (
    floorId: string,
    start: Room,
    id: string,
    rooms: readonly Room[],
    doors: readonly Opening[],
    toOutside: boolean,
  ): EscapeRoute | undefined => {
    const byId = new Map(rooms.map((r) => [r.id, r]));
    const straight = toOutside
      ? shortest(start, doors, (d) =>
          d.roomIds.length === 1 ? outside(d, byId.get(d.roomIds[0] ?? "")) : undefined,
        )
      : shortest(start, doors, (_d, into) => {
          const room = into ? byId.get(into) : undefined;
          return room?.use === "hallway" ? centre(room) : undefined;
        });
    if (!straight) return undefined;
    // Leg i runs through rooms[i]; the step out of the front door has no room.
    const points: Point[] = [];
    straight.points.forEach((p, i) => {
      const before = straight.points[i - 1];
      const room = byId.get(straight.rooms[i - 1] ?? "");
      if (before) points.push(...through(before, p, room));
      points.push(p);
    });
    const found = { ...straight, points };
    const narrow = narrowest(house, rooms, found.rooms);
    return {
      id,
      floorId,
      roomId: start.id,
      to: toOutside ? "outside" : "stairs",
      points: found.points,
      length: Math.round(lineLength(found.points) * 100) / 100,
      ...(narrow ? { narrow } : {}),
    };
  };
  // With stairs drawn, the way goes over them to the front door (#772).
  const graph = (house.building.stairs ?? []).length > 0 ? walkGraph(house) : undefined;
  const seen = new Set<string>();
  const add = (r: EscapeRoute) => {
    if (seen.has(r.id)) return;
    seen.add(r.id);
    routes.push(r);
  };
  for (const floor of floors) {
    const rooms = house.apartment.rooms.filter((r) => r.floorId === floor.id);
    const doors = (house.apartment.openings ?? []).filter(
      (o) => o.floorId === floor.id && o.kind !== "window",
    );
    const onGround = floor.level === 0;
    for (const room of rooms.filter(wanted)) {
      const over = graph && !onGround ? acrossFloors(house, graph, room) : undefined;
      if (over) {
        over.lines.forEach((line, i) => {
          const all = house.apartment.rooms.filter((r) => r.floorId === line.floorId);
          const narrow = narrowest(house, all, line.rooms);
          add({
            id: line.via ? `stairs-${line.via}` : room.id,
            floorId: line.floorId,
            roomId: line.via ? (line.rooms[0] ?? room.id) : room.id,
            to: i === over.lines.length - 1 ? "outside" : "stairs",
            points: line.points,
            length: Math.round(lineLength(line.points) * 100) / 100,
            ...(narrow ? { narrow } : {}),
          });
        });
        continue;
      }
      const r = route(floor.id, room, room.id, rooms, doors, onGround);
      if (r) {
        add(r);
        if (!onGround) upstairs = true;
      }
    }
    // From where the stairs arrive on the ground floor on to the outside.
    if (onGround && upstairs && ground) {
      const ways = rooms
        .filter((r) => r.use === "hallway")
        .map((h) => route(floor.id, h, `stairs-${floor.id}`, rooms, doors, true))
        .filter((r): r is EscapeRoute => r !== undefined)
        .sort((a, b) => a.length - b.length);
      if (ways[0]) add(ways[0]);
    }
  }
  return routes;
}

/**
 * The stretches of an escape route through rooms without a smoke alarm
 * (#770): smoke there goes unnoticed while people walk into it, often the
 * last stretch before the front door. The step out of the door is not counted.
 */
export function unguardedLegs(
  house: House,
  route: Pick<EscapeRoute, "floorId" | "points" | "to">,
  guarded: ReadonlySet<string> = smokeAlarmRooms(house),
): { readonly roomId: string; readonly from: Point; readonly to: Point }[] {
  const out: { roomId: string; from: Point; to: Point }[] = [];
  // A route out ends a step beyond the front door: that step is outside.
  const last = route.to === "outside" ? route.points.length - 1 : route.points.length;
  for (let i = 1; i < last; i++) {
    const from = route.points[i - 1];
    const to = route.points[i];
    if (!from || !to) continue;
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const roomId = roomsAt(house, { floorId: route.floorId, point: mid })[0];
    if (roomId && !guarded.has(roomId)) out.push({ roomId, from, to });
  }
  return out;
}
