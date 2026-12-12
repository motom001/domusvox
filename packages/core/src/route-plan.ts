/**
 * Planned service lines (#786): where cables and pipes run through the house,
 * drawn as routes (routes.ts) the way an installer lays them.
 *
 * Cables run in the installation zones of DIN 18015-3: along the walls, a
 * little under the ceiling (the upper zone, 0.15 to 0.45 m below it), from
 * room to room above the doors, and from there straight down to each socket,
 * switch or light. Water and heating pipes run in the floor screed along the
 * walls, gas pipes on the wall in the upper zone. From floor to floor a line
 * goes up a riser.
 *
 * Within a room a line follows the room's outline, the faces of its walls, and
 * takes the way round that crosses no window or door at its height.
 */
import {
  isPlotRoom,
  OUTDOOR_USES_OF_ROOMS,
  roomOutline,
  type House,
  type Opening,
  type Point,
  type Room,
  type Wall,
} from "./model.ts";
import type { Route, RouteKind, RouteMedium, RouteRun } from "./routes.ts";

/** Height of a room when its walls do not say, in metres. */
const USUAL_ROOM_HEIGHT = 2.5;
/** How far under the ceiling lines run in the upper installation zone, in metres. */
const BELOW_CEILING = 0.2;
/** Depth in the screed of a pipe in the floor, in metres (negative: under the surface). */
const IN_SCREED = -0.05;
/** Door and window sizes when the plan does not say, in metres. */
const DOOR_HEIGHT = 2.0;
const WINDOW_SILL = 0.9;
const WINDOW_HEIGHT = 1.2;
/** How close a point must be to a wall's face or a room's side to count as on it, in metres. */
const ON = 0.12;

const round = (n: number) => Math.round(n * 1000) / 1000;
const delta = (a: Point, b: Point): [number, number] => [a.x - b.x, a.y - b.y];
const same = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;

/** Where a point lands on a ring: the side it is closest to and how far along. */
interface OnRing {
  readonly side: number;
  readonly point: Point;
  /** Distance along the ring from its first corner. */
  readonly at: number;
}

function sideLengths(ring: readonly Point[]): number[] {
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    return Math.hypot(b.x - a.x, b.y - a.y);
  });
}

function project(ring: readonly Point[], p: Point): OnRing {
  const lengths = sideLengths(ring);
  let best: OnRing = { side: 0, point: ring[0] ?? p, at: 0 };
  let bestDistance = Infinity;
  let before = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const length = lengths[i] ?? 0;
    const t =
      length === 0
        ? 0
        : Math.max(
            0,
            Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length ** 2),
          );
    const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bestDistance) {
      bestDistance = d;
      best = { side: i, point: q, at: before + t * length };
    }
    before += length;
  });
  return best;
}

/** The way along a ring from one point to another, forwards (+1) or backwards (−1). */
function walk(ring: readonly Point[], from: OnRing, to: OnRing, direction: 1 | -1): Point[] {
  const lengths = sideLengths(ring);
  const total = lengths.reduce((s, l) => s + l, 0);
  if (total === 0) return [from.point, to.point];
  // Positions along the ring, from its first corner; corner i sits at the sum before it.
  const corners: { at: number; point: Point }[] = [];
  let before = 0;
  ring.forEach((p, i) => {
    corners.push({ at: before, point: p });
    before += lengths[i] ?? 0;
  });
  const ahead = (at: number) => {
    const d = direction === 1 ? at - from.at : from.at - at;
    return ((d % total) + total) % total;
  };
  const span = ahead(to.at);
  const passed = corners
    .map((c) => ({ ...c, d: ahead(c.at) }))
    .filter((c) => c.d > 1e-6 && c.d < span - 1e-6)
    .sort((x, y) => x.d - y.d)
    .map((c) => c.point);
  const out = [from.point, ...passed, to.point];
  return out.filter((p, i) => i === 0 || !same(p, out[i - 1] ?? p));
}

