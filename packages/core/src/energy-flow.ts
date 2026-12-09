/**
 * Which way power flows in the house (#658): from the grid, the solar system
 * and the home battery into the house, or out of it into the grid. The
 * single-line diagram of the fuse box draws it with moving lines.
 *
 * The values come from the smart home devices the power sources name
 * (`PowerSource.measuredBy`), or, when none measure, from a simple simulation
 * of a day: the sun's height for the solar system, a usual household for the
 * use, and a battery that stores the surplus and gives it back in the evening.
 * The simulation is said to be one wherever it is shown; nothing is passed
 * off as measured.
 *
 * Signs as on a household meter: `grid` positive when drawn from the grid,
 * negative when fed in; `solar` positive when producing; `battery` positive
 * when discharging into the house, negative when charging; `home` what the
 * house uses, never negative.
 */
import type { DeviceStates } from "./integration.ts";
import type { House } from "./model.ts";
import {
  electricalOf,
  modulesOn,
  singleLine,
  type BoardModule,
  type DistributionBoard,
  type LineNode,
  type PowerSource,
  type SourceKind,
} from "./electrical.ts";
import type { GeoPoint } from "./site.ts";
import { sunPosition } from "./sun.ts";

export interface PowerFlow {
  /** Watts; undefined when nothing measures it and it cannot be worked out. */
  readonly grid?: number;
  readonly solar?: number;
  readonly battery?: number;
  readonly home?: number;
  /** How full the battery is, 0 to 100 percent, if known. */
  readonly charge?: number;
}

/** Below this many watts a line counts as still: meters jitter around zero. */
export const STILL_WATTS = 15;

export function sourcesOf(house: House, kind?: SourceKind): PowerSource[] {
  const all = electricalOf(house).sources ?? [];
  return kind ? all.filter((s) => s.kind === kind) : [...all];
}

/**
 * The peak power of a solar system in watts: as entered, else (for the only
 * solar system of the house) the solar modules placed in the plan added up.
 */
export function solarPeak(house: House, source: PowerSource): number | undefined {
  if (source.peakPower !== undefined) return source.peakPower;
  if (sourcesOf(house, "solar").length !== 1) return undefined;
  const placed = (house.apartment.furniture ?? []).reduce(
    (sum, f) => sum + (f.solar?.peakPower ?? 0),
    0,
  );
  return placed > 0 ? placed : undefined;
}

/** The power a source has now in DomusVox's signs, if its device measures it. */
export function measuredPower(source: PowerSource, states: DeviceStates): number | undefined {
  if (!source.measuredBy) return undefined;
  const state = states.get(source.measuredBy);
  if (state?.kind !== "power") return undefined;
  return source.reversed ? -state.watts : state.watts;
}

function chargeOf(source: PowerSource, states: DeviceStates): number | undefined {
  for (const id of [source.chargeBy, source.measuredBy]) {
    const state = id ? states.get(id) : undefined;
    if (state?.kind === "power" && state.percent !== undefined) return state.percent;
  }
  return undefined;
}

/**
 * The flow right now from what the devices measure, or undefined when no
 * source has a device that answers. Kinds the house does not have count as
 * zero; one missing value of grid, solar and battery is worked out from the
 * others only when the house's use is not needed for it, so the house's use
 * is known only when grid, solar and battery are.
 */
export function liveFlow(house: House, states: DeviceStates): PowerFlow | undefined {
  const sources = sourcesOf(house);
  if (!sources.some((s) => measuredPower(s, states) !== undefined)) return undefined;
  const sum = (kind: SourceKind): number | undefined => {
    const of = sources.filter((s) => s.kind === kind);
    if (of.length === 0) return kind === "grid" ? undefined : 0;
    let total = 0;
    for (const s of of) {
      const watts = measuredPower(s, states);
      if (watts === undefined) return undefined;
      total += watts;
    }
    return total;
  };
  const grid = sum("grid");
  const solar = sum("solar");
  const battery = sum("battery");
  const charges = sourcesOf(house, "battery").flatMap((s) => chargeOf(s, states) ?? []);
  const charge =
    charges.length > 0 ? charges.reduce((a, b) => a + b, 0) / charges.length : undefined;
  const home =
    grid !== undefined && solar !== undefined && battery !== undefined
      ? Math.max(0, grid + solar + battery)
      : undefined;
  return {
    ...(grid !== undefined && { grid }),
    ...(solar !== undefined && { solar }),
    ...(battery !== undefined && { battery }),
    ...(home !== undefined && { home }),
    ...(charge !== undefined && { charge }),
  };
}

