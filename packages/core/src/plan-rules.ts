/**
 * Plan rules (decision D57, #346): mistakes a floor plan can have that a
 * data check cannot see, such as a door where two walls meet, a hallway
 * too narrow to walk through, or a room nobody can reach.
 *
 * Every finding is a hint, never a ban (D59). Levels:
 * - "error": very probably wrong ("a door across a wall corner").
 * - "unusual": possible, but worth a look ("a hallway of 80 cm").
 * - "profile": only matters for a chosen profile, e.g. barrier-free.
 *
 * The same rules run in every build against the sample house and the
 * templates, so none of them ships with such a mistake again. The editor
 * side of these hints is motom001/openPlan3D#201.
 */
import { drainChecks, type DrainCode } from "./drain-fall.ts";
import {
  buildingFloors,
  isPlotFloor,
  roomOutline,
  type House,
  type Opening,
  type Point,
  type Room,
} from "./model.ts";
import { pointInPolygon } from "./site.ts";
import { houseReport } from "./house-report.ts";
import { roomsAt } from "./walking.ts";
import { outerRing } from "./onboarding.ts";
import { heatingOf, heatOfRoom } from "./heating.ts";
import { houseRegion, SMOKE_ALARM_USES, smokeAlarmRule } from "./building-code.ts";
import { outerWallsOff } from "./plan-edit.ts";
import { plotChecks } from "./plot-checks.ts";
import { roomAt, routeChecks, type RouteFinding } from "./route-plan.ts";
import { furnitureChecks, type FurnitureCode } from "./furniture-checks.ts";
import { stairLandingProblems, LANDING_DEPTH } from "./stair-landing.ts";

export type HintLevel = "error" | "unusual" | "profile";

/** Profiles a person can switch on; each adds stricter values. */
export const PLAN_PROFILES = ["barrier-free", "workplace", "outlets"] as const;
export type PlanProfile = (typeof PLAN_PROFILES)[number];

export type PlanHintCode =
  | "opening-at-wall-joint"
  | "room-unreachable"
  | "hallway-narrow"
  | "door-narrow"
  | "room-unsupported"
  | "hallway-passage"
  | "smoke-alarm-missing"
  | "sockets-few"
  | "rescue-window-missing"
  | "outer-walls-off"
  | "floor-no-way-out"
  | "window-below-ground"
  | "room-unheated"
  | "plot-area-unreachable"
  | "plot-piece-unreachable"
  | RouteFinding["code"]
  | FurnitureCode
  | "door-wide-single"
  | "stair-landing-too-small"
  | DrainCode;

export interface PlanHint {
  readonly code: PlanHintCode;
  readonly level: HintLevel;
  readonly floorId: string;
  /** The rooms and openings the hint is about. */
  readonly ids: readonly string[];
  /** For "profile": which profile asks for it. */
  readonly profile?: PlanProfile;
  /** The measured value in metres, where there is one. */
  readonly value?: number;
  /** The value the rule asks for, in metres; for a range its lower end. */
  readonly limit?: number;
  /** The upper end of a range the rule asks for, in metres. */
  readonly max?: number;
  /** Drain checks (#753): length of the way to the riser in metres, and whether it is estimated. */
  readonly length?: number;
  readonly estimated?: boolean;
}

/** Clear wall an opening keeps from a wall that meets its wall, in metres. */
export const OPENING_CLEARANCE = 0.1;
/** A hallway narrower than this is unusual, in metres. */
export const HALLWAY_MIN = 0.9;
/**
 * Free passage a hallway keeps between its furniture, in metres (#757). Inside
 * a home no law asks for it (e.g. SächsBO § 36 (1)); 0.80 m is the usable
 * width of a required stair in a house with one or two flats (DIN 18065) and
 * of doors on escape routes for up to five people (ASR A2.3, table 1), so
 * fire brigade and paramedics get through with a stretcher.
 */
export const PASSAGE_MIN = 0.8;
/** Furniture lower than this (a rug, a symbol in the plan) does not narrow a passage, in metres. */
const PASSAGE_FLOOR = 0.1;
/** Parts on the wall or ceiling (sockets, switches, lamps, alarms, access points) leave the floor free. */
const OFF_THE_FLOOR = (element: string | undefined): boolean =>
  element !== undefined &&
  (element.startsWith("electrical:") ||
    element === "basis:ceiling_lamp" ||
    element === "building_services:wifi_access_point");
