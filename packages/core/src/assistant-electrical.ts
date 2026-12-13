/**
 * The electrical installation in everyday words for an AI (#497, D68): which
 * breaker protects which socket, which RCD sits in front, which sockets,
 * switches and lights no circuit feeds yet. And the findings of the checks
 * the Workbench shows, so an AI that helps a person fill in the house knows
 * the same rules (plan, lines, fuse box) and hears when a suggestion breaks
 * one.
 *
 * The fuse box leaves only when the person shared it with that AI (a key's
 * "electrical" part). Never here: meter numbers, bus addresses, notes, photos.
 */
import {
  CHECK_GROUPS,
  electricalChecks,
  type CheckFinding,
  type CheckRule,
  type CheckSeverity,
} from "./electrical-checks.ts";
import {
  RESIDUAL_KINDS,
  cableText,
  circuitsFeeding,
  electricalOf,
  moduleLabel,
  upstreamOf,
  type BoardModule,
  type Circuit,
} from "./electrical.ts";
import { furnitureInRoom, localize, type Furniture, type House, type Room } from "./model.ts";
import { checkResult, type PlanCheck } from "./plan-check.ts";
import type { HintLevel, PlanProfile } from "./plan-rules.ts";
import { roomSides } from "./room-measures.ts";

const round = (n: number): number => Math.round(n * 100) / 100;

/** Parts of the electrical installation drawn in the plan: sockets, switches, lights. */
export function isElectricalItem(item: Pick<Furniture, "element">): boolean {
  return (
    item.element !== undefined &&
    (item.element.startsWith("electrical:") || item.element === "basis:ceiling_lamp")
  );
}

/** A part's place on a wall, as describe_room counts walls: number and metres from the left end. */
export interface WallPlace {
  readonly wall: number;
  readonly fromLeftMetres: number;
}

/** A piece in the room gets this far from a wall's line still counts as on that wall, in metres. */
const ON_WALL = 0.4;

/** The wall a piece stands at, seen from inside; undefined for a piece in the middle of the room. */
export function wallPlaceOf(house: House, room: Room, item: Furniture): WallPlace | undefined {
  const n = item.footprint.length;
  if (n === 0) return undefined;
  const centre = {
    x: item.footprint.reduce((s, p) => s + p.x, 0) / n,
    y: item.footprint.reduce((s, p) => s + p.y, 0) / n,
  };
  let best: { place: WallPlace; distance: number } | undefined;
  for (const side of roomSides(house, room.id)) {
    const rel = { x: centre.x - side.start.x, y: centre.y - side.start.y };
    const t = rel.x * side.dir.x + rel.y * side.dir.y;
    const distance = Math.abs(rel.x * side.out.x + rel.y * side.out.y);
    if (t < side.from - 0.05 || t > side.to + 0.05 || distance > ON_WALL) continue;
    // Facing the wall from inside, the right hand points to (-out.y, out.x) on the y-down plan.
    const leftIsStart = -side.out.y * side.dir.x + side.out.x * side.dir.y > 0;
    const fromLeft = leftIsStart ? t - side.from : side.to - t;
    if (!best || distance < best.distance) {
      best = {
        place: { wall: side.index + 1, fromLeftMetres: round(Math.max(0, fromLeft)) },
        distance,
      };
    }
  }
  return best?.place;
}

/** A circuit in short: its name and the label of its breaker. */
function circuitBrief(house: House, circuit: Circuit, language: string) {
  const breaker = electricalOf(house).modules.find((m) => m.id === circuit.protectedBy);
  return {
    id: circuit.id,
    name: localize(circuit.name, language),
    ...(breaker && { breaker: moduleLabel(house, breaker) || breaker.id }),
  };
}

/**
 * The sockets, switches and lights of a room, counted per kind along the walls
 * ("socket 2" is the second one, wall by wall, from the left), with the wall
 * they sit on. With `circuits`, also the circuits that feed each one.
 */
export function electricalInRoom(
  house: House,
  room: Room,
  nameOf: (item: Furniture) => string,
  options: { readonly circuits?: boolean; readonly language?: string } = {},
) {
  const language = options.language ?? "en";
  const parts = furnitureInRoom(house, room.id)
    .filter(isElectricalItem)
    .map((item) => ({ item, place: wallPlaceOf(house, room, item) }))
    .sort(
      (a, b) =>
        (a.place?.wall ?? 99) - (b.place?.wall ?? 99) ||
        (a.place?.fromLeftMetres ?? 0) - (b.place?.fromLeftMetres ?? 0),
    );
  const counted = new Map<string, number>();
  return parts.map(({ item, place }) => {
    const kind = item.element ?? item.category;
    const number = (counted.get(kind) ?? 0) + 1;
    counted.set(kind, number);
    const circuits = options.circuits
      ? electricalOf(house)
          .circuits.filter((c) => c.feeds.includes(item.id))
          .map((c) => circuitBrief(house, c, language))
      : undefined;
    return {
      id: item.id,
      name: `${nameOf(item)} ${String(number)}`,
      element: kind,
      ...(place ?? {}),
      ...(item.elevation !== undefined && { aboveFloorMetres: round(item.elevation) }),
      ...(circuits && { circuits }),
    };
  });
}

