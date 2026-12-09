/**
 * Which phases a part of the fuse box hangs on, in a three-phase house.
 *
 * A part says it itself (`phase`), or it follows from its poles: three or
 * more poles take all three phases (a four-pole RCD is 3 + N). A single-phase
 * breaker on a comb busbar (Phasenschiene) takes the phase of the pin it sits
 * on: from the left of the row L1, L2, L3, L1 … from the busbar's first phase,
 * each breaker using as many pins as it has poles. What is not known stays
 * unknown; nothing is guessed beyond that.
 */
import {
  electricalOf,
  RESIDUAL_KINDS,
  type BoardModule,
  type ModuleKind,
  type Phase,
} from "./electrical.ts";
import type { House } from "./model.ts";

export const LINE_PHASES = ["L1", "L2", "L3"] as const;
export type LinePhase = (typeof LINE_PHASES)[number];

/** Parts that sit on a comb busbar and take their phase from it. */
export const BUSBAR_KINDS: ReadonlySet<ModuleKind> = new Set(["mcb", "rcbo", "afdd", "fuse"]);

/** Parts that pass all three phases on when nobody entered poles (main switch, RCD, distribution block). */
const THREE_BY_DEFAULT: ReadonlySet<ModuleKind> = new Set([
  "main_switch",
  "rcd",
  "distribution_block",
]);

/** The phases a stored value stands for. */
export function phasesOfValue(phase: Phase): LinePhase[] {
  switch (phase) {
    case "L123":
      return ["L1", "L2", "L3"];
    case "L1L2":
      return ["L1", "L2"];
    case "L2L3":
      return ["L2", "L3"];
    case "L1L3":
      return ["L1", "L3"];
    default:
      return [phase];
  }
}

/** The stored value for some phases. */
export function phaseValue(phases: readonly LinePhase[]): Phase | undefined {
  const set = new Set(phases);
  if (set.size === 3) return "L123";
  if (set.size === 1) return [...set][0];
  if (set.size === 2) {
    if (!set.has("L3")) return "L1L2";
    if (!set.has("L1")) return "L2L3";
    return "L1L3";
  }
  return undefined;
}

/**
 * How many phases a part takes from its poles: 3 for three or four poles, 2
 * for a two-pole breaker, 1 for one pole or for 1 + N (a two-pole RCD or
 * RCBO). Undefined when its poles are not known and its kind says nothing.
 */
export function phaseCount(module: BoardModule): 1 | 2 | 3 | undefined {
  const poles = module.poles;
  if (poles === undefined) return THREE_BY_DEFAULT.has(module.kind) ? 3 : undefined;
  if (poles >= 3) return 3;
  if (poles === 2) return RESIDUAL_KINDS.has(module.kind) ? 1 : 2;
  return 1;
}

/** Where the busbar of the row would put a part: the phases of the pins it sits on. */
export function busbarPhases(house: House, module: BoardModule): LinePhase[] | undefined {
  if (!BUSBAR_KINDS.has(module.kind)) return undefined;
  const e = electricalOf(house);
  const board = e.boards.find((b) => b.id === module.boardId);
  const start = board?.rows[module.row]?.phaseBusbar;
  if (!start) return undefined;
  const onRail = e.modules
    .filter((m) => m.boardId === module.boardId && m.row === module.row && BUSBAR_KINDS.has(m.kind))
    .sort((a, b) => a.slot - b.slot);
  let pin = LINE_PHASES.indexOf(start);
  for (const m of onRail) {
    const n = Math.min(3, phaseCount(m) ?? 1);
    if (m.id === module.id)
      return Array.from({ length: n }, (_, i) => LINE_PHASES[(pin + i) % 3] ?? "L1");
    pin = (pin + n) % 3;
  }
  return undefined;
}

/**
 * The phases a part hangs on, and where that comes from: entered, from its
 * poles (all three), or from the busbar of its row. Undefined when unknown.
 */
export function linePhasesOf(
  house: House,
  module: BoardModule,
): { readonly phases: LinePhase[]; readonly from: "entered" | "poles" | "busbar" } | undefined {
  if (module.phase) return { phases: phasesOfValue(module.phase), from: "entered" };
  if (phaseCount(module) === 3) return { phases: ["L1", "L2", "L3"], from: "poles" };
  const busbar = busbarPhases(house, module);
  return busbar ? { phases: busbar, from: "busbar" } : undefined;
}