/**
 * Values of the barrier-free profile, in metres: 1.20 m of free space in
 * hallways and 0.90 m clear door width, as commonly cited from DIN 18040-2
 * for wheelchair use. A hint to look closer, not a check of the standard.
 */
export const BARRIER_FREE = { hallway: 1.2, door: 0.9 } as const;
/**
 * Values of the workplace profile, in metres (#759): escape routes 0.90 m and
 * doors on them 0.80 m wide for up to five people (ASR A2.3, table 1).
 */
export const WORKPLACE = { hallway: 0.9, door: 0.8 } as const;
/**
 * A window the fire brigade can rescue through (#759, MBO § 37 (5)): a clear
 * opening of at least 0.90 × 1.20 m, its sill at most 1.20 m above the floor.
 * Bavaria asks for 0.60 × 1.00 m; the stricter model value is the hint.
 */
export const RESCUE_WINDOW = { width: 0.9, height: 1.2, sill: 1.2 } as const;

/** The stricter of the chosen profiles' values for hallways or doors. */
function strictest(
  profiles: readonly PlanProfile[],
  what: "hallway" | "door",
): { readonly profile: PlanProfile; readonly limit: number } | undefined {
  const all = [
    ...(profiles.includes("barrier-free")
      ? [{ profile: "barrier-free" as const, limit: BARRIER_FREE[what] }]
      : []),
    ...(profiles.includes("workplace")
      ? [{ profile: "workplace" as const, limit: WORKPLACE[what] }]
      : []),
  ];
  return all.sort((a, b) => b.limit - a.limit)[0];
}

const length = (o: Pick<Opening, "start" | "end">) =>
  Math.hypot(o.end.x - o.start.x, o.end.y - o.start.y);

/** Corners of all rooms on a floor: where walls meet. */
function corners(rooms: readonly Room[]): Point[] {
  const out: Point[] = [];
  for (const room of rooms) out.push(...roomOutline(room));
  return out;
}

/** Position along the opening's line and distance from it, for a point. */
function along(o: Pick<Opening, "start" | "end">, p: Point) {
  const l = length(o) || 1;
  const ux = (o.end.x - o.start.x) / l;
  const uy = (o.end.y - o.start.y) / l;
  const rx = p.x - o.start.x;
  const ry = p.y - o.start.y;
  return { t: rx * ux + ry * uy, offset: Math.abs(-rx * uy + ry * ux), length: l };
}

/**
 * An opening may not cover a point where walls meet: a room corner lying
 * on the opening's line, inside it or closer than the clearance.
 */
function openingsAtJoints(house: House, floorId: string, rooms: readonly Room[]): PlanHint[] {
  const points = corners(rooms);
  const hints: PlanHint[] = [];
  for (const opening of (house.apartment.openings ?? []).filter((o) => o.floorId === floorId)) {
    const hit = points.some((p) => {
      const a = along(opening, p);
      return (
        a.offset < 0.02 &&
        a.t > -OPENING_CLEARANCE + 1e-6 &&
        a.t < a.length + OPENING_CLEARANCE - 1e-6
      );
    });
    if (hit) {
      hints.push({ code: "opening-at-wall-joint", level: "error", floorId, ids: [opening.id] });
    }
  }
  return hints;
}

/**
 * Every room must be reachable through doors. The way in: on the ground
 * floor a door to the outside; on other floors the hallway or landing,
 * where the stairs arrive (until stairs are part of the model).
 */