/** A module as the AI sees it: no serial number, bus address, notes or photos. */
function moduleBrief(house: House, m: BoardModule, language: string) {
  const up = upstreamOf(house, m.id);
  const rcd = up.find((u) => RESIDUAL_KINDS.has(u.kind));
  return {
    id: m.id,
    label: moduleLabel(house, m),
    kind: m.kind,
    ...(m.name && { name: localize(m.name, language) }),
    ...(m.ratedCurrent !== undefined && { ratedAmperes: m.ratedCurrent }),
    ...(m.characteristic && { characteristic: m.characteristic }),
    ...(m.poles !== undefined && { poles: m.poles }),
    ...(m.residualCurrent !== undefined && { residualMilliamperes: m.residualCurrent }),
    ...(m.rcdType && { rcdType: m.rcdType }),
    ...(m.phase && { phase: m.phase }),
    ...(up[0] && { fedBy: moduleLabel(house, up[0]) || up[0].id }),
    ...(rcd && !RESIDUAL_KINDS.has(m.kind) && { behindRcd: moduleLabel(house, rcd) || rcd.id }),
  };
}

/**
 * The fuse box in words: boards with their parts, circuits with breaker, RCD,
 * cable and what they feed, and the sockets, switches and lights that no
 * circuit feeds yet (what is still to be filled in).
 */
export function describeFuseBox(house: House, language: string) {
  const e = electricalOf(house);
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  const furniture = new Map((house.apartment.furniture ?? []).map((f) => [f.id, f]));
  const devices = new Map(house.household.devices.map((d) => [d.id, d]));
  const roomName = (id: string | undefined) => {
    const r = id === undefined ? undefined : rooms.get(id);
    return r ? localize(r.name, language) : undefined;
  };
  const fed = (id: string) => {
    const room = rooms.get(id);
    if (room) return { id, room: localize(room.name, language), whole: true };
    const item = furniture.get(id);
    if (item) {
      return {
        id,
        what: item.name ?? item.element ?? item.category,
        ...(roomName(item.roomId) && { room: roomName(item.roomId) }),
      };
    }
    const device = devices.get(id);
    if (device) {
      return {
        id,
        what: localize(device.name, language),
        ...(roomName(device.roomId) && { room: roomName(device.roomId) }),
      };
    }
    return { id, missing: true };
  };
  const unfed = (house.apartment.furniture ?? []).filter(
    (f) => isElectricalItem(f) && circuitsFeeding(house, f.id).length === 0,
  );
  return {
    boards: e.boards.map((b) => ({
      id: b.id,
      name: localize(b.name, language),
      ...(roomName(b.roomId) && { room: roomName(b.roomId) }),
      ...(b.supply && { mainFuse: `${String(b.supply.phases)} × ${String(b.supply.mainFuse)} A` }),
      parts: e.modules
        .filter((m) => m.boardId === b.id && m.kind !== "blank")
        .sort((x, y) => x.row - y.row || x.slot - y.slot)
        .map((m) => moduleBrief(house, m, language)),
    })),
    circuits: e.circuits.map((c) => {
      const breaker = e.modules.find((m) => m.id === c.protectedBy);
      const rcd = breaker
        ? [breaker, ...upstreamOf(house, breaker.id)].find((m) => RESIDUAL_KINDS.has(m.kind))
        : undefined;
      return {
        ...circuitBrief(house, c, language),
        ...(rcd && {
          rcd: moduleLabel(house, rcd) || rcd.id,
          ...(rcd.residualCurrent !== undefined && { rcdMilliamperes: rcd.residualCurrent }),
        }),
        ...(c.cable && { cable: cableText(c.cable, language) }),
        ...(c.use && { use: c.use }),
        ...(c.outdoor && { outdoor: true }),
        ...(c.load !== undefined && { loadWatts: c.load }),
        feeds: c.feeds.map(fed),
      };
    }),
    notFedYet: unfed.map((f) => ({
      id: f.id,
      what: f.name ?? f.element ?? f.category,
      ...(roomName(f.roomId) && { room: roomName(f.roomId) }),
    })),
  };
}