/** What the simulation needs to know about the house. */
export interface SimulationSetup {
  /** Watts peak of all solar systems; 0 without. */
  readonly peak: number;
  /** Watt-hours of all batteries; 0 without. */
  readonly capacity: number;
  /** The most watts the batteries charge or discharge with. */
  readonly maxPower: number;
  /** Where the house stands, for the sun; the middle of Germany when unknown. */
  readonly place: GeoPoint;
}

/** A made-up place in the middle of Germany, for the sun when the house has no location. */
export const SIMULATION_PLACE: GeoPoint = { lat: 51, lon: 10 };

/** A battery whose size nobody entered: 10 kWh, a usual home battery. */
const USUAL_CAPACITY = 10_000;

export function simulationSetup(house: House): SimulationSetup {
  const solar = sourcesOf(house, "solar");
  const batteries = sourcesOf(house, "battery");
  // A solar system without a size counts as a usual 8 kWp roof.
  const peak = solar.reduce((sum, s) => sum + (solarPeak(house, s) ?? 8000), 0);
  const capacity = batteries.reduce((sum, b) => sum + (b.capacity ?? USUAL_CAPACITY), 0);
  const maxPower = batteries.reduce(
    (sum, b) => sum + (b.maxPower ?? Math.min(5000, (b.capacity ?? USUAL_CAPACITY) / 2)),
    0,
  );
  return {
    peak,
    capacity,
    maxPower,
    place: house.building.site?.location ?? SIMULATION_PLACE,
  };
}

/** A bump of extra use around an hour of the day, in watts. */
const bump = (hour: number, at: number, width: number, watts: number) =>
  watts * Math.exp(-(((hour - at) / width) ** 2));

/**
 * What a usual household of three uses at an hour of the day, in watts:
 * standby and fridge all day, breakfast, cooking at noon and the evening.
 * About 3,500 kWh a year.
 */
export function usualUse(hour: number): number {
  return Math.round(
    180 +
      bump(hour, 7.2, 0.8, 700) +
      bump(hour, 12.3, 0.9, 1100) +
      bump(hour, 18.8, 1.4, 800) +
      bump(hour, 21, 1.2, 300),
  );
}

/** What the solar system produces at a moment under a mostly clear sky, in watts. */
export function simulatedSolar(setup: SimulationSetup, time: Date): number {
  if (setup.peak <= 0) return 0;
  const altitude = sunPosition(setup.place, time).altitude;
  if (altitude <= 0) return 0;
  // Modules tilted towards the sun get more than the flat sine; 0.8 for losses and haze.
  const share = Math.min(1, Math.sin((altitude * Math.PI) / 180) * 1.25) ** 1.2;
  return Math.round(setup.peak * 0.8 * share);
}

/** One step of a simulated day. */
export interface SimulatedStep extends PowerFlow {
  /** Minutes after midnight. */
  readonly minute: number;
  readonly grid: number;
  readonly solar: number;
  readonly battery: number;
  readonly home: number;
}

/**
 * A simulated day in steps of `step` minutes from local midnight of `day`:
 * the solar system as the sun stands, a usual household, and the battery
 * charging with the surplus and discharging when the sun is gone (never below
 * a tenth, as batteries keep a reserve). The day runs twice so the battery
 * starts at midnight as full as it would end.
 */
export function simulateDay(setup: SimulationSetup, day: Date, step = 15): SimulatedStep[] {
  const midnight = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const hours = step / 60;
  const reserve = setup.capacity * 0.1;
  let stored = setup.capacity * 0.3;
  let steps: SimulatedStep[] = [];
  for (let round = 0; round < 2; round++) {
    steps = [];
    for (let minute = 0; minute < 1440; minute += step) {
      const time = new Date(midnight.getTime() + minute * 60_000);
      const solar = simulatedSolar(setup, time);
      const home = usualUse(minute / 60);
      let battery = 0;
      if (setup.capacity > 0) {
        const surplus = solar - home;
        if (surplus > 0) {
          const room = (setup.capacity - stored) / hours;
          battery = -Math.min(surplus, setup.maxPower, room);
        } else {
          const left = (stored - reserve) / hours;
          battery = Math.max(0, Math.min(-surplus, setup.maxPower, left));
        }
        stored -= battery * hours;
      }
      battery = Math.round(battery);
      steps.push({
        minute,
        solar,
        home,
        battery,
        grid: home - solar - battery,
        ...(setup.capacity > 0 && { charge: Math.round((stored / setup.capacity) * 100) }),
      });
    }
  }
  return steps;
}