/** The vertical span an opening takes, in metres above its floor. */
function spanOf(o: Opening): [number, number] {
  const window = o.kind === "window";
  const sill = o.sillHeight ?? (window ? WINDOW_SILL : 0);
  return [sill, sill + (o.height ?? (window ? WINDOW_HEIGHT : DOOR_HEIGHT))];
}

/** Whether a line at `height` along a→b runs across an opening. */
function crosses(a: Point, b: Point, height: number, openings: readonly Opening[]): boolean {
  if (height < 0) return false; // in the floor: under doors and windows
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < 1e-6) return false;
  const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  return openings.some((o) => {
    const [low, high] = spanOf(o);
    if (height < low || height > high) return false;
    // Both ends of the opening close to the line, and overlapping it along its length.
    const off = (p: Point) => Math.abs((p.x - a.x) * -u.y + (p.y - a.y) * u.x);
    if (off(o.start) > ON || off(o.end) > ON) return false;
    const t1 = (o.start.x - a.x) * u.x + (o.start.y - a.y) * u.y;
    const t2 = (o.end.x - a.x) * u.x + (o.end.y - a.y) * u.y;
    return Math.max(t1, t2) > 0.01 && Math.min(t1, t2) < length - 0.01;
  });
}

function pathLength(points: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (a && b) total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

/** The way round a room from one point to another that crosses no opening, the shorter first. */
function roundRoom(
  room: Room,
  from: Point,
  to: Point,
  height: number,
  openings: readonly Opening[],
  held: (a: Point, b: Point) => boolean = () => true,
): Point[] | undefined {
  const ring = roomOutline(room);
  const a = project(ring, from);
  const b = project(ring, to);
  const ways = ([1, -1] as const)
    .map((d) => walk(ring, a, b, d))
    .sort((x, y) => pathLength(x) - pathLength(y));
  return ways.find((way) =>
    way.every((p, i) => {
      const a = way[i - 1];
      return !a || (!crosses(a, p, height, openings) && held(a, p));
    }),
  );
}

/** A passage between two rooms on a floor: a door or an opening, or a wall they share. */
interface Passage {
  readonly rooms: readonly [string, string];
  /** Where the line may pass: a stretch, the same point twice for a door. */
  readonly from: Point;
  readonly to: Point;
  /** Top of a door, in metres above the floor; a shared wall has none. */
  readonly top?: number;
}

/** How far apart the faces of a wall two rooms share may lie, in metres. */
const SHARED = 0.35;
/** How far from a corner a line goes through a wall, in metres. */
const FROM_CORNER = 0.1;

function passagesOn(house: House, floorId: string, height: number): Passage[] {
  const doors = (house.apartment.openings ?? [])
    .filter((o) => o.floorId === floorId && o.kind !== "window" && o.roomIds.length === 2)
    .map((o) => {
      const middle = { x: (o.start.x + o.end.x) / 2, y: (o.start.y + o.end.y) / 2 };
      return {
        rooms: [o.roomIds[0] ?? "", o.roomIds[1] ?? ""] as const,
        from: middle,
        to: middle,
        top: spanOf(o)[1],
      };
    })
    // Over the door's top in the wall, or under it in the floor.
    .filter((p) => height < 0 || height > p.top);
  // In the wall above the doors a line goes through any wall two rooms share.
  if (height < 0) return doors;
  const rooms = house.apartment.rooms.filter((r) => r.floorId === floorId);
  const walls: Passage[] = [];
  rooms.forEach((a, i) => {
    for (const b of rooms.slice(i + 1)) {
      const stretch = sharedStretch(roomOutline(a), roomOutline(b));
      if (stretch) walls.push({ rooms: [a.id, b.id], from: stretch[0], to: stretch[1] });
    }
  });
  return [...doors, ...walls];
}

/** The longest stretch of side two rings share (faces of one wall), on the first ring. */
function sharedStretch(a: readonly Point[], b: readonly Point[]): [Point, Point] | undefined {
  let best: [Point, Point] | undefined;
  let bestLength = 2 * FROM_CORNER + 0.1;
  a.forEach((p, i) => {
    const q = a[(i + 1) % a.length] ?? p;
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length === 0) return;
    const u = { x: (q.x - p.x) / length, y: (q.y - p.y) / length };
    b.forEach((r, j) => {
      const s = b[(j + 1) % b.length] ?? r;
      const off = (x: Point) => Math.abs((x.x - p.x) * -u.y + (x.y - p.y) * u.x);
      if (off(r) > SHARED || off(s) > SHARED) return;
      const along = (x: Point) => (x.x - p.x) * u.x + (x.y - p.y) * u.y;
      const lo = Math.max(0, Math.min(along(r), along(s))) + FROM_CORNER;
      const hi = Math.min(length, Math.max(along(r), along(s))) - FROM_CORNER;
      if (hi - lo > bestLength) {
        bestLength = hi - lo;
        best = [
          { x: p.x + u.x * lo, y: p.y + u.y * lo },
          { x: p.x + u.x * hi, y: p.y + u.y * hi },
        ];
      }
    });
  });
  return best;
}

