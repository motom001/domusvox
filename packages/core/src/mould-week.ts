/**
 * What a tenant may share with the landlord about mould (#486): a weekly
 * summary per flat, only if the tenant switches it on. Knowledge flows from
 * landlord to tenant (wall build-up, cold walls, year of construction travel
 * with the flat file); data flows back only as this summary.
 *
 * The summary holds counts of days per spot and nothing else: no humidity or
 * temperature values, no times of day, no opening times of windows and doors,
 * no devices. Everything it can hold is on the positive list below, so a new
 * field cannot slip in unnoticed.
 */
import type { House } from "./model.ts";
import type { MouldSpot, RoomMould } from "./mould.ts";

/** The only things a summary may contain (#486). */
export const SHARED_CONTENTS = ["room", "spot", "riskDays", "watchDays", "days"] as const;
export type SharedContent = (typeof SHARED_CONTENTS)[number];

/** One day's worst level per spot, kept on the tenant's server only. */
export interface MouldDay {
  /** YYYY-MM-DD */
  readonly day: string;
  readonly roomId: string;
  /** Stable name of the spot: "wall" or the furniture id it is behind. */
  readonly spot: string;
  readonly level: MouldSpot["level"];
}

/** A line of the summary: counts only. */
export interface SummaryLine {
  readonly room: string;
  readonly spot: string;
  readonly riskDays: number;
  readonly watchDays: number;
  readonly days: number;
}

/** The spot key of a mould spot: the furniture it is behind, or "wall". */
export function spotKey(spot: MouldSpot): string {
  return spot.furniture?.id ?? "wall";
}

/**
 * Notes the worst level of today per spot. The view calls it whenever the
 * estimate changes; a day keeps its worst level.
 */
export function noteDay(
  days: readonly MouldDay[],
  results: readonly RoomMould[],
  day: string,
): MouldDay[] {
  const next = new Map(days.map((d) => [`${d.day}|${d.roomId}|${d.spot}`, d]));
  for (const result of results) {
    for (const spot of result.spots) {
      const key = `${day}|${result.roomId}|${spotKey(spot)}`;
      const had = next.get(key);
      if (had?.level === "risk") continue;
      next.set(key, { day, roomId: result.roomId, spot: spotKey(spot), level: spot.level });
    }
  }
  return [...next.values()];
}

/**
 * The weekly summary of one flat: only rooms the flat holds, only the seven
 * days up to and including `lastDay`, only counts.
 */
export function weeklySummary(
  days: readonly MouldDay[],
  roomIds: readonly string[],
  lastDay: string,
): SummaryLine[] {
  const end = Date.parse(`${lastDay}T00:00:00Z`);
  const inWeek = (day: string) => {
    const at = Date.parse(`${day}T00:00:00Z`);
    return at <= end && at > end - 7 * 86_400_000;
  };
  const rooms = new Set(roomIds);
  const lines = new Map<string, { room: string; spot: string; risk: number; watch: number }>();
  for (const d of days) {
    if (!rooms.has(d.roomId) || !inWeek(d.day)) continue;
    const key = `${d.roomId}|${d.spot}`;
    const line = lines.get(key) ?? { room: d.roomId, spot: d.spot, risk: 0, watch: 0 };
    if (d.level === "risk") line.risk++;
    else line.watch++;
    lines.set(key, line);
  }
  return [...lines.values()]
    .map((l) => ({ room: l.room, spot: l.spot, riskDays: l.risk, watchDays: l.watch, days: 7 }))
    .sort((a, b) => b.riskDays - a.riskDays || b.watchDays - a.watchDays);
}

/**
 * Checks a summary against the positive list before it leaves the house:
 * every line has exactly the shared fields, counts are whole days of a week
 * and rooms belong to the flat. Returns the problems; empty means it may go.
 */
export function summaryProblems(
  house: House,
  lines: readonly unknown[],
  roomIds: readonly string[],
): string[] {
  const problems: string[] = [];
  const allowed = new Set<string>(SHARED_CONTENTS);
  const rooms = new Set(roomIds);
  const furniture = new Set((house.apartment.furniture ?? []).map((f) => f.id));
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
    if (record.spot !== "wall" && !furniture.has(String(record.spot))) {
      problems.push(`line ${String(i)} names an unknown spot`);
    }
    for (const key of ["riskDays", "watchDays"] as const) {
      const n = record[key];
      if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > 7) {
        problems.push(`line ${String(i)}.${key} must be whole days of a week`);
      }
    }
    if (record.days !== 7) problems.push(`line ${String(i)}.days must be 7`);
  });
  return problems;
}