function unreachable(house: House, floorId: string, rooms: readonly Room[]): PlanHint[] {
  if (rooms.length === 0) return [];
  const level = house.building.floors.find((f) => f.id === floorId)?.level ?? 0;
  const ids = new Set(rooms.map((r) => r.id));
  const passages = (house.apartment.openings ?? []).filter(
    (o) => o.floorId === floorId && o.kind !== "window",
  );
  const reached = new Set<string>();
  const queue: string[] = [];
  const enter = (id: string) => {
    if (ids.has(id) && !reached.has(id)) {
      reached.add(id);
      queue.push(id);
    }
  };
  if (level === 0) {
    for (const o of passages) if (o.roomIds.length === 1 && o.roomIds[0]) enter(o.roomIds[0]);
  } else {
    for (const room of rooms) if (room.use === "hallway") enter(room.id);
    // Where a stair arrives or starts (#772) is a way in too.
    for (const s of house.building.stairs ?? []) {
      if (s.toFloorId === floorId)
        for (const id of roomsAt(house, { floorId, point: s.head })) enter(id);
      if (s.floorId === floorId)
        for (const id of roomsAt(house, { floorId, point: s.foot })) enter(id);
    }
  }
  if (reached.size === 0) return []; // no way in known: nothing to say yet
  while (queue.length > 0) {
    const id = queue.shift();
    for (const o of passages) {
      if (id && o.roomIds.includes(id)) for (const other of o.roomIds) enter(other);
    }
  }
  return rooms
    .filter((room) => !reached.has(room.id))
    .map((room) => ({ code: "room-unreachable", level: "error", floorId, ids: [room.id] }));
}

/** Where a line across the room runs inside it: the intervals along the cross axis. */
function crossing(outline: readonly Point[], horizontal: boolean, at: number): [number, number][] {
  const hits: number[] = [];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    if (!a || !b) continue;
    const [pa, qa, pb, qb] = horizontal ? [a.x, a.y, b.x, b.y] : [a.y, a.x, b.y, b.x];
    if (pa > at !== pb > at) hits.push(qa + ((at - pa) * (qb - qa)) / (pb - pa));
  }
  hits.sort((m, n) => m - n);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) {
    const from = hits[i];
    const to = hits[i + 1];
    if (from !== undefined && to !== undefined) out.push([from, to]);
  }
  return out;
}

/** Where a footprint covers a line across the room: one interval along the cross axis, or none. */
function covers(
  footprint: readonly Point[],
  horizontal: boolean,
  at: number,
): [number, number] | undefined {
  const along = footprint.map((p) => (horizontal ? p.x : p.y));
  if (at <= Math.min(...along) || at >= Math.max(...along)) return undefined;
  const parts = crossing(footprint, horizontal, at);
  if (parts.length === 0) return undefined;
  return [Math.min(...parts.map((r) => r[0])), Math.max(...parts.map((r) => r[1]))];
}

/** The widest gap left in these intervals once the blocks are taken out: its width and ends. */
function widestGap(
  spans: readonly [number, number][],
  blocks: readonly [number, number][],
): { readonly width: number; readonly from: number; readonly to: number } {
  let best = { width: 0, from: 0, to: 0 };
  const take = (a: number, b: number) => {
    if (b - a > best.width) best = { width: b - a, from: a, to: b };
  };
  for (const [from, to] of spans) {
    let start = from;
    for (const [a, b] of [...blocks].sort((m, n) => m[0] - n[0])) {
      if (b <= start || a >= to) continue;
      take(start, a);
      start = Math.max(start, b);
    }
    take(start, to);
  }
  return best;
}

/**
 * The free passage through a hallway between its doors (#757): along the
 * hallway, every 5 cm, the widest gap that furniture leaves across it, and
 * the narrowest of these. Only between the outermost doors, so a cupboard at
 * a dead end is no obstacle. Undefined with fewer than two doors or no furniture.
 */