/**
 * Where a line from `start` on its way to `goal` passes from one room into the
 * next: of all their doors and shared walls, the point that keeps the way short.
 */
function crossing(
  passages: readonly Passage[],
  a: string,
  b: string,
  start: Point,
  goal: Point,
): Point {
  let best = start;
  let bestLength = Infinity;
  for (const p of passages) {
    if (!(p.rooms.includes(a) && p.rooms.includes(b))) continue;
    const q = through(p, start);
    const length =
      Math.abs(q.x - start.x) +
      Math.abs(q.y - start.y) +
      Math.abs(goal.x - q.x) +
      Math.abs(goal.y - q.y);
    if (length < bestLength) {
      best = q;
      bestLength = length;
    }
  }
  return best;
}

/** The point of a passage closest to `p`. */
function through(passage: Passage, p: Point): Point {
  const { from: a, to: b } = passage;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

/**
 * The line along the walls of a floor from a point in one room to a point in
 * another, at `height`: round each room on its way, from room to room over
 * (or, in the floor, under) the doors. Undefined when no way is found.
 */
export function wallWay(
  house: House,
  floorId: string,
  from: { readonly roomId: string; readonly point: Point },
  to: { readonly roomId: string; readonly point: Point },
  height: number,
): Point[] | undefined {
  const rooms = new Map(
    house.apartment.rooms.filter((r) => r.floorId === floorId).map((r) => [r.id, r]),
  );
  const openings = (house.apartment.openings ?? []).filter((o) => o.floorId === floorId);
  const passages = passagesOn(house, floorId, height);
  const held = heldAt(house, floorId, height);
  // Rooms in order, the fewest passages first; doors before walls.
  const previous = new Map<string, { room: string; passage: Passage } | null>([
    [from.roomId, null],
  ]);
  const queue = [from.roomId];
  while (queue.length > 0 && !previous.has(to.roomId)) {
    const room = queue.shift() ?? "";
    for (const p of passages) {
      const i = p.rooms.indexOf(room);
      const other = i === 0 ? p.rooms[1] : i === 1 ? p.rooms[0] : undefined;
      if (other === undefined || previous.has(other) || !rooms.has(other)) continue;
      previous.set(other, { room, passage: p });
      queue.push(other);
    }
  }
  if (!previous.has(to.roomId)) return undefined;
  const steps: { room: string; passage?: Passage }[] = [];
  let at: string = to.roomId;
  for (let step = previous.get(at); step; step = previous.get(at)) {
    steps.unshift({ room: at, passage: step.passage });
    at = step.room;
  }
  const points: Point[] = [];
  let start = from.point;
  let room = from.roomId;
  for (const step of [...steps, { room: "" }]) {
    const r = rooms.get(room);
    if (!r) return undefined;
    // Through the passage where it is closest to the way on.
    const goal = step.passage ? crossing(passages, room, step.room, start, to.point) : to.point;
    const way = roundRoom(r, start, goal, height, openings, held);
    if (!way) return undefined;
    points.push(...way);
    start = goal;
    room = step.room;
  }
  const clean = points
    .filter((p, i) => i === 0 || !same(p, points[i - 1] ?? p))
    .map((p) => ({ x: round(p.x), y: round(p.y) }));
  return clean.length >= 2 ? clean : undefined;
}

/** The usual height of the rooms on a floor: its walls' most common height. */
export function roomHeightOn(house: House, floorId: string): number {
  const counts = new Map<number, number>();
  for (const w of house.apartment.walls ?? [])
    if (w.floorId === floorId && w.height) counts.set(w.height, (counts.get(w.height) ?? 0) + 1);
  let best = USUAL_ROOM_HEIGHT;
  let most = 0;
  for (const [h, n] of counts)
    if (n > most) {
      best = h;
      most = n;
    }
  return best;
}

/** How a kind of line runs: in the wall under the ceiling, or in the floor. */
export function runFor(
  house: House,
  floorId: string,
  kind: RouteKind,
): { readonly run: RouteRun; readonly height: number } {
  if (kind === "water" || kind === "heating") return { run: "floor", height: IN_SCREED };
  return { run: "wall", height: round(roomHeightOn(house, floorId) - BELOW_CEILING) };
}

/** A line to plan: from a point to a point, both in rooms, on one floor or several. */
export interface LineEnd {
  readonly floorId: string;
  readonly roomId: string;
  readonly point: Point;
}

export interface LineRequest {
  readonly id: string;
  readonly kind: RouteKind;
  readonly medium?: RouteMedium;
  readonly from: LineEnd;
  readonly to: LineEnd;
  readonly connection?: string;
  readonly content?: string;
  readonly diameter?: number;
}

/**
 * The routes of one line. On one floor one route; to another floor a route to
 * the riser on the start floor, and one from the riser on the end floor, each
 * at the riser's point. `riser` is where the floors' riser stands.
 */
export function planLine(house: House, line: LineRequest, riser?: Point): Route[] {
  const make = (
    floorId: string,
    a: Omit<LineEnd, "floorId">,
    b: Omit<LineEnd, "floorId">,
    n: string,
  ) => {
    const { run, height } = runFor(house, floorId, line.kind);
    const points = wallWay(house, floorId, a, b, height);
    if (!points) return run === "wall" ? dropDown(floorId, a, b, n, height) : [];
    return [piece(floorId, n, points, height, run)];
  };
  const piece = (
    floorId: string,
    n: string,
    points: Point[],
    height: number,
    run: RouteRun,
  ): Route => ({
    id: n,
    kind: line.kind,
    floorId,
    points,
    height,
    run,
    ...(line.medium ? { medium: line.medium } : {}),
    ...(line.diameter ? { diameter: line.diameter } : {}),
    ...(line.content ? { content: line.content } : {}),
    ...(line.connection ? { connection: line.connection } : {}),
  });
  /**
   * Where the last room has no wall as high as the line (a balcony's parapet,
   * the knee wall under a roof), the line runs in the upper zone to a corner
   * of a full wall, goes down there, and on along the low wall under its top.
   */
  const dropDown = (
    floorId: string,
    a: Omit<LineEnd, "floorId">,
    b: Omit<LineEnd, "floorId">,
    n: string,
    height: number,
  ): Route[] => {
    const room = house.apartment.rooms.find((r) => r.id === b.roomId);
    if (!room) return [];
    const low = lowTop(house, floorId, room, height);
    if (low === undefined) return [];
    const below = round(low - BELOW_TOP);
    let best: { up: Point[]; down: Point[] } | undefined;
    for (const corner of roomOutline(room)) {
      const up = wallWay(house, floorId, a, { roomId: room.id, point: corner }, height);
      const down = up && wallWay(house, floorId, { roomId: room.id, point: corner }, b, below);
      if (!up || !down) continue;
      if (!best || pathLength([...up, ...down]) < pathLength([...best.up, ...best.down]))
        best = { up, down };
    }
    if (!best) return [];
    return [
      piece(floorId, n, best.up, height, "wall"),
      piece(floorId, `${n}-down`, best.down, below, "wall"),
    ];
  };
  if (line.from.floorId === line.to.floorId)
    return make(line.from.floorId, line.from, line.to, line.id);
  if (!riser) return [];
  // The riser stands at the wall of the room the line starts in, or of the room it ends in.
  const at = (end: LineEnd) => {
    const own = house.apartment.rooms.find((r) => r.id === end.roomId);
    const near = own && Math.hypot(...delta(project(roomOutline(own), riser).point, riser)) <= ON;
    return near ? own : roomAt(house, end.floorId, riser);
  };
  const start = at(line.from);
  const end = at({ ...line.to, roomId: "" });
  if (!start || !end) return [];
  return [
    ...make(line.from.floorId, line.from, { roomId: start.id, point: riser }, `${line.id}-a`),
    ...make(line.to.floorId, { roomId: end.id, point: riser }, line.to, `${line.id}-b`),
  ];
}

/** The room of a floor a point lies in, or the nearest one. */
export function roomAt(house: House, floorId: string, p: Point): Room | undefined {
  const rooms = house.apartment.rooms.filter((r) => r.floorId === floorId);
  let best: Room | undefined;
  let bestDistance = Infinity;
  for (const r of rooms) {
    const q = project(roomOutline(r), p).point;
    const inside = pointIn(p, roomOutline(r));
    const d = inside ? 0 : Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bestDistance) {
      best = r;
      bestDistance = d;
    }
  }
  return best;
}