/** The step of a simulated day at a minute after midnight. */
export function stepAt(steps: readonly SimulatedStep[], minute: number): SimulatedStep | undefined {
  let best: SimulatedStep | undefined;
  for (const s of steps) if (s.minute <= minute) best = s;
  return best ?? steps[0];
}

/** Parts that bring the feed into a board, one after the other: meter, main switch, distribution block. */
const CHAIN_KINDS: ReadonlySet<BoardModule["kind"]> = new Set([
  "meter",
  "main_switch",
  "distribution_block",
]);
/** Parts beside the feed that protect it rather than feed circuits. */
const SIDE_KINDS: ReadonlySet<BoardModule["kind"]> = new Set(["surge"]);

/**
 * A board as the single-line diagram draws it (#658): the feed coming in
 * (from the grid, or from the part in another board that feeds it), the chain
 * of meter and main switch it passes, the surge protection beside it, the
 * groups on the busbar behind it (residual current devices with their
 * breakers, single breakers) and the power sources that join it.
 */
export interface LinePlan {
  readonly board: DistributionBoard;
  /** The part in another board that feeds this one; undefined for the house's own feed. */
  readonly fedFrom?: BoardModule;
  /** The grid connection, for a board fed from the grid. */
  readonly grid?: PowerSource;
  readonly chain: readonly BoardModule[];
  readonly side: readonly BoardModule[];
  readonly groups: readonly LineNode[];
  /** Solar systems and batteries that join this board's busbar. */
  readonly sources: readonly PowerSource[];
}

const railOrder = (a: BoardModule, b: BoardModule) => a.row - b.row || a.slot - b.slot;

export function linePlan(house: House, boardId: string): LinePlan | undefined {
  const e = electricalOf(house);
  const board = e.boards.find((b) => b.id === boardId);
  if (!board) return undefined;
  const fedFrom = board.fedBy ? e.modules.find((m) => m.id === board.fedBy) : undefined;
  const tree = singleLine(house, boardId);
  const chain: BoardModule[] = [];
  const side: BoardModule[] = [];
  const groups: LineNode[] = [];
  // Meter and main switch at the top of the tree form the chain; what hangs
  // behind them goes onto the busbar like the other parts at the top.
  const roots = [...tree].sort((a, b) => railOrder(a.module, b.module));
  // A chain part may hang on another (main switch, then the distribution block
  // that spreads the main line), so the chain is followed downwards.
  const intoChain = (node: LineNode) => {
    chain.push(node.module);
    for (const child of node.children) {
      if (SIDE_KINDS.has(child.module.kind)) side.push(child.module);
      else if (CHAIN_KINDS.has(child.module.kind) && child.circuits.length === 0) intoChain(child);
      else groups.push(child);
    }
  };
  for (const node of roots) {
    if (CHAIN_KINDS.has(node.module.kind) && node.circuits.length === 0) {
      intoChain(node);
    } else if (SIDE_KINDS.has(node.module.kind) && node.children.length === 0) {
      side.push(node.module);
    } else {
      groups.push(node);
    }
  }
  const onBoard = new Set(modulesOn(house, boardId).map((m) => m.id));
  // The house's own feed is the first board that no other board feeds.
  const main = e.boards.find((b) => !b.fedBy)?.id === boardId;
  // A source on a breaker joins the board of that breaker; one without, the house's own feed.
  const sources = (e.sources ?? []).filter(
    (s) => s.kind !== "grid" && (s.connectedTo ? onBoard.has(s.connectedTo) : main),
  );
  const grid = main && !fedFrom ? (e.sources ?? []).find((s) => s.kind === "grid") : undefined;
  return {
    board,
    ...(fedFrom && { fedFrom }),
    ...(grid && { grid }),
    chain,
    side,
    groups,
    sources,
  };
}