export function hallwayPassage(
  house: House,
  room: Room,
):
  | {
      readonly width: number;
      readonly furnitureId?: string;
      /** Both ends of the narrowest gap, across the hallway. */
      readonly across?: readonly [Point, Point];
    }
  | undefined {
  const items = (house.apartment.furniture ?? []).filter(
    (f) =>
      f.roomId === room.id &&
      f.height >= PASSAGE_FLOOR &&
      f.footprint.length >= 3 &&
      !OFF_THE_FLOOR(f.element),
  );
  if (items.length === 0) return undefined;
  const doors = (house.apartment.openings ?? []).filter(
    (o) => o.kind !== "window" && o.roomIds.includes(room.id),
  );
  if (doors.length < 2) return undefined;
  const outline = roomOutline(room);
  // Along the longer side of the room.
  const horizontal = room.area.width >= room.area.depth;
  const centres = doors.map((o) => (horizontal ? o.start.x + o.end.x : o.start.y + o.end.y) / 2);
  const from = Math.min(...centres);
  const to = Math.max(...centres);
  let narrowest: { width: number; furnitureId?: string; across?: [Point, Point] } | undefined;
  for (let at = from; at <= to + 1e-9; at += 0.05) {
    const spans = crossing(outline, horizontal, at);
    if (spans.length === 0) continue;
    const blocks: { span: [number, number]; id: string }[] = [];
    for (const f of items) {
      const span = covers(f.footprint, horizontal, at);
      if (span) blocks.push({ span, id: f.id });
    }
    if (blocks.length === 0) continue;
    const gap = widestGap(
      spans,
      blocks.map((b) => b.span),
    );
    if (!narrowest || gap.width < narrowest.width - 1e-9) {
      const wide = blocks.reduce((m, b) => (b.span[1] - b.span[0] > m.span[1] - m.span[0] ? b : m));
      const point = (q: number): Point => (horizontal ? { x: at, y: q } : { x: q, y: at });
      narrowest = {
        width: gap.width,
        furnitureId: wide.id,
        across: [point(gap.from), point(gap.to)],
      };
    }
  }
  return narrowest;
}

function narrowHallways(
  house: House,
  floorId: string,
  rooms: readonly Room[],
  profiles: readonly PlanProfile[],
): PlanHint[] {
  const hints: PlanHint[] = [];
  const strict = strictest(profiles, "hallway");
  for (const room of rooms.filter((r) => r.use === "hallway")) {
    const width = Math.min(room.area.width, room.area.depth);
    const passage = hallwayPassage(house, room);
    // Furniture narrows the way through; the room itself is wide enough for the rule below.
    if (passage && passage.width < width - 0.01) {
      const ids = passage.furnitureId ? [room.id, passage.furnitureId] : [room.id];
      const value = Math.round(passage.width * 100) / 100;
      if (passage.width < PASSAGE_MIN - 1e-6) {
        hints.push({
          code: "hallway-passage",
          level: "unusual",
          floorId,
          ids,
          value,
          limit: PASSAGE_MIN,
        });
        continue;
      }
      if (strict && passage.width < strict.limit - 1e-6) {
        hints.push({
          code: "hallway-passage",
          level: "profile",
          profile: strict.profile,
          floorId,
          ids,
          value,
          limit: strict.limit,
        });
        continue;
      }
    }
    if (width < HALLWAY_MIN - 1e-6) {
      hints.push({
        code: "hallway-narrow",
        level: "unusual",
        floorId,
        ids: [room.id],
        value: width,
        limit: HALLWAY_MIN,
      });
    } else if (strict && width < strict.limit - 1e-6) {
      hints.push({
        code: "hallway-narrow",
        level: "profile",
        profile: strict.profile,
        floorId,
        ids: [room.id],
        value: width,
        limit: strict.limit,
      });
    }
  }
  return hints;
}

function narrowDoors(house: House, floorId: string, profiles: readonly PlanProfile[]): PlanHint[] {
  const strict = strictest(profiles, "door");
  if (!strict) return [];
  return (house.apartment.openings ?? [])
    .filter((o) => o.floorId === floorId && o.kind === "door")
    .filter((o) => length(o) < strict.limit - 1e-6)
    .map((o) => ({
      code: "door-narrow",
      level: "profile",
      profile: strict.profile,
      floorId,
      ids: [o.id],
      value: length(o),
      limit: strict.limit,
    }));
}

/**
 * Below this share of its floor lying over a room of the floor beneath, a
 * room counts as carried by nothing (a balcony or a part built out).
 */
export const SUPPORTED_SHARE = 0.5;

/**
 * A room on an upper floor with nothing under it on the floor below (#752):
 * a balcony or an oriel can be meant, a room drawn on the wrong floor not.
 * Rooms already confirmed as built out (`overhang`) and floors whose floor
 * below has no rooms yet say nothing.
 */
