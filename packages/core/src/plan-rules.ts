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
import { houseReport } from "./house-report.ts";

export type HintLevel = "error" | "unusual" | "profile";

/** Profiles a person can switch on; each adds stricter values. */
export const PLAN_PROFILES = ["barrier-free", "outlets"] as const;
export type PlanProfile = (typeof PLAN_PROFILES)[number];

export type PlanHintCode =
  | "opening-at-wall-joint"
  | "room-unreachable"
  | "hallway-narrow"
  | "door-narrow"
  | "room-unsupported"
  | "hallway-passage"
  | "smoke-alarm-missing"
  | "sockets-few";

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
 * Free passage a hallway keeps between its furniture, in metres (#757). Inside
 * a home no law asks for it (e.g. SächsBO § 36 (1)); 0.80 m is the usable
 * width of a required stair in a house with one or two flats (DIN 18065) and
 * of doors on escape routes for up to five people (ASR A2.3, table 1), so
 * fire brigade and paramedics get through with a stretcher.
 */
export const PASSAGE_MIN = 0.8;
/** Furniture lower than this (a rug, a symbol in the plan) does not narrow a passage, in metres. */
const PASSAGE_FLOOR = 0.1;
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

/** The widest gap left in these intervals once the blocks are taken out. */
function widestGap(
  spans: readonly [number, number][],
  blocks: readonly [number, number][],
): number {
  let best = 0;
  for (const [from, to] of spans) {
    let start = from;
    for (const [a, b] of [...blocks].sort((m, n) => m[0] - n[0])) {
      if (b <= start || a >= to) continue;
      best = Math.max(best, a - start);
      start = Math.max(start, b);
    }
    best = Math.max(best, to - start);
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
): { readonly width: number; readonly furnitureId?: string } | undefined {
  const items = (house.apartment.furniture ?? []).filter(
    (f) => f.roomId === room.id && f.height >= PASSAGE_FLOOR && f.footprint.length >= 3,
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
  let narrowest: { width: number; furnitureId?: string } | undefined;
  for (let at = from; at <= to + 1e-9; at += 0.05) {
    const spans = crossing(outline, horizontal, at);
    if (spans.length === 0) continue;
    const blocks: { span: [number, number]; id: string }[] = [];
    for (const f of items) {
      const span = covers(f.footprint, horizontal, at);
      if (span) blocks.push({ span, id: f.id });
    }
    if (blocks.length === 0) continue;
    const width = widestGap(
      spans,
      blocks.map((b) => b.span),
    );
    if (!narrowest || width < narrowest.width - 1e-9) {
      const wide = blocks.reduce((m, b) => (b.span[1] - b.span[0] > m.span[1] - m.span[0] ? b : m));
      narrowest = { width, furnitureId: wide.id };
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
  for (const room of rooms.filter((r) => r.use === "hallway")) {
    const width = Math.min(room.area.width, room.area.depth);
    const passage = hallwayPassage(house, room);
    // Furniture narrows the way through; the room itself is wide enough for the rule below.
    if (passage && passage.width < width - 0.01) {
      const limit = profiles.includes("barrier-free") ? BARRIER_FREE.hallway : PASSAGE_MIN;
      if (passage.width < limit - 1e-6) {
        const profile = passage.width >= PASSAGE_MIN - 1e-6;
        hints.push({
          code: "hallway-passage",
          level: profile ? "profile" : "unusual",
          ...(profile ? { profile: "barrier-free" as const } : {}),
          floorId,
          ids: passage.furnitureId ? [room.id, passage.furnitureId] : [room.id],
          value: Math.round(passage.width * 100) / 100,
          limit: profile ? BARRIER_FREE.hallway : PASSAGE_MIN,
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

/** Rooms people sleep in: they and the hallways out of them need a smoke alarm. */
const SLEEPING: ReadonlySet<string> = new Set(["bedroom", "children"]);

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
 * least one; installed and kept to DIN 14676-1. A smoke alarm drawn in the
 * plan or an alarm device in the room counts.
 */
function missingSmokeAlarms(house: House, floorId: string, rooms: readonly Room[]): PlanHint[] {
  const has = new Set<string>();
  for (const f of house.apartment.furniture ?? []) if (isSmokeAlarm(f)) has.add(f.roomId);
  for (const d of house.household.devices) if (d.kind === "alarm") has.add(d.roomId);
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const passages = (house.apartment.openings ?? []).filter(
    (o) => o.floorId === floorId && o.kind !== "window",
  );
  const need: Room[] = rooms.filter((r) => r.use && SLEEPING.has(r.use));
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
 * Profile "outlets" (#755): rooms with fewer sockets than RAL-RG 678 asks for
 * at one star. Only once sockets are drawn somewhere, so a plan without any
 * electrics yet says nothing.
 */
function fewSockets(house: House, profiles: readonly PlanProfile[]): PlanHint[] {
  if (!profiles.includes("outlets")) return [];
  const report = houseReport(house);
  if (report.outlets.sockets === 0) return [];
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
      ...narrowHallways(house, floor.id, rooms, profiles),
      ...narrowDoors(house, floor.id, profiles),
      ...unsupported(house, floor.id, rooms),
      ...missingSmokeAlarms(house, floor.id, rooms),
    );
  }
  hints.push(...fewSockets(house, profiles));
  return hints;
}
