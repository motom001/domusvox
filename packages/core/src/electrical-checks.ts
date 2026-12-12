/**
 * Automatic checks of the fuse box against basic German wiring rules
 * (DIN VDE 0100 and DIN VDE 0298-4, DIN 18015-1, VDE-AR-N 4100). Each rule
 * is simplified to what the entered data can tell: copper, PVC cable at
 * 30 °C, 230/400 V. A finding is a question for a qualified electrician; the
 * checks never replace a design, a measurement or an inspection.
 *
 * Nothing is guessed: a rule whose data is missing stays silent, except where
 * it says what it assumed (cable laid in the wall when nobody said how).
 */
import { cableAdvice } from "./cable-loss.ts";
import {
  RESIDUAL_KINDS,
  electricalOf,
  upstreamOf,
  type BoardModule,
  type Characteristic,
  type Circuit,
  type CircuitUse,
  type DistributionBoard,
  type Installation,
} from "./electrical.ts";
import type { House } from "./model.ts";

export type CheckSeverity = "error" | "warning" | "hint";

/** The rules, in the order of the groups they are explained in. */
export const CHECK_RULES = [
  "noProtection",
  "cableCapacity",
  "disconnection",
  "voltageDrop",
  "circuitLoad",
  "selectivity",
  "rcdBackup",
  "rcdCascade",
  "rcdRequired",
  "rcdBathroom",
  "singleRcd",
  "rcdTypeAC",
  "rcdTypeBBehindA",
  "wallboxRcd",
  "wallboxOwnRcd",
  "inverterRcd",
  "supplyLoad",
  "unbalance",
  "wallboxRegister",
  "afdd",
  "surge",
  "feedsNothing",
] as const;
export type CheckRule = (typeof CHECK_RULES)[number];

/** The groups of "What is checked and how", each with its rules. */
export const CHECK_GROUPS: readonly {
  readonly id: string;
  readonly rules: readonly CheckRule[];
}[] = [
  { id: "cable", rules: ["noProtection", "cableCapacity", "disconnection", "voltageDrop"] },
  { id: "load", rules: ["circuitLoad"] },
  { id: "selectivity", rules: ["selectivity", "rcdBackup", "rcdCascade"] },
  { id: "rcd", rules: ["rcdRequired", "singleRcd"] },
  { id: "wet", rules: ["rcdBathroom"] },
  {
    id: "rcdType",
    rules: ["rcdTypeAC", "rcdTypeBBehindA", "wallboxRcd", "wallboxOwnRcd", "inverterRcd"],
  },
  { id: "supply", rules: ["supplyLoad", "unbalance", "wallboxRegister"] },
  { id: "advice", rules: ["afdd", "surge", "feedsNothing"] },
];

export interface CheckFinding {
  readonly rule: CheckRule;
  readonly severity: CheckSeverity;
  /** The part on the rail it is about, if any (for the label chip). */
  readonly moduleId?: string;
  readonly circuitId?: string;
  /** Numbers and words for the text, e.g. { rated: 16, limit: 13.5 }. */
  readonly values: Readonly<Record<string, number | string>>;
}

export interface CircuitLoad {
  readonly circuit: Circuit;
  readonly breaker?: BoardModule;
  readonly phases: 1 | 3;
  /** Amperes in each phase at the entered load. */
  readonly current: number;
  readonly rated: number;
}

export interface ElectricalChecks {
  readonly findings: readonly CheckFinding[];
  /** Rules that looked at something and found nothing, with how many parts they looked at. */
  readonly passed: readonly { readonly rule: CheckRule; readonly count: number }[];
  /** Circuits with a load and a rated breaker, highest share first. */
  readonly loads: readonly CircuitLoad[];
  /** Sum of all entered loads in watts. */
  readonly totalLoad: number;
  /** The same with the usual share running at once (diversity). */
  readonly estimatedLoad: number;
  /** What the house connection delivers in watts, if it is entered. */
  readonly supplyPower?: number;
  readonly supply?: NonNullable<DistributionBoard["supply"]>;
}

/** Phase to neutral and between phases, volts. */
const U0 = 230;
const U = 400;
/** Copper's resistivity when warm after a fault, Ω·mm²/m (1.25 × at 20 °C). */
const RHO_WARM = 0.0225;

