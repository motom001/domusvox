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
  CHARACTERISTICS,
  CIRCUIT_USES,
  INSTALLATIONS,
  PROTECTIVE_KINDS,
  RCD_TYPES,
  RESIDUAL_KINDS,
  cableText,
  circuitsFeeding,
  electricalOf,
  firstFreeSlot,
  moduleLabel,
  newElectricalId,
  putBoard,
  putCircuit,
  putModule,
  upstreamOf,
  usualWidth,
  type BoardModule,
  type Cable,
  type Circuit,
  type ModuleKind,
} from "./electrical.ts";
import { findRooms } from "./assistant.ts";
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

/** What an AI may put into a fuse box: protective devices only. */
export const SUGGESTED_PARTS = ["mcb", "rcd", "rcbo", "afdd", "fuse"] as const;
export type SuggestedPart = (typeof SUGGESTED_PARTS)[number];

/** A suggestion's outcome: the new house, or words and choices to ask back with. */
export type ElectricalSuggestion<T> =
  | {
      readonly ok: true;
      readonly house: House;
      readonly made: T;
      readonly notes: readonly string[];
    }
  | { readonly ok: false; readonly problem: string; readonly choices?: readonly string[] };

const fold = (text: string) => text.toLowerCase().replace(/\s+/gu, "");

/** A part of the fuse box by its label on the sticker (F3, 1.2 …), its name or id. */
function findModule(
  house: House,
  words: string,
  language: string,
): { module?: BoardModule | undefined; choices: string[] } {
  const all = electricalOf(house).modules.filter((m) => m.kind !== "blank");
  const wanted = fold(words);
  const hits = all.filter(
    (m) =>
      m.id === words ||
      fold(moduleLabel(house, m)) === wanted ||
      (m.name !== undefined && fold(localize(m.name, language)) === wanted),
  );
  const choices = all.map((m) => {
    const label = moduleLabel(house, m);
    const name = m.name ? ` ${localize(m.name, language)}` : "";
    return `${label || m.id}: ${m.kind}${m.ratedCurrent ? ` ${String(m.ratedCurrent)} A` : ""}${name}`;
  });
  return hits.length === 1 ? { module: hits[0], choices } : { choices };
}

/** A circuit by id or name. */
function findCircuit(house: House, words: string, language: string): Circuit[] {
  const all = electricalOf(house).circuits;
  const byId = all.find((c) => c.id === words);
  if (byId) return [byId];
  const wanted = fold(words);
  return all.filter((c) => fold(localize(c.name, language)) === wanted);
}

/** A thing a circuit can feed: a socket, switch, light or other piece, a device, or a whole room. */
function findFeed(house: House, words: string): { id?: string; choices: string[] } {
  if ((house.apartment.furniture ?? []).some((f) => f.id === words))
    return { id: words, choices: [] };
  if (house.household.devices.some((d) => d.id === words)) return { id: words, choices: [] };
  const rooms = findRooms(house, words);
  if (rooms.length === 1 && rooms[0]) return { id: rooms[0].id, choices: [] };
  return {
    choices: (rooms.length > 1 ? rooms : house.apartment.rooms).map(
      (r) => `${r.id}: ${localize(r.name, "en")} (whole room); its parts by id from describe_room`,
    ),
  };
}

export interface PartRequest {
  readonly kind: SuggestedPart;
  /** The board's id or name; may be left out when there is one, or none yet. */
  readonly board?: string | undefined;
  readonly ratedAmperes?: number | undefined;
  readonly characteristic?: string | undefined;
  readonly poles?: number | undefined;
  readonly residualMilliamperes?: number | undefined;
  readonly rcdType?: string | undefined;
  /** The part in front of it (label, name or id), e.g. the RCD a breaker sits behind. */
  readonly behind?: string | undefined;
  /** The label on the sticker, when the person said one ("F7"). */
  readonly label?: string | undefined;
  readonly name?: string | undefined;
  /** Change this part (label, name or id) instead of adding one. */
  readonly replaces?: string | undefined;
  readonly language?: string | undefined;
}

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === "string" && (list as readonly string[]).includes(v);

/**
 * Puts a breaker, RCD, RCBO, AFDD or fuse into the fuse box, or changes one:
 * on the first free place of the board, behind the part named. A house
 * without a board gets one. DomusVox picks the place; the AI never does.
 */
