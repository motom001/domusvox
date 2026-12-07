/**
 * What a tenant may share with the landlord about mould (#486): a weekly
 * summary per flat, only if the tenant switches it on. Knowledge flows from
 * landlord to tenant (wall build-up, cold walls, year of construction travel
 * with the flat file); data flows back only as this summary.
 *
 * The privacy check (chapter 21) cut the summary down to what the landlord
 * needs to look after the building, and to things that already belong to
 * him: a room of the flat, the outside wall by its compass side, and on how
 * many days of a week mould was likely there. Nothing of the household leaves:
 * no humidity or temperature values, no times of day, no opening times, no
 * devices, no furniture (where the bed stands is the household's), no
 * "watch the humidity" days (they follow showers, cooking and laundry), no
 * room names typed by the tenant. Weeks without risk send nothing, so a
 * quiet week does not tell anyone that the flat was empty.
 *
 * Everything a summary can hold is on the positive list below, so a new field
 * cannot slip in unnoticed; `summaryProblems` checks it before it leaves.
 */
import type { House, Point } from "./model.ts";
import type { MouldSpot, RoomMould } from "./mould.ts";
import { COMPASS, compassOf, type Compass } from "./site.ts";
import { WHOLE_HOUSE_ZONE, zonesOf, zonesOfRoom } from "./zones.ts";

/** The only things a summary may contain (#486). */
export const SHARED_CONTENTS = ["room", "wall", "riskDays", "days"] as const;
export type SharedContent = (typeof SHARED_CONTENTS)[number];

/** Days of risk are kept this long, and not a day longer. */
export const KEEP_DAYS = 7;

/** One day on which mould was likely at one outside wall, kept on the tenant's side only. */
export interface MouldDay {
  /** YYYY-MM-DD */
  readonly day: string;
  readonly roomId: string;
  /** The side of the house the wall faces. */
  readonly wall: Compass;
}

/** A line of the summary: a room, a wall, a count. */
export interface SummaryLine {
  readonly room: string;
  readonly wall: Compass;
  readonly riskDays: number;
  readonly days: number;
}

/** The flat a summary is about: its zone id and its rooms. */
export interface SharedFlat {
  readonly id: string;
  readonly roomIds: readonly string[];
}

/**
 * The flat a room belongs to, for sharing. A house without flats and shared
 * parts is one flat. A room in a shared part (stairwell, cellar) or in no
 * flat has none: what is shared is the landlord's own, not the tenant's.
 */
export function flatOfRoom(house: House, roomId: string): SharedFlat | undefined {
  const partitions = zonesOf(house).filter((z) => z.kind === "flat" || z.kind === "shared");
  if (partitions.length === 0) {
    return house.apartment.rooms.some((r) => r.id === roomId)
      ? { id: WHOLE_HOUSE_ZONE, roomIds: house.apartment.rooms.map((r) => r.id) }
      : undefined;
  }
  const flat = zonesOfRoom(house, roomId).find((z) => z.kind === "flat");
  return flat ? { id: flat.id, roomIds: flat.roomIds } : undefined;
}

const DAY = 86_400_000;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY;

/**
 * The compass side an outside wall of a room faces: from the middle of the
 * room out through the wall. The plan is north-up, y grows to the south.
 */
export function wallFacing(
  house: House,
  roomId: string,
  side: Pick<MouldSpot["side"], "start" | "end">,
): Compass {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  const centre: Point = room
    ? { x: room.area.x + room.area.width / 2, y: room.area.y + room.area.depth / 2 }
    : side.start;
  const mid = { x: (side.start.x + side.end.x) / 2, y: (side.start.y + side.end.y) / 2 };
  let normal = { x: -(side.end.y - side.start.y), y: side.end.x - side.start.x };
  if (normal.x * (mid.x - centre.x) + normal.y * (mid.y - centre.y) < 0) {
    normal = { x: -normal.x, y: -normal.y };
  }
  return compassOf((Math.atan2(normal.x, -normal.y) * 180) / Math.PI);
}

/**
 * Notes today's risk spots, one entry per room and wall, and forgets every day
 * older than a week. Only "mould risk" is kept; "watch the humidity" is advice
 * for the tenant and stays out. The view calls it whenever the estimate changes.
 */
export function noteDay(
  house: House,
  days: readonly MouldDay[],
  results: readonly RoomMould[],
  day: string,
): MouldDay[] {
  const today = dayNumber(day);
  const next = new Map<string, MouldDay>();
  for (const d of days) {
    const age = today - dayNumber(d.day);
    if (age >= 0 && age < KEEP_DAYS) next.set(`${d.day}|${d.roomId}|${d.wall}`, d);
  }
  for (const result of results) {
    for (const spot of result.spots) {
      if (spot.level !== "risk") continue;
      const wall = wallFacing(house, result.roomId, spot.side);
      next.set(`${day}|${result.roomId}|${wall}`, { day, roomId: result.roomId, wall });
    }
  }
  return [...next.values()];
}

/**
 * The weekly summary of one flat: only rooms the flat holds, only the seven
 * days up to and including `lastDay`, only walls with at least one day of risk.
 */
export function weeklySummary(
  days: readonly MouldDay[],
  roomIds: readonly string[],
  lastDay: string,
): SummaryLine[] {
  const end = dayNumber(lastDay);
  const rooms = new Set(roomIds);
  const counts = new Map<string, { room: string; wall: Compass; days: Set<string> }>();
  for (const d of days) {
    const age = end - dayNumber(d.day);
    if (!rooms.has(d.roomId) || age < 0 || age >= KEEP_DAYS) continue;
    const key = `${d.roomId}|${d.wall}`;
    const line = counts.get(key) ?? { room: d.roomId, wall: d.wall, days: new Set<string>() };
    line.days.add(d.day);
    counts.set(key, line);
  }
  const order = (room: string) => roomIds.indexOf(room);
  return [...counts.values()]
    .map((l) => ({ room: l.room, wall: l.wall, riskDays: l.days.size, days: KEEP_DAYS }))
    .sort(
      (a, b) =>
        b.riskDays - a.riskDays ||
        order(a.room) - order(b.room) ||
        COMPASS.indexOf(a.wall) - COMPASS.indexOf(b.wall),
    );
}

/**
 * Checks a summary against the positive list before it leaves the house:
 * every line has exactly the shared fields, rooms belong to the flat, walls
 * are compass sides and counts are one to seven days of a week. Returns the
 * problems; empty means it may go.
 */
export function summaryProblems(lines: readonly unknown[], roomIds: readonly string[]): string[] {
  const problems: string[] = [];
  const allowed = new Set<string>(SHARED_CONTENTS);
  const rooms = new Set(roomIds);
  const walls = new Set<string>(COMPASS);
  lines.forEach((line, i) => {
    if (typeof line !== "object" || line === null) {
      problems.push(`line ${String(i)} is not a summary line`);
      return;
    }
    const record = line as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (!allowed.has(key)) problems.push(`line ${String(i)} holds ${key}, which is not shared`);
    }
    if (typeof record.room !== "string" || !rooms.has(record.room)) {
      problems.push(`line ${String(i)} names a room outside the flat`);
    }
    if (typeof record.wall !== "string" || !walls.has(record.wall)) {
      problems.push(`line ${String(i)} names no compass side`);
    }
    const n = record.riskDays;
    if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > KEEP_DAYS) {
      problems.push(`line ${String(i)}.riskDays must be 1 to 7 days`);
    }
    if (record.days !== KEEP_DAYS) problems.push(`line ${String(i)}.days must be 7`);
  });
  return problems;
}