/**
 * Current-carrying capacity in ampere of PVC-insulated copper cable at 30 °C
 * after DIN VDE 0298-4 table 3 (IEC 60364-5-52): installation method → cross
 * section → [two loaded cores (single-phase), three loaded cores (three-phase)].
 */
const CAPACITY: Record<Installation, Readonly<Record<number, readonly [number, number]>>> = {
  A1: { 1.5: [15.5, 13.5], 2.5: [19.5, 18], 4: [26, 24], 6: [34, 31], 10: [46, 42], 16: [61, 56] },
  B2: { 1.5: [16.5, 15], 2.5: [23, 20], 4: [30, 27], 6: [38, 34], 10: [52, 46], 16: [69, 62] },
  C: { 1.5: [19.5, 17.5], 2.5: [27, 24], 4: [36, 32], 6: [46, 41], 10: [63, 57], 16: [85, 76] },
  E: { 1.5: [22, 18.5], 2.5: [30, 25], 4: [40, 34], 6: [51, 43], 10: [70, 60], 16: [94, 80] },
};

/** The capacity of a cable, or undefined for a cross-section not in the table. */
export function cableCapacity(
  crossSection: number,
  phases: 1 | 3,
  installation: Installation = "C",
): number | undefined {
  return CAPACITY[installation][crossSection]?.[phases === 3 ? 1 : 0];
}

/** Multiple of the rated current that trips a breaker magnetically (upper limit of its curve). */
const TRIP: Record<Characteristic, number> = { B: 5, C: 10, D: 20, K: 14, Z: 3 };

/**
 * The longest cable at which a short circuit to the protective conductor
 * still trips the breaker in time (DIN VDE 0100-410, simplified): 80 % of
 * the voltage left for the cable, protective conductor as thick as the line.
 */
export function maxLength(
  crossSection: number,
  rated: number,
  characteristic: Characteristic,
): number {
  return (0.8 * U0 * crossSection) / (RHO_WARM * 2 * TRIP[characteristic] * rated);
}

/**
 * The share of a circuit's load that usually runs at the same time as the
 * rest (rough values from experience, not a standard).
 */
const DIVERSITY: Record<CircuitUse | "unknown", number> = {
  sockets: 0.3,
  lights: 0.7,
  cooker: 0.5,
  water_heater: 0.5,
  heat_pump: 1,
  wallbox: 1,
  pv_inverter: 0,
  battery: 0,
  other: 0.5,
  unknown: 0.5,
};

/** Fixed appliances a layperson does not plug in; the RCD duty for sockets and lights does not cover them. */
const FIXED: ReadonlySet<CircuitUse> = new Set([
  "cooker",
  "water_heater",
  "heat_pump",
  "wallbox",
  "pv_inverter",
  "battery",
]);
/** Equipment with a frequency converter or inverter, which can make smooth DC fault currents. */
const INVERTER: ReadonlySet<CircuitUse> = new Set(["heat_pump", "pv_inverter", "battery"]);
/** Sources feed in rather than draw; they are no unbalanced load. */
const isSource = (use: CircuitUse | undefined) => use === "pv_inverter" || use === "battery";
/** Breakers that protect against overcurrent. */
const OVERCURRENT: ReadonlySet<BoardModule["kind"]> = new Set(["mcb", "rcbo", "fuse", "afdd"]);

/** Single-phase load above which the grid operator counts it as unbalanced (VDE-AR-N 4100). */
export const UNBALANCE_LIMIT = 4600;
/** A wallbox above this needs the grid operator's consent, not only a notice (NAV § 19). */
export const WALLBOX_CONSENT = 12000;

/** Single- or three-phase, from the breaker's poles or else the cable's cores. */
function phasesOf(circuit: Circuit, breaker: BoardModule | undefined): 1 | 3 {
  if (breaker?.poles !== undefined) return breaker.poles >= 3 ? 3 : 1;
  return (circuit.cable?.cores ?? 3) >= 5 ? 3 : 1;
}

const currentOf = (watts: number, phases: 1 | 3) =>
  phases === 3 ? watts / (Math.sqrt(3) * U) : watts / U0;

/** What the house connection delivers in watts. */
export function supplyPower(supply: NonNullable<DistributionBoard["supply"]>): number {
  return supply.phases === 3 ? Math.sqrt(3) * U * supply.mainFuse : U0 * supply.mainFuse;
}

const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;

