import {
  RESIDUAL_KINDS,
  cableAdvice,
  circuitsOf,
  upstreamOf,
  electricalOf,
  type BoardModule,
  type Circuit,
  type House,
} from "@domusvox/core";

/**
 * What looks wrong at a part of the fuse box, shown as a warning mark on the
 * part and in words beside it. Rough rules of thumb, phrased as questions to
 * check; they never replace a qualified electrician.
 */
export type PartProblem = "noRcd" | "rcdBehindRcd" | "notSelective" | "cableThin" | "dropHigh";

/** Parts that trip on overcurrent, so one in front of another should be larger (#654). */
const TRIPS: ReadonlySet<BoardModule["kind"]> = new Set(["mcb", "rcbo", "fuse", "afdd"]);

/** Breakers that protect a circuit and today normally sit behind an RCD (VDE 0100-410). */
const BREAKERS: ReadonlySet<BoardModule["kind"]> = new Set(["mcb", "fuse", "afdd"]);

/**
 * The largest rated current a copper cross-section in mm² usually carries in
 * a house, laid in the wall (conservative values after DIN VDE 0298-4).
 */
const MAX_CURRENT: readonly (readonly [number, number])[] = [
  [1, 10],
  [1.5, 16],
  [2.5, 20],
  [4, 25],
  [6, 32],
  [10, 50],
  [16, 63],
  [25, 80],
  [35, 100],
];

/** The usual largest breaker for a cross-section; undefined for sizes not in the table. */
export function maxCurrentFor(crossSection: number): number | undefined {
  return MAX_CURRENT.find(([cs]) => cs === crossSection)?.[1];
}

/** The problems of one part, in a fixed order; empty when nothing stands out. */
export function partProblems(house: House, module: BoardModule): PartProblem[] {
  const problems: PartProblem[] = [];
  const up = upstreamOf(house, module.id);
  const circuits = circuitsOf(house, module.id);
  if (
    BREAKERS.has(module.kind) &&
    circuits.length > 0 &&
    !up.some((m) => RESIDUAL_KINDS.has(m.kind))
  )
    problems.push("noRcd");
  if (RESIDUAL_KINDS.has(module.kind) && up.some((m) => RESIDUAL_KINDS.has(m.kind)))
    problems.push("rcdBehindRcd");
  const rated = module.ratedCurrent;
  // The nearest breaker in front should be larger, or it may trip instead and cut more.
  const front = up.find((m) => TRIPS.has(m.kind));
  if (
    TRIPS.has(module.kind) &&
    rated !== undefined &&
    front?.ratedCurrent !== undefined &&
    front.ratedCurrent <= rated
  )
    problems.push("notSelective");
  if (
    rated !== undefined &&
    circuits.some((c) => {
      const max = c.cable ? maxCurrentFor(c.cable.crossSection) : undefined;
      return max !== undefined && rated > max;
    })
  )
    problems.push("cableThin");
  if (
    circuits.some((c) => {
      const advice = cableAdvice(c.cable, c.load);
      return advice !== undefined && !advice.fine;
    })
  )
    problems.push("dropHigh");
  return problems;
}

/** Calm hints, not warnings (#654): something to add so the box says more. */
export type PartHint = "feedsNothing";

export function partHints(house: House, module: BoardModule): PartHint[] {
  const circuits = circuitsOf(house, module.id);
  return circuits.length > 0 && circuits.every((c) => c.feeds.length === 0) ? ["feedsNothing"] : [];
}

/**
 * What goes dark when a part is switched off or trips: the part itself, every
 * part that hangs on it (directly or further down), and their circuits.
 */
export function outageOf(
  house: House,
  moduleId: string,
): { readonly modules: readonly BoardModule[]; readonly circuits: readonly Circuit[] } {
  const modules = electricalOf(house).modules.filter(
    (m) => m.id === moduleId || upstreamOf(house, m.id).some((up) => up.id === moduleId),
  );
  return { modules, circuits: modules.flatMap((m) => circuitsOf(house, m.id)) };
}
