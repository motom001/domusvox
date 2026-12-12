/**
 * Checking the floor plan on request (#752): the hints of the plan rules
 * (D57) and of the outside of the house (#63) in one list, and the ones the
 * person accepted as meant.
 *
 * An accepted finding stays quiet only while its place stays as it was: each
 * finding carries a fingerprint of the rooms and openings it is about, and a
 * change there brings it back.
 */
import { roomOutline, type AcceptedFinding, type House } from "./model.ts";
import { checkPlausibility, type Finding } from "./plausibility.ts";
import { houseReport } from "./house-report.ts";
import { houseRegion, SMOKE_ALARM_USES, smokeAlarmRule } from "./building-code.ts";
import {
  heatingKnown,
  planHints,
  type HintLevel,
  type PlanHint,
  type PlanProfile,
} from "./plan-rules.ts";

export interface PlanCheck {
  /** Stable name of the finding: what it is and where, the same on every check. */
  readonly key: string;
  readonly code: Finding["code"] | PlanHint["code"];
  readonly level: HintLevel;
  readonly floorId: string;
  /** The rooms and openings the finding is about, the first one being the place to show. */
  readonly ids: readonly string[];
  /** Fingerprint of the place: changes when those rooms or openings change. */
  readonly at: string;
  /** The finding about the outside of the house, with its numbers. */
  readonly finding?: Finding;
  /** The plan rule's hint, with its numbers. */
  readonly hint?: PlanHint;
}

export interface CheckOptions {
  /** Only this floor; every floor when missing. */
  readonly floorId?: string;
  readonly profiles?: readonly PlanProfile[];
}

export interface CheckResult {
  /** Findings still to look at, errors first. */
  readonly open: readonly PlanCheck[];
  /** Findings accepted as meant whose place has not changed since. */
  readonly accepted: readonly PlanCheck[];
}

const ORDER: Record<HintLevel, number> = { error: 0, unusual: 1, profile: 2 };

/** A short, stable hash (FNV-1a, 32 bit) as hex. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

const cm = (n: number) => Math.round(n * 100);

/** What a room or opening looks like on the plan, to the centimetre. */
function shape(house: House, id: string): string {
  const room = house.apartment.rooms.find((r) => r.id === id);
  if (room)
    return `r:${roomOutline(room)
      .map((p) => `${cm(p.x)},${cm(p.y)}`)
      .join(";")}`;
  const opening = (house.apartment.openings ?? []).find((o) => o.id === id);
  if (opening)
    return `o:${opening.kind}:${cm(opening.start.x)},${cm(opening.start.y)};${cm(opening.end.x)},${cm(opening.end.y)}:${opening.roomIds.join(",")}`;
  const item = (house.apartment.furniture ?? []).find((f) => f.id === id);
  if (item) return `f:${JSON.stringify(item)}`;
  const route = (house.routes ?? []).find((r) => r.id === id);
  if (route)
    return `l:${cm(route.height)}:${route.run ?? ""}:${route.points.map((p) => `${cm(p.x)},${cm(p.y)}`).join(";")}`;
  const wall = (house.apartment.walls ?? []).find((w) => w.id === id);
  if (wall)
    return `w:${cm(wall.start.x)},${cm(wall.start.y)};${cm(wall.end.x)},${cm(wall.end.y)}:${cm(wall.thickness ?? 0)}`;
  return `?:${id}`;
}

/** Fingerprint of the place: the things named, or every room on the floor for a finding about a whole floor. */
function fingerprint(house: House, floorId: string, ids: readonly string[], extra: string): string {
  const parts =
    ids.length > 0
      ? ids.map((id) => shape(house, id))
      : house.apartment.rooms.filter((r) => r.floorId === floorId).map((r) => shape(house, r.id));
  return hash(`${parts.join("|")}|${extra}`);
}

function fromFinding(house: House, f: Finding): PlanCheck {
  const ids = f.roomId ? [f.roomId] : [];
  return {
    key: [f.code, f.floorId, f.roomId ?? f.facing ?? ""].join(":"),
    code: f.code,
    level: "unusual",
    floorId: f.floorId,
    ids,
    at: fingerprint(house, f.floorId, ids, `${String(f.rooms)}/${String(f.house)}`),
    finding: f,
  };
}

function fromHint(house: House, h: PlanHint): PlanCheck {
  return {
    key: [h.code, h.floorId, ...h.ids, h.profile ?? ""].join(":"),
    code: h.code,
    level: h.level,
    floorId: h.floorId,
    ids: h.ids,
    at: fingerprint(house, h.floorId, h.ids, String(h.value ?? "")),
    hint: h,
  };
}

/** Every finding of the plan, on one floor or all, errors first, then by floor from the top. */
export function planChecks(house: House, options: CheckOptions = {}): PlanCheck[] {
  const level = new Map(house.building.floors.map((f) => [f.id, f.level]));
  const all = [
    ...planHints(house, { profiles: options.profiles ?? [] }).map((h) => fromHint(house, h)),
    ...checkPlausibility(house).map((f) => fromFinding(house, f)),
  ];
  return all
    .filter((c) => options.floorId === undefined || c.floorId === options.floorId)
    .sort(
      (a, b) =>
        ORDER[a.level] - ORDER[b.level] ||
        (level.get(b.floorId) ?? 0) - (level.get(a.floorId) ?? 0),
    );
}