function unsupported(house: House, floorId: string, rooms: readonly Room[]): PlanHint[] {
  const floors = house.building.floors;
  const level = floors.find((f) => f.id === floorId)?.level ?? 0;
  if (level <= 0) return [];
  const below = floors.filter((f) => f.level < level).sort((a, b) => b.level - a.level)[0];
  if (!below) return [];
  const under = house.apartment.rooms.filter((r) => r.floorId === below.id).map(roomOutline);
  if (under.length === 0) return [];
  const hints: PlanHint[] = [];
  for (const room of rooms) {
    if (room.overhang) continue;
    const outline = roomOutline(room);
    const { x, y, width, depth } = room.area;
    let inside = 0;
    let carried = 0;
    const steps = 12;
    for (let i = 0; i < steps; i++) {
      for (let j = 0; j < steps; j++) {
        const p = { x: x + ((i + 0.5) * width) / steps, y: y + ((j + 0.5) * depth) / steps };
        if (!pointInPolygon(p, outline)) continue;
        inside++;
        if (under.some((u) => pointInPolygon(p, u))) carried++;
      }
    }
    if (inside === 0) continue;
    const share = carried / inside;
    if (share < SUPPORTED_SHARE) {
      hints.push({
        code: "room-unsupported",
        level: "unusual",
        floorId,
        ids: [room.id],
        value: Math.round(share * 100) / 100,
        limit: SUPPORTED_SHARE,
      });
    }
  }
  return hints;
}

/** Rooms people sleep in: they and the hallways out of them need a smoke alarm in most states. */
export const SLEEPING: ReadonlySet<string> = SMOKE_ALARM_USES.sleeping;

/** Furniture that is a smoke alarm: the plan symbol from openPlan3D or a package element. */
export function isSmokeAlarm(item: {
  readonly category: string;
  readonly element?: string;
}): boolean {
  return item.category === "smokeAlarm" || item.element === "electrical:smoke_alarm";
}

/**
 * Bedrooms, children's rooms and the hallways that lead out of them without a
 * smoke alarm (#758). Required by every state building code, e.g. SächsBO
 * § 47 (4): rooms people sleep in and the hallways leading to them, each at
 * least one; Berlin and Brandenburg every habitable room but the kitchen (#780).
 * Installed and kept to DIN 14676-1. A smoke alarm drawn in the
 * plan or an alarm device in the room counts.
 */
/** The rooms with a smoke alarm: drawn in the plan, or an alarm device in the room. */
export function smokeAlarmRooms(house: House): Set<string> {
  const has = new Set<string>();
  for (const f of house.apartment.furniture ?? []) if (isSmokeAlarm(f)) has.add(f.roomId);
  for (const d of house.household.devices) if (d.kind === "alarm") has.add(d.roomId);
  return has;
}

function missingSmokeAlarms(house: House, floorId: string, rooms: readonly Room[]): PlanHint[] {
  const has = smokeAlarmRooms(house);
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const passages = (house.apartment.openings ?? []).filter(
    (o) => o.floorId === floorId && o.kind !== "window",
  );
  const uses = SMOKE_ALARM_USES[smokeAlarmRule(houseRegion(house))];
  const need: Room[] = rooms.filter((r) => r.use && uses.has(r.use));
  // The hallways out of them: one door away, and on through further hallways.
  const queue = need.map((r) => r.id);
  const seen = new Set(queue);
  while (queue.length > 0) {
    const id = queue.shift();
    for (const o of passages) {
      if (!id || !o.roomIds.includes(id)) continue;
      for (const other of o.roomIds) {
        const room = byId.get(other);
        if (room?.use === "hallway" && !seen.has(other)) {
          seen.add(other);
          need.push(room);
          queue.push(other);
        }
      }
    }
  }
  return need
    .filter((r) => !has.has(r.id))
    .map((r) => ({ code: "smoke-alarm-missing", level: "unusual", floorId, ids: [r.id] }));
}

/**
 * Rooms people sleep in above the ground floor without a window the fire
 * brigade can reach them through (#759). Every floor needs two escape routes;
 * in a house the second is usually a window reached by ladder (SächsBO § 33
 * (1–2), MBO § 37 (5)). A floor with two stairs drawn down from it (#772)
 * has its second way already; the hint can also be kept as meant. Only what is known
 * counts against a window: one wide enough whose height or sill is not
 * entered yet is taken to do.
 */