/** Runs every check over the house's fuse boxes. */
export function electricalChecks(house: House): ElectricalChecks {
  const e = electricalOf(house);
  const findings: CheckFinding[] = [];
  const add = (f: CheckFinding) => findings.push(f);
  /** How many parts each rule looked at, for the checks that passed. */
  const checked = new Map<CheckRule, number>();
  const tried = (rule: CheckRule) => checked.set(rule, (checked.get(rule) ?? 0) + 1);
  const byId = new Map(e.modules.map((m) => [m.id, m]));
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  const roomOfPart = (id: string): string | undefined =>
    rooms.has(id)
      ? id
      : (house.apartment.furniture?.find((f) => f.id === id)?.roomId ??
        house.household.devices.find((d) => d.id === id)?.roomId);
  const supplyBoard = e.boards.find((b) => b.supply && !b.fedBy);
  const supply = supplyBoard?.supply;
  /** The chain from a module upwards, itself first. */
  const chain = (m: BoardModule) => [m, ...upstreamOf(house, m.id)];
  /** The nearest overcurrent protection above a module, or the main fuse of the house. */
  const upstreamBreaker = (
    m: BoardModule,
  ): { rated: number; fuse: boolean; module?: BoardModule } | undefined => {
    const up = upstreamOf(house, m.id).find(
      (u) => OVERCURRENT.has(u.kind) && u.ratedCurrent !== undefined,
    );
    if (up?.ratedCurrent !== undefined)
      return { rated: up.ratedCurrent, fuse: up.kind === "fuse", module: up };
    // The first board's modules sit behind the main fuse of the house (a fuse, not a breaker).
    const top = [m, ...upstreamOf(house, m.id)].at(-1);
    const board = e.boards.find((b) => b.id === top?.boardId);
    if (board?.supply && !board.fedBy) return { rated: board.supply.mainFuse, fuse: true };
    return undefined;
  };

  // --- Modules: selectivity, RCD back-up, cascade and type ---
  for (const m of e.modules) {
    if (OVERCURRENT.has(m.kind) && m.ratedCurrent !== undefined) {
      const up = upstreamBreaker(m);
      if (up) {
        tried("selectivity");
        const values = {
          rated: m.ratedCurrent,
          upstream: up.rated,
          ...(up.module && { upstreamId: up.module.id }),
        };
        if (m.ratedCurrent > up.rated)
          add({ rule: "selectivity", severity: "error", moduleId: m.id, values });
        else if (m.ratedCurrent === up.rated)
          add({ rule: "selectivity", severity: "warning", moduleId: m.id, values });
        else if (up.fuse && up.rated / m.ratedCurrent < 1.6)
          add({ rule: "selectivity", severity: "hint", moduleId: m.id, values });
      }
    }
    if (m.kind === "rcd" && m.ratedCurrent !== undefined) {
      const up = upstreamBreaker(m);
      if (up) tried("rcdBackup");
      if (up && up.rated > m.ratedCurrent)
        add({
          rule: "rcdBackup",
          severity: "hint",
          moduleId: m.id,
          values: { rated: m.ratedCurrent, upstream: up.rated },
        });
    }
    if (RESIDUAL_KINDS.has(m.kind)) {
      const upRcd = upstreamOf(house, m.id).find((u) => RESIDUAL_KINDS.has(u.kind));
      if (upRcd) tried("rcdCascade");
      if (m.rcdType) tried("rcdTypeAC");
      if (upRcd && upRcd.selective !== true)
        add({
          rule: "rcdCascade",
          severity: "warning",
          moduleId: m.id,
          values: { upstreamId: upRcd.id },
        });
      if (m.rcdType === "AC")
        add({ rule: "rcdTypeAC", severity: "warning", moduleId: m.id, values: {} });
      if (m.rcdType === "B" && upRcd?.rcdType !== undefined && upRcd.rcdType !== "B")
        add({
          rule: "rcdTypeBBehindA",
          severity: "error",
          moduleId: m.id,
          values: { upstreamId: upRcd.id, upstreamType: upRcd.rcdType },
        });
    }
  }

  // --- Circuits ---
  const loads: CircuitLoad[] = [];
  let totalLoad = 0;
  let estimatedLoad = 0;
  let managedLoad = 0;
  const behindRcd = new Map<string, number>();
  for (const c of e.circuits) {
    const breaker = c.protectedBy ? byId.get(c.protectedBy) : undefined;
    const phases = phasesOf(c, breaker);
    const rated = breaker?.ratedCurrent;
    const ups = breaker ? chain(breaker) : [];
    const residual = ups.filter((u) => RESIDUAL_KINDS.has(u.kind));
    const nearestRcd = residual[0];
    if (nearestRcd) behindRcd.set(nearestRcd.id, (behindRcd.get(nearestRcd.id) ?? 0) + 1);
    const has30mA = residual.some(
      (u) => u.residualCurrent !== undefined && u.residualCurrent <= 30,
    );
    const anyRcd = residual.length > 0;
    const circuitId = c.id;
    const moduleId = breaker?.id;
    const at = { circuitId, ...(moduleId && { moduleId }) };
    const roomIds = new Set(c.feeds.flatMap((id) => roomOfPart(id) ?? []));
    const uses = [...roomIds].map((id) => rooms.get(id)?.use);

    tried("noProtection");
    if (!breaker) add({ rule: "noProtection", severity: "error", ...at, values: {} });
    if (c.feeds.length === 0 && !c.use)
      add({ rule: "feedsNothing", severity: "hint", ...at, values: {} });

    // Cable against breaker (DIN VDE 0100-430 with DIN VDE 0298-4).
    const cable = c.cable;
    if (cable && rated !== undefined && breaker) {
      const installation = cable.installation ?? "C";
      const capacity = cableCapacity(cable.crossSection, phases, installation);
      // A fuse (gG) trips at 1.6 × its rating instead of 1.45 ×, so the cable needs 10 % more.
      const limit =
        capacity === undefined
          ? undefined
          : breaker.kind === "fuse"
            ? capacity * (1.45 / 1.6)
            : capacity;
      if (limit !== undefined) tried("cableCapacity");
      if (limit !== undefined && rated > limit)
        add({
          rule: "cableCapacity",
          severity: "error",
          ...at,
          values: {
            rated,
            crossSection: cable.crossSection,
            limit: round(limit),
            installation,
            assumed: cable.installation ? 0 : 1,
          },
        });
      if (cable.length && breaker.characteristic) {
        const max = maxLength(cable.crossSection, rated, breaker.characteristic);
        tried("disconnection");
        if (cable.length > max)
          add({
            rule: "disconnection",
            severity: anyRcd ? "hint" : "warning",
            ...at,
            values: {
              length: cable.length,
              max: Math.floor(max),
              crossSection: cable.crossSection,
              rated,
              characteristic: breaker.characteristic,
            },
          });
      }
    }
    const advice = cableAdvice(cable, c.load);
    if (advice) tried("voltageDrop");
    if (advice && !advice.fine)
      add({
        rule: "voltageDrop",
        severity: "warning",
        ...at,
        values: {
          drop: round(advice.loss.dropPercent),
          ...(advice.better && { better: advice.better.crossSection }),
        },
      });

    // Load against the breaker.
    if (c.load) {
      totalLoad += c.load;
      // Wallboxes under one load management count as the largest of them (below).
      if (c.loadManaged && c.use === "wallbox") managedLoad = Math.max(managedLoad, c.load);
      else estimatedLoad += c.load * DIVERSITY[c.use ?? "unknown"];
      const current = currentOf(c.load, phases);
      if (rated !== undefined) {
        loads.push({ circuit: c, ...(breaker && { breaker }), phases, current, rated });
        const share = current / rated;
        tried("circuitLoad");
        if (share > 0.8)
          add({
            rule: "circuitLoad",
            severity: share > 1 ? "error" : "warning",
            ...at,
            values: { current: round(current), rated, percent: Math.round(share * 100) },
          });
      }
      if (phases === 1 && c.load > UNBALANCE_LIMIT && !isSource(c.use))
        add({ rule: "unbalance", severity: "warning", ...at, values: { load: c.load } });
    }

    // Residual current protection (DIN VDE 0100-410 411.3.3, -701, -722, -530).
    const bathroom = uses.includes("bathroom");
    if (breaker && bathroom) tried("rcdBathroom");
    else if (breaker && (c.outdoor || !c.use || !FIXED.has(c.use))) tried("rcdRequired");
    if (breaker && bathroom && !has30mA)
      add({ rule: "rcdBathroom", severity: "error", ...at, values: {} });
    else if (breaker && !has30mA && (c.outdoor || !c.use || !FIXED.has(c.use)))
      add({
        rule: "rcdRequired",
        severity: "error",
        ...at,
        values: { outdoor: c.outdoor ? 1 : 0, rcd: anyRcd ? 1 : 0 },
      });
    if (c.use === "wallbox") {
      tried("wallboxRcd");
      const fine = residual.some(
        (u) => u.rcdType === "B" || (u.rcdType === "A" && c.dcDetection6mA),
      );
      if (!fine)
        add({
          rule: "wallboxRcd",
          severity: "error",
          ...at,
          values: { type: nearestRcd?.rcdType ?? "" },
        });
      if (!c.gridNotified)
        add({
          rule: "wallboxRegister",
          severity: "hint",
          ...at,
          values: { load: c.load ?? 0, consent: (c.load ?? 0) > WALLBOX_CONSENT ? 1 : 0 },
        });
    }
    if (
      c.use &&
      INVERTER.has(c.use) &&
      nearestRcd &&
      (nearestRcd.rcdType === "AC" || nearestRcd.rcdType === "A")
    )
      add({
        rule: "inverterRcd",
        severity: "hint",
        ...at,
        values: { type: nearestRcd.rcdType, use: c.use },
      });

    // Arc fault detection (DIN VDE 0100-420): a recommendation for rooms people sleep in.
    const sleeping = uses.some((u) => u === "bedroom" || u === "children");
    if (breaker && sleeping) tried("afdd");
    if (breaker && sleeping && !ups.some((u) => u.kind === "afdd"))
      add({ rule: "afdd", severity: "hint", ...at, values: {} });
  }

  // A wallbox needs an RCD of its own (DIN VDE 0100-722).
  for (const c of e.circuits) {
    if (c.use !== "wallbox" || !c.protectedBy) continue;
    const breaker = byId.get(c.protectedBy);
    const rcd = breaker ? chain(breaker).find((u) => RESIDUAL_KINDS.has(u.kind)) : undefined;
    if (rcd) tried("wallboxOwnRcd");
    if (rcd?.kind === "rcd" && (behindRcd.get(rcd.id) ?? 0) > 1)
      add({
        rule: "wallboxOwnRcd",
        severity: "warning",
        circuitId: c.id,
        moduleId: rcd.id,
        values: {},
      });
  }

  // Whole-house rules.
  if (e.modules.length > 0) tried("surge");
  if (e.modules.some((m) => RESIDUAL_KINDS.has(m.kind))) tried("singleRcd");
  if (e.modules.length > 0 && !e.modules.some((m) => m.kind === "surge"))
    add({ rule: "surge", severity: "hint", values: {} });
  const rcds = e.modules.filter((m) => m.kind === "rcd");
  const protectedCircuits = e.circuits.filter((c) => c.protectedBy).length;
  if (rcds.length === 1 && !e.modules.some((m) => m.kind === "rcbo") && protectedCircuits > 1)
    add({ rule: "singleRcd", severity: "hint", moduleId: rcds[0]?.id ?? "", values: {} });
  estimatedLoad += managedLoad * DIVERSITY.wallbox;
  const power = supply ? supplyPower(supply) : undefined;
  if (power !== undefined) tried("supplyLoad");
  if (power !== undefined && estimatedLoad > 0.8 * power)
    add({
      rule: "supplyLoad",
      severity: estimatedLoad > power ? "error" : "warning",
      values: { load: Math.round(estimatedLoad), power: Math.round(power) },
    });

  const order = { error: 0, warning: 1, hint: 2 } as const;
  findings.sort(
    (a, b) =>
      order[a.severity] - order[b.severity] ||
      CHECK_RULES.indexOf(a.rule) - CHECK_RULES.indexOf(b.rule),
  );
  loads.sort((a, b) => b.current / b.rated - a.current / a.rated);
  const found = new Set(findings.map((f) => f.rule));
  const passed = CHECK_RULES.flatMap((rule) => {
    const count = checked.get(rule) ?? 0;
    return count > 0 && !found.has(rule) ? [{ rule, count }] : [];
  });
  return {
    findings,
    passed,
    loads,
    totalLoad,
    estimatedLoad,
    ...(power !== undefined && supply && { supplyPower: power, supply }),
  };
}

/** The findings about one part on the rail or one circuit, for its card. */
export function findingsOf(checks: ElectricalChecks, id: string): readonly CheckFinding[] {
  return checks.findings.filter((f) => f.moduleId === id || f.circuitId === id);
}