export function suggestPart(
  house: House,
  request: PartRequest,
  random: () => number = Math.random,
): ElectricalSuggestion<{ readonly id: string; readonly label: string }> {
  const language = request.language ?? "en";
  const notes: string[] = [];
  if (!isOneOf(SUGGESTED_PARTS, request.kind)) {
    return { ok: false, problem: `Kind must be one of ${SUGGESTED_PARTS.join(", ")}` };
  }
  if (request.characteristic !== undefined && !isOneOf(CHARACTERISTICS, request.characteristic)) {
    return { ok: false, problem: `Curve must be one of ${CHARACTERISTICS.join(", ")}` };
  }
  if (request.rcdType !== undefined && !isOneOf(RCD_TYPES, request.rcdType)) {
    return { ok: false, problem: `RCD type must be one of ${RCD_TYPES.join(", ")}` };
  }
  const poles = request.poles;
  if (poles !== undefined && ![1, 2, 3, 4].includes(poles)) {
    return { ok: false, problem: "Poles must be 1, 2, 3 or 4" };
  }
  let old: BoardModule | undefined;
  if (request.replaces) {
    const found = findModule(house, request.replaces, language);
    if (!found.module) {
      return {
        ok: false,
        problem: `No part "${request.replaces}"; ask which one`,
        choices: found.choices,
      };
    }
    old = found.module;
  }
  let front: BoardModule | undefined;
  if (request.behind) {
    const found = findModule(house, request.behind, language);
    if (!found.module) {
      return {
        ok: false,
        problem: `No part "${request.behind}" to sit behind; ask which one`,
        choices: found.choices,
      };
    }
    front = found.module;
  }
  let next = house;
  const boards = electricalOf(next).boards;
  let boardId = old?.boardId;
  if (!boardId) {
    const wanted = request.board ? fold(request.board) : undefined;
    const fit = wanted
      ? boards.filter((b) => b.id === request.board || fold(localize(b.name, language)) === wanted)
      : boards;
    if (fit.length === 1 && fit[0]) boardId = fit[0].id;
    else if (boards.length === 0) {
      boardId = newElectricalId(next, "board", random);
      next = putBoard(next, {
        id: boardId,
        name: { en: "Fuse box", de: "Sicherungskasten" },
        rows: [{ modules: 12 }, { modules: 12 }, { modules: 12 }, { modules: 12 }],
        labels: { scheme: "continuous" },
      });
      notes.push("The house had no fuse box yet; DomusVox suggests one with four rows of 12.");
    } else {
      return {
        ok: false,
        problem: "Several boards; ask which one",
        choices: boards.map((b) => `${b.id}: ${localize(b.name, language)}`),
      };
    }
  }
  const kind: ModuleKind = request.kind;
  const width = usualWidth(kind, poles);
  const base: BoardModule = old ?? {
    id: newElectricalId(next, "module", random),
    boardId,
    row: 0,
    slot: 0,
    width,
    kind,
  };
  let place = { row: base.row, slot: base.slot };
  if (old?.width !== width) {
    const free = firstFreeSlot(next, boardId, width);
    if (!free) return { ok: false, problem: "The board has no free place left for it" };
    place = free;
  }
  const module: BoardModule = {
    ...base,
    kind,
    width,
    ...place,
    ...(request.ratedAmperes !== undefined && { ratedCurrent: request.ratedAmperes }),
    ...(request.characteristic !== undefined && {
      characteristic: request.characteristic,
    }),
    ...(poles !== undefined && { poles: poles as 1 | 2 | 3 | 4 }),
    ...(request.residualMilliamperes !== undefined && {
      residualCurrent: request.residualMilliamperes,
    }),
    ...(request.rcdType !== undefined && { rcdType: request.rcdType }),
    ...(front && { fedBy: front.id }),
    ...(request.label && { label: request.label }),
    ...(request.name && { name: { [language]: request.name } }),
  };
  if (RESIDUAL_KINDS.has(kind) && module.residualCurrent === undefined) {
    notes.push("No residual current given; most RCDs in a home trip at 30 mA. Ask the person.");
  }
  const placed = putModule(next, module);
  if (placed === next) return { ok: false, problem: "It does not fit on the board" };
  return {
    ok: true,
    house: placed,
    made: { id: module.id, label: moduleLabel(placed, module) },
    notes,
  };
}

export interface CircuitRequest {
  /** Change this circuit (id or name) instead of adding one. */
  readonly circuit?: string | undefined;
  readonly name?: string | undefined;
  /** The breaker (label on the sticker, name or id). */
  readonly breaker?: string | undefined;
  readonly cores?: number | undefined;
  /** mm² */
  readonly crossSection?: number | undefined;
  readonly installation?: string | undefined;
  readonly use?: string | undefined;
  readonly outdoor?: boolean | undefined;
  readonly loadWatts?: number | undefined;
  /** Replaces what it feeds: ids from describe_room, or room names for a whole room. */
  readonly feeds?: readonly string[] | undefined;
  readonly addFeeds?: readonly string[] | undefined;
  readonly removeFeeds?: readonly string[] | undefined;
  readonly language?: string | undefined;
}