/** The findings split into the ones to look at and the ones accepted as meant. */
export function checkResult(house: House, options: CheckOptions = {}): CheckResult {
  const accepted = new Map((house.acceptedFindings ?? []).map((a) => [a.key, a.at]));
  const open: PlanCheck[] = [];
  const quiet: PlanCheck[] = [];
  for (const check of planChecks(house, options)) {
    (accepted.get(check.key) === check.at ? quiet : open).push(check);
  }
  return { open, accepted: quiet };
}

/** The house with this finding accepted as meant, on the given day (ISO 8601). */
export function acceptFinding(house: House, check: PlanCheck, on: string): House {
  const entry: AcceptedFinding = { key: check.key, at: check.at, on };
  return {
    ...house,
    acceptedFindings: [...(house.acceptedFindings ?? []).filter((a) => a.key !== check.key), entry],
  };
}

/** The house with this finding to be checked again. */
export function reopenFinding(house: House, key: string): House {
  const rest = (house.acceptedFindings ?? []).filter((a) => a.key !== key);
  if (rest.length > 0) return { ...house, acceptedFindings: rest };
  const without: { -readonly [K in keyof House]?: House[K] } = { ...house };
  delete without.acceptedFindings;
  return without as House;
}

/** Side of a smoke alarm drawn in the plan, in metres, and its height. */
const SMOKE_ALARM_SIZE = 0.15;
const SMOKE_ALARM_HEIGHT = 0.05;

/**
 * The house with a smoke alarm in the middle of this room (#758), drawn as
 * the plan symbol openPlan3D also uses; unchanged if the room is not there.
 */
export function addSmokeAlarm(house: House, roomId: string): House {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  if (!room) return house;
  const furniture = house.apartment.furniture ?? [];
  const taken = new Set(furniture.map((f) => f.id));
  let id = `smoke-alarm-${roomId}`;
  for (let n = 2; taken.has(id); n++) id = `smoke-alarm-${roomId}-${String(n)}`;
  const cx = room.area.x + room.area.width / 2;
  const cy = room.area.y + room.area.depth / 2;
  const h = SMOKE_ALARM_SIZE / 2;
  return {
    ...house,
    apartment: {
      ...house.apartment,
      furniture: [
        ...furniture,
        {
          id,
          roomId,
          category: "smokeAlarm",
          element: "electrical:smoke_alarm",
          footprint: [
            { x: cx - h, y: cy - h },
            { x: cx + h, y: cy - h },
            { x: cx + h, y: cy + h },
            { x: cx - h, y: cy + h },
          ],
          height: SMOKE_ALARM_HEIGHT,
        },
      ],
    },
  };
}

/** What the plan check looked at (#780), so an empty result says what was checked. */
export interface CheckScope {
  readonly rooms: number;
  /** Doors, windows and passages. */
  readonly openings: number;
  readonly hallways: number;
  /** Rooms that need a smoke alarm in the house's state (where someone sleeps, mostly), hallways aside. */
  readonly sleeping: number;
  /** Rooms the socket profile counted against RAL-RG 678; only with that profile on. */
  readonly sockets?: number;
  /** Sockets drawn in the rooms checked. */
  readonly socketsDrawn: number;
  /** Rooms the heating check looked at (#788); missing while the house knows no heating yet. */
  readonly heated?: number;
  /** Cables and pipes drawn (#786): each held by a wall, a ceiling or a floor. */
  readonly lines: number;
  /** Rooms without a room type: the smoke alarm and socket checks cannot judge them. */
  readonly untyped: readonly string[];
}

/** What the plan check covers on one floor or all, with the profiles given. */
export function checkScope(house: House, options: CheckOptions = {}): CheckScope {
  const on = (floorId: string) => options.floorId === undefined || floorId === options.floorId;
  const rooms = house.apartment.rooms.filter((r) => on(r.floorId));
  const report = houseReport(house);
  const counted = report.floors.flatMap((f) => f.rooms).filter((r) => on(r.floorId));
  return {
    rooms: rooms.length,
    openings: (house.apartment.openings ?? []).filter((o) => on(o.floorId)).length,
    hallways: rooms.filter((r) => r.use === "hallway").length,
    sleeping: rooms.filter(
      (r) => r.use !== undefined && SMOKE_ALARM_USES[smokeAlarmRule(houseRegion(house))].has(r.use),
    ).length,
    ...(options.profiles?.includes("outlets")
      ? { sockets: counted.filter((r) => r.socketsWanted !== undefined).length }
      : {}),
    socketsDrawn: counted.reduce((sum, r) => sum + r.sockets, 0),
    ...(heatingKnown(house) ? { heated: rooms.length } : {}),
    lines: (house.routes ?? []).filter((r) => on(r.floorId)).length,
    untyped: rooms.filter((r) => r.use === undefined).map((r) => r.id),
  };
}