function pointIn(p: Point, ring: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (!a || !b) continue;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}

/** A finding about a line: across an opening, or where nothing holds it. */
export interface RouteFinding {
  readonly code: "route-over-opening" | "route-off-wall" | "route-no-ceiling" | "route-no-floor";
  readonly routeId: string;
  readonly floorId: string;
  /** The opening it crosses. */
  readonly openingId?: string;
  /** Where on the plan the first piece lies that nothing holds. */
  readonly at?: Point;
}

/** Rooms open to the sky or the weather: a balcony, a terrace, a loggia. */
const OPEN_NAME = /balkon|balcony|terrass|loggia|veranda/i;
/** Height of a balcony's parapet when nothing says, in metres. */
const PARAPET = 1.0;

const allNames = (r: Room): string =>
  typeof r.name === "string" ? r.name : Object.values(r.name).join(" ");

/** A room with no ceiling and only a parapet round it: a balcony, a terrace, the plot. */
export function openRoom(house: House, room: Room): boolean {
  return (
    isPlotRoom(house, room) ||
    (room.use !== undefined && OUTDOOR_USES_OF_ROOMS.has(room.use)) ||
    OPEN_NAME.test(allNames(room))
  );
}

/** How far under the top of a low wall a line runs along it, in metres. */
const BELOW_TOP = 0.2;