function missingRescueWindows(house: House, floorId: string, rooms: readonly Room[]): PlanHint[] {
  const level = house.building.floors.find((f) => f.id === floorId)?.level ?? 0;
  if (level < 1) return [];
  const down = (house.building.stairs ?? []).filter((s) => s.toFloorId === floorId);
  if (down.length >= 2) return [];
  const windows = (house.apartment.openings ?? []).filter(
    (o) => o.floorId === floorId && o.kind === "window",
  );
  const fits = (o: Opening) =>
    length(o) >= RESCUE_WINDOW.width - 1e-6 &&
    (o.height === undefined || o.height >= RESCUE_WINDOW.height - 1e-6) &&
    (o.sillHeight === undefined || o.sillHeight <= RESCUE_WINDOW.sill + 1e-6);
  return rooms
    .filter((r) => r.use && SLEEPING.has(r.use))
    .filter((r) => !windows.some((o) => o.roomIds.includes(r.id) && fits(o)))
    .map((r) => ({
      code: "rescue-window-missing",
      level: "unusual",
      floorId,
      ids: [r.id],
      limit: RESCUE_WINDOW.width,
    }));
}

/**
 * Profile "outlets" (#755): rooms with fewer sockets than RAL-RG 678 asks for
 * at one star. Switched on, it speaks also when no socket is drawn yet: a
 * plan without sockets has too few everywhere (#780).
 */
function fewSockets(house: House, profiles: readonly PlanProfile[]): PlanHint[] {
  if (!profiles.includes("outlets")) return [];
  const report = houseReport(house);
  return report.floors.flatMap((floor) =>
    floor.rooms
      .filter((r) => r.socketsWanted !== undefined && r.sockets < r.socketsWanted)
      .map((r) => ({
        code: "sockets-few" as const,
        level: "profile" as const,
        profile: "outlets" as const,
        floorId: r.floorId,
        ids: [r.roomId],
        value: r.sockets,
        limit: r.socketsWanted ?? 0,
      })),
  );
}

/**
 * Outer walls whose outer face is not on the house outline (#780): one hint
 * per floor, about all of them, to put right in one go.
 */
function offOutline(house: House, floorId: string): PlanHint[] {
  const ids = outerWallsOff(house, floorId, outerRing(house, floorId));
  return ids.length > 0
    ? [{ code: "outer-walls-off", level: "unusual", floorId, ids, value: ids.length }]
    : [];
}

/** A wall's height when none is entered, and the slab between two floors, in metres. */
const WALL_HEIGHT = 2.5;
export const SLAB = 0.2;
/** Sill of a window when none is entered, in metres. */
const SILL = 0.9;

/**
 * Where each floor's floor lies against the ground, in metres (#788): its
 * elevation where the house knows it (a raised ground floor, #789), else the
 * ground floor at 0 and the floors below it as deep as the storeys between,
 * each its highest wall plus a slab, as openPlan3D stacks them.
 */
export function floorBases(house: House): Map<string, number> {
  const storey = (floorId: string) => {
    const walls = (house.apartment.walls ?? []).filter((w) => w.floorId === floorId);
    const height =
      walls.length > 0 ? Math.max(...walls.map((w) => w.height ?? WALL_HEIGHT)) : WALL_HEIGHT;
    return height + SLAB;
  };
  // The plot around the house (#794) is no storey: it lies on the ground.
  const floors = buildingFloors(house).sort((a, b) => a.level - b.level);
  const bases = new Map<string, number>();
  let up = 0;
  for (const f of floors.filter((x) => x.level >= 0)) {
    bases.set(f.id, up);
    up += storey(f.id);
  }
  let down = 0;
  for (const f of floors.filter((x) => x.level < 0).reverse()) {
    down -= storey(f.id);
    bases.set(f.id, down);
  }
  // Where the house says how high a floor lies (#789), that counts.
  for (const f of floors) if (f.elevation !== undefined) bases.set(f.id, f.elevation);
  return bases;
}

/**
 * Windows whose lower edge lies below the ground (#788), as in a basement:
 * without a light well no light comes in, and nobody gets out. One there in
 * front is "Meant so".
 */
function windowsBelowGround(house: House, floorId: string): PlanHint[] {
  const base = floorBases(house).get(floorId) ?? 0;
  if (base >= 0) return [];
  return (house.apartment.openings ?? [])
    .filter((o) => o.floorId === floorId && o.kind === "window")
    .flatMap((o) => {
      const bottom = base + (o.sillHeight ?? SILL);
      return bottom < -0.005
        ? [
            {
              code: "window-below-ground" as const,
              level: "unusual" as const,
              floorId,
              ids: [o.id],
              value: Math.round(-bottom * 100) / 100,
            },
          ]
        : [];
    });
}