/**
 * Adds a circuit or changes one: its breaker, cable and what it feeds
 * ("the bathroom sockets hang on F7"). Parts that already hang on another
 * circuit are named in the notes, since a socket usually has one.
 */
export function suggestCircuit(
  house: House,
  request: CircuitRequest,
  random: () => number = Math.random,
): ElectricalSuggestion<{ readonly id: string; readonly name: string }> {
  const language = request.language ?? "en";
  const notes: string[] = [];
  let old: Circuit | undefined;
  if (request.circuit) {
    const found = findCircuit(house, request.circuit, language);
    if (found.length !== 1) {
      return {
        ok: false,
        problem: found.length
          ? "Several circuits fit; ask which one"
          : `No circuit "${request.circuit}"`,
        choices: electricalOf(house).circuits.map((c) => `${c.id}: ${localize(c.name, language)}`),
      };
    }
    old = found[0];
  }
  if (!old && !request.name) return { ok: false, problem: "A new circuit needs a name" };
  let breaker: BoardModule | undefined;
  if (request.breaker) {
    const found = findModule(house, request.breaker, language);
    if (!found.module) {
      return {
        ok: false,
        problem: `No breaker "${request.breaker}"; ask which one, or suggest it first with suggest_part`,
        choices: found.choices,
      };
    }
    if (!PROTECTIVE_KINDS.has(found.module.kind) && found.module.kind !== "rcbo") {
      return {
        ok: false,
        problem: `${request.breaker} is a ${found.module.kind}, not a breaker or fuse`,
      };
    }
    breaker = found.module;
  }
  if (request.use !== undefined && !isOneOf(CIRCUIT_USES, request.use)) {
    return { ok: false, problem: `Use must be one of ${CIRCUIT_USES.join(", ")}` };
  }
  if (request.installation !== undefined && !isOneOf(INSTALLATIONS, request.installation)) {
    return { ok: false, problem: `Installation must be one of ${INSTALLATIONS.join(", ")}` };
  }
  const resolve = (list: readonly string[] | undefined): string[] | ElectricalSuggestion<never> => {
    const ids: string[] = [];
    for (const words of list ?? []) {
      const found = findFeed(house, words);
      if (!found.id)
        return {
          ok: false,
          problem: `Nothing "${words}" to feed; ask which one`,
          choices: found.choices,
        };
      ids.push(found.id);
    }
    return ids;
  };
  const feeds = resolve(request.feeds);
  const add = resolve(request.addFeeds);
  const remove = resolve(request.removeFeeds);
  for (const r of [feeds, add, remove]) if (!Array.isArray(r)) return r;
  const set = new Set<string>(
    request.feeds !== undefined ? (feeds as string[]) : (old?.feeds ?? []),
  );
  for (const id of add as string[]) set.add(id);
  for (const id of remove as string[]) set.delete(id);
  const id = old?.id ?? newElectricalId(house, "circuit", random);
  const others = electricalOf(house).circuits.filter((c) => c.id !== id);
  for (const fed of set) {
    const also = others.filter((c) => c.feeds.includes(fed));
    if (also.length > 0 && !house.apartment.rooms.some((r) => r.id === fed)) {
      notes.push(
        `${fed} already hangs on ${also.map((c) => localize(c.name, language)).join(", ")}; take it off there with removeFeeds if it moved.`,
      );
    }
  }
  const cable: Cable | undefined =
    request.cores !== undefined && request.crossSection !== undefined
      ? {
          ...(old?.cable ?? {}),
          cores: request.cores,
          crossSection: request.crossSection,
          ...(request.installation !== undefined && {
            installation: request.installation,
          }),
        }
      : old?.cable;
  const protectedBy = breaker?.id ?? old?.protectedBy;
  const use = request.use ?? old?.use;
  const outdoor = request.outdoor ?? old?.outdoor;
  const load = request.loadWatts ?? old?.load;
  const circuit: Circuit = {
    ...(old ?? {}),
    id,
    name: request.name ? { [language]: request.name } : (old?.name ?? id),
    ...(protectedBy !== undefined && { protectedBy }),
    ...(cable && { cable }),
    ...(use !== undefined && { use: use }),
    ...(outdoor !== undefined && { outdoor }),
    ...(load !== undefined && { load }),
    feeds: [...set],
  };
  if (!circuit.protectedBy)
    notes.push("No breaker yet; the checks cannot judge it until it has one.");
  if (!circuit.cable)
    notes.push("No cable given; the checks assume nothing about it. Ask what is written on it.");
  const next = putCircuit(house, circuit);
  return { ok: true, house: next, made: { id, name: localize(circuit.name, language) }, notes };
}