/** Whether a piece of line at `height` on a floor runs along a wall that high. */
function heldAt(house: House, floorId: string, height: number): (a: Point, b: Point) => boolean {
  if (height < 0) return () => true;
  const walls = (house.apartment.walls ?? []).filter((w) => w.floorId === floorId);
  const rooms = house.apartment.rooms.filter((r) => r.floorId === floorId);
  const storey = roomHeightOn(house, floorId);
  return (a, b) => alongSomething(house, a, b, height, storey, walls, rooms);
}

/** The top of the lowest wall round a room that is lower than `height`, if any. */
function lowTop(house: House, floorId: string, room: Room, height: number): number | undefined {
  const ring = roomOutline(room);
  const walls = (house.apartment.walls ?? []).filter((w) => w.floorId === floorId);
  const onRing = (w: Wall) =>
    [w.start, w.end].every((p) =>
      ring.some(
        (q, i) =>
          distance(p, q, ring[(i + 1) % ring.length] ?? q) <= (w.thickness ?? 0.15) / 2 + ON,
      ),
    );
  const tops = walls
    .filter(onRing)
    .map((w) => w.height ?? roomHeightOn(house, floorId))
    .filter((h) => h < height);
  if (walls.length === 0 && openRoom(house, room)) tops.push(PARAPET);
  return tops.length > 0 ? Math.min(...tops) : undefined;
}