/**
 * Floors none of whose rooms lead outside (#788): no door out on the floor
 * and no stair to a floor that has one. Ways out are doors with a room on one
 * side only, on the ground floor or below, or on any floor of a flat (its
 * entrance from the stairwell). Floors nobody uses (an unused attic) are left
 * out. A ladder to the loft that is not drawn is "Meant so".
 */
function floorsWithoutWayOut(house: House): PlanHint[] {
  const floors = buildingFloors(house).filter(
    (f) => f.kind !== "attic-unused" && f.kind !== "top-loft",
  );
  const levelOf = new Map(house.building.floors.map((f) => [f.id, f.level]));
  const flat = house.apartment.floorIds !== undefined;
  const rooms = house.apartment.rooms.filter((r) => floors.some((f) => f.id === r.floorId));
  if (rooms.length === 0) return [];
  const passages = (house.apartment.openings ?? []).filter((o) => o.kind !== "window");
  const reached = new Set<string>();
  const queue: string[] = [];
  const enter = (id: string | undefined) => {
    if (id && !reached.has(id)) {
      reached.add(id);
      queue.push(id);
    }
  };
  for (const o of passages)
    if (o.kind === "door" && o.roomIds.length === 1 && (flat || (levelOf.get(o.floorId) ?? 0) <= 0))
      enter(o.roomIds[0]);
  const stairs = house.building.stairs ?? [];
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) continue;
    for (const o of passages)
      if (o.roomIds.includes(id)) for (const other of o.roomIds) enter(other);
    for (const s of stairs) {
      const foot = roomsAt(house, { floorId: s.floorId, point: s.foot });
      const head = roomsAt(house, { floorId: s.toFloorId, point: s.head });
      if (foot.includes(id)) head.forEach(enter);
      if (head.includes(id)) foot.forEach(enter);
    }
  }
  return floors
    .filter((f) => {
      const on = rooms.filter((r) => r.floorId === f.id);
      return on.length > 0 && !on.some((r) => reached.has(r.id));
    })
    .map((f) => ({ code: "floor-no-way-out", level: "unusual", floorId: f.id, ids: [] }));
}

/** Whether the house knows anything of its heating yet: a heat source or a heated surface. */
export function heatingKnown(house: House): boolean {
  const h = heatingOf(house);
  return h.heatSources.length > 0 || h.surfaces.length > 0;
}

/**
 * Rooms with no heating of their own (#788): no heated surface, no radiator
 * on a loop and no stove in the room. Only once the house knows its heating,
 * so a plan without it says nothing yet. A room that needs none, such as a
 * store room, is "Meant so".
 */
function roomsWithoutHeat(house: House): PlanHint[] {
  if (!heatingKnown(house)) return [];
  const unused = new Set(
    house.building.floors
      .filter((f) => f.kind === "attic-unused" || f.kind === "top-loft" || isPlotFloor(f))
      .map((f) => f.id),
  );
  return house.apartment.rooms
    .filter((r) => !unused.has(r.floorId) && heatOfRoom(house, r.id).length === 0)
    .map((r) => ({ code: "room-unheated", level: "unusual", floorId: r.floorId, ids: [r.id] }));
}

/** All plan hints of a house, floor by floor. */
/**
 * Cables and pipes where nothing holds them (#786): across a door or a window,
 * in the air beside or above a wall that is not there or not that high (over
 * a balcony's parapet), in a ceiling or a floor outside every room. The line
 * first, then the room it runs in, then the opening it crosses.
 */
function linesHeldNowhere(house: House): PlanHint[] {
  const routes = new Map((house.routes ?? []).map((r) => [r.id, r]));
  return routeChecks(house).map((f) => {
    const route = routes.get(f.routeId);
    const a = route?.points[0];
    const b = route?.points[1] ?? a;
    const room =
      a && b ? roomAt(house, f.floorId, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }) : undefined;
    return {
      code: f.code,
      level: "error",
      floorId: f.floorId,
      ids: [f.routeId, ...(room ? [room.id] : []), ...(f.openingId ? [f.openingId] : [])],
      ...(route ? { value: route.height } : {}),
    };
  });
}