/** What a check can look at. */
export const CHECK_TOPICS = ["plan", "electrical"] as const;
export type CheckTopic = (typeof CHECK_TOPICS)[number];

/** One finding for an AI: the rule, how bad, where, and the numbers. */
export interface AssistantFinding {
  readonly topic: CheckTopic;
  /** The rule's code, e.g. "route-over-opening" or "rcdBathroom". */
  readonly rule: string;
  readonly level: HintLevel | CheckSeverity;
  /** Stable name of the finding, the same on every check. */
  readonly key: string;
  /** The person accepted it as meant; it stays quiet until its place changes. */
  readonly accepted?: boolean;
  readonly floor?: string;
  /** Rooms, openings, lines, parts or circuits it is about, by id. */
  readonly ids: readonly string[];
  readonly rooms?: readonly string[];
  readonly profile?: PlanProfile;
  readonly values: Readonly<Record<string, number | string | boolean>>;
}

function fromPlanCheck(
  house: House,
  check: PlanCheck,
  accepted: boolean,
  language: string,
): AssistantFinding {
  const floor = house.building.floors.find((f) => f.id === check.floorId);
  const rooms = check.ids.flatMap((id) => {
    const r = house.apartment.rooms.find((x) => x.id === id);
    return r ? [localize(r.name, language)] : [];
  });
  const h = check.hint;
  const values: Record<string, number | string | boolean> = {};
  if (h?.value !== undefined) values.value = round(h.value);
  if (h?.limit !== undefined) values.limit = round(h.limit);
  if (h?.length !== undefined) values.length = round(h.length);
  if (h?.estimated !== undefined) values.estimated = h.estimated;
  return {
    topic: "plan",
    rule: check.code,
    level: check.level,
    key: check.key,
    ...(accepted && { accepted: true }),
    ...(floor && { floor: localize(floor.name, language) }),
    ids: check.ids,
    ...(rooms.length > 0 && { rooms }),
    ...(h?.profile && { profile: h.profile }),
    values,
  };
}

function fromElectrical(house: House, f: CheckFinding, language: string): AssistantFinding {
  const e = electricalOf(house);
  const label = (id: string) => {
    const m = e.modules.find((x) => x.id === id);
    return m ? moduleLabel(house, m) || m.id : id;
  };
  const values: Record<string, number | string> = {};
  for (const [k, v] of Object.entries(f.values)) {
    if (typeof v === "string" && k.endsWith("Id")) values[`${k.slice(0, -2)}Name`] = label(v);
    else values[k] = v;
  }
  const circuit = f.circuitId ? e.circuits.find((c) => c.id === f.circuitId) : undefined;
  if (f.moduleId) values.part = label(f.moduleId);
  if (circuit) values.circuit = localize(circuit.name, language);
  return {
    topic: "electrical",
    rule: f.rule,
    level: f.severity,
    key: [f.rule, f.moduleId ?? "", f.circuitId ?? ""].join(":"),
    ids: [f.moduleId, f.circuitId].filter((x): x is string => x !== undefined),
    values,
  };
}

/** The findings of the checks the Workbench shows, errors first; accepted ones marked. */
export function assistantChecks(
  house: House,
  options: {
    readonly topics?: readonly CheckTopic[];
    readonly language?: string;
    readonly profiles?: readonly PlanProfile[];
  } = {},
): AssistantFinding[] {
  const language = options.language ?? "en";
  const topics = options.topics ?? CHECK_TOPICS;
  const out: AssistantFinding[] = [];
  if (topics.includes("plan")) {
    const result = checkResult(house, { profiles: options.profiles ?? [] });
    out.push(...result.open.map((c) => fromPlanCheck(house, c, false, language)));
    out.push(...result.accepted.map((c) => fromPlanCheck(house, c, true, language)));
  }
  if (topics.includes("electrical")) {
    out.push(...electricalChecks(house).findings.map((f) => fromElectrical(house, f, language)));
  }
  return out;
}

/**
 * The findings in `after` that `before` does not have: what a suggestion
 * brings in. Accepted findings stay out.
 */
export function newFindings(
  before: readonly AssistantFinding[],
  after: readonly AssistantFinding[],
): AssistantFinding[] {
  const had = new Set(before.map((f) => f.key));
  return after.filter((f) => !f.accepted && !had.has(f.key));
}

/** The electrical rules by group, in the order the Workbench explains them. */
export const ELECTRICAL_RULE_GROUPS: readonly {
  readonly id: string;
  readonly rules: readonly CheckRule[];
}[] = CHECK_GROUPS;