/**
 * Lines that run where no installer lays them (#786): in a wall across a door
 * or a window at its height, or, in a wall or on its surface, where no wall
 * stands as high as the line, straight through the room or above a balcony's
 * parapet. A line in the ceiling needs a room with a ceiling under it, a line
 * in the floor a room around it. Lines in the ground may run anywhere.
 */
export function routeChecks(house: House): RouteFinding[] {
  const out: RouteFinding[] = [];
  for (const route of house.routes ?? []) {
    const rooms = house.apartment.rooms.filter((r) => r.floorId === route.floorId);
    const pieces = route.points.slice(1).map((b, i): [Point, Point] => [route.points[i] ?? b, b]);
    if (route.run === "ceiling" || route.run === "floor") {
      const holds = rooms.filter((r) => route.run === "floor" || !openRoom(house, r));
      const held = (q: Point) => holds.some((r) => inOrOn(q, roomOutline(r)));
      const loose = pieces.flatMap(([a, b]) => samples(a, b)).find((q) => !held(q));
      if (loose)
        out.push({
          code: route.run === "ceiling" ? "route-no-ceiling" : "route-no-floor",
          routeId: route.id,
          floorId: route.floorId,
          at: loose,
        });
      continue;
    }
    if (route.run !== "wall" && route.run !== "surface") continue;
    const openings = (house.apartment.openings ?? []).filter((o) => o.floorId === route.floorId);
    const walls = (house.apartment.walls ?? []).filter((w) => w.floorId === route.floorId);
    const storey = roomHeightOn(house, route.floorId);
    let over: string | undefined;
    let off: Point | undefined;
    for (const [a, b] of pieces) {
      const hit = openings.find((o) => crosses(a, b, route.height, [o]));
      if (hit) over ??= hit.id;
      if (!off && !alongSomething(house, a, b, route.height, storey, walls, rooms))
        off = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
    if (over)
      out.push({
        code: "route-over-opening",
        routeId: route.id,
        floorId: route.floorId,
        openingId: over,
      });
    if (off)
      out.push({ code: "route-off-wall", routeId: route.id, floorId: route.floorId, at: off });
  }
  return out;
}

const samples = (a: Point, b: Point): Point[] =>
  [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));

/** Inside the ring, or on its edge. */
function inOrOn(q: Point, ring: readonly Point[]): boolean {
  return (
    pointIn(q, ring) || ring.some((p, i) => distance(q, p, ring[(i + 1) % ring.length] ?? p) <= ON)
  );
}

/**
 * Whether a piece of line runs along a wall as high as the line all its
 * length. Drawn walls count up to their height; where a floor has none, the
 * rooms' sides stand for them, a balcony's only up to its parapet.
 */
function alongSomething(
  house: House,
  a: Point,
  b: Point,
  height: number,
  storey: number,
  walls: readonly Wall[],
  rooms: readonly Room[],
): boolean {
  const segments: [Point, Point, number][] = [
    ...walls
      .filter((w) => height <= (w.height ?? storey) + 1e-6)
      .map((w): [Point, Point, number] => [w.start, w.end, (w.thickness ?? 0.15) / 2 + ON]),
    ...(walls.length > 0 ? [] : rooms)
      .filter((r) => height <= PARAPET || !openRoom(house, r))
      .flatMap((r) => {
        const ring = roomOutline(r);
        return ring.map((p, i): [Point, Point, number] => [
          p,
          ring[(i + 1) % ring.length] ?? p,
          ON,
        ]);
      }),
  ];
  return samples(a, b).every((q) => segments.some(([s, e, reach]) => distance(q, s, e) <= reach));
}

function distance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