/**
 * Pieces where they cannot be (#801): mounted at a height nobody mounts them,
 * standing on nothing, a door that cannot open, no room to work in front of
 * the kitchen. The piece first, then its room.
 */
function piecesOutOfPlace(house: House): PlanHint[] {
  return furnitureChecks(house).map((f) => ({
    code: f.code,
    level:
      f.code === "piece-floating" ||
      f.code === "piece-door-blocked" ||
      f.code === "toilet-frame-before-window"
        ? "error"
        : "unusual",
    floorId: f.floorId,
    ids: [f.pieceId, f.roomId, ...(f.openingId ? [f.openingId] : [])],
    ...(f.value === undefined ? {} : { value: f.value }),
    ...(f.min === undefined ? {} : { limit: f.min }),
    ...(f.max === undefined ? {} : { max: f.max }),
  }));
}

/** Widest leaf of a door that swings, inside and to the outside, in metres (#796). */
export const SINGLE_LEAF_MAX = { inside: 1.1, outside: 1.25 } as const;

/** Doors of one swinging leaf wider than a leaf is made (#796): two leaves or a sliding door. */
function wideSingleDoors(house: House): PlanHint[] {
  return (house.apartment.openings ?? []).flatMap((o): PlanHint[] => {
    if (o.kind !== "door" || (o.leaf ?? "single") !== "single") return [];
    const width = Math.hypot(o.end.x - o.start.x, o.end.y - o.start.y);
    const limit = o.roomIds.length === 1 ? SINGLE_LEAF_MAX.outside : SINGLE_LEAF_MAX.inside;
    if (width <= limit + 0.005) return [];
    return [
      {
        code: "door-wide-single",
        level: "unusual",
        floorId: o.floorId,
        ids: [o.id],
        value: Math.round(width * 100) / 100,
        limit,
      },
    ];
  });
}

/** Too little room to step on or off a stair (#796, DIN 18065). */
function stairLandings(house: House): PlanHint[] {
  return stairLandingProblems(house).map((p) => ({
    code: "stair-landing-too-small",
    level: "error",
    floorId: p.floorId,
    ids: [p.stairId, p.end],
    value: p.free,
    limit: LANDING_DEPTH,
  }));
}

export function planHints(
  house: House,
  options: { readonly profiles?: readonly PlanProfile[] } = {},
): PlanHint[] {
  const profiles = options.profiles ?? [];
  const hints: PlanHint[] = [];
  for (const floor of house.building.floors) {
    const rooms = house.apartment.rooms.filter((r) => r.floorId === floor.id);
    if (isPlotFloor(floor)) {
      // The plot: can a person get everywhere in the garden?
      for (const f of plotChecks(house, floor.id))
        hints.push({ code: f.code, level: "error", floorId: floor.id, ids: [f.id] });
      continue;
    }
    hints.push(
      ...openingsAtJoints(house, floor.id, rooms),
      ...unreachable(house, floor.id, rooms),
      ...narrowHallways(house, floor.id, rooms, profiles),
      ...narrowDoors(house, floor.id, profiles),
      ...unsupported(house, floor.id, rooms),
      ...missingSmokeAlarms(house, floor.id, rooms),
      ...missingRescueWindows(house, floor.id, rooms),
      ...offOutline(house, floor.id),
      ...windowsBelowGround(house, floor.id),
    );
  }
  hints.push(...floorsWithoutWayOut(house), ...roomsWithoutHeat(house));
  hints.push(...fewSockets(house, profiles));
  hints.push(...linesHeldNowhere(house));
  hints.push(...piecesOutOfPlace(house), ...wideSingleDoors(house), ...stairLandings(house));
  // Fall of the waste water (#753): the fixture first, so the list shows it; value is the fall ratio,
  // the length or the drop as the code says.
  for (const d of drainChecks(house))
    hints.push({
      code: d.code,
      level: d.level,
      floorId: d.floorId,
      ids: [d.fixtureId, d.riserId, ...(d.routeId ? [d.routeId] : [])],
      value: d.value,
      limit: d.limit,
      length: d.length,
      estimated: d.estimated,
    });
  return hints;
}
