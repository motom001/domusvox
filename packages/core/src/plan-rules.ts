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
import { roomOutline, type House, type Opening, type Point, type Room } from "./model.ts";
import { pointInPolygon } from "./site.ts";

export type HintLevel = "error" | "unusual" | "profile";

/** Profiles a person can switch on; each adds stricter values. */
export const PLAN_PROFILES = ["barrier-free"] as const;
export type PlanProfile = (typeof PLAN_PROFILES)[number];

export type PlanHintCode =
  | "opening-at-wall-joint"
  | "room-unreachable"
  | "hallway-narrow"
  | "door-narrow"
  | "room-unsupported";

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
  /** The value the rule asks for, in metres. */
  readonly limit?: number;
}

/** Clear wall an opening keeps from a wall that meets its wall, in metres. */
export const OPENING_CLEARANCE = 0.1;
/** A hallway narrower than this is unusual, in metres. */
export const HALLWAY_MIN = 0.9;
/**
 * Values of the barrier-free profile, in metres: 1.20 m of free space in
 * hallways and 0.90 m clear door width, as commonly cited from DIN 18040-2
 * for wheelchair use. A hint to look closer, not a check of the standard.
 */
export const BARRIER_FREE = { hallway: 1.2, door: 0.9 } as const;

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

function narrowHallways(
  floorId: string,
  rooms: readonly Room[],
  profiles: readonly PlanProfile[],
): PlanHint[] {
  const hints: PlanHint[] = [];
  for (const room of rooms.filter((r) => r.use === "hallway")) {
    const width = Math.min(room.area.width, room.area.depth);
    if (width < HALLWAY_MIN - 1e-6) {
      hints.push({
        code: "hallway-narrow",
        level: "unusual",
        floorId,
        ids: [room.id],
        value: width,
        limit: HALLWAY_MIN,
      });
    } else if (profiles.includes("barrier-free") && width < BARRIER_FREE.hallway - 1e-6) {
      hints.push({
        code: "hallway-narrow",
        level: "profile",
        profile: "barrier-free",
        floorId,
        ids: [room.id],
        value: width,
        limit: BARRIER_FREE.hallway,
      });
    }
  }
  return hints;
}

function narrowDoors(house: House, floorId: string, profiles: readonly PlanProfile[]): PlanHint[] {
  if (!profiles.includes("barrier-free")) return [];
  return (house.apartment.openings ?? [])
    .filter((o) => o.floorId === floorId && o.kind === "door")
    .filter((o) => length(o) < BARRIER_FREE.door - 1e-6)
    .map((o) => ({
      code: "door-narrow",
      level: "profile",
      profile: "barrier-free",
      floorId,
      ids: [o.id],
      value: length(o),
      limit: BARRIER_FREE.door,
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

/** All plan hints of a house, floor by floor. */
export function planHints(
  house: House,
  options: { readonly profiles?: readonly PlanProfile[] } = {},
): PlanHint[] {
  const profiles = options.profiles ?? [];
  const hints: PlanHint[] = [];
  for (const floor of house.building.floors) {
    const rooms = house.apartment.rooms.filter((r) => r.floorId === floor.id);
    hints.push(
      ...openingsAtJoints(house, floor.id, rooms),
      ...unreachable(house, floor.id, rooms),
      ...narrowHallways(floor.id, rooms, profiles),
      ...narrowDoors(house, floor.id, profiles),
      ...unsupported(house, floor.id, rooms),
    );
  }
  return hints;
}
