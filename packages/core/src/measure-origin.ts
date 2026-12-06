/**
 * Where a measurement comes from (decision D59, #345). Approximate is fine,
 * as long as every number says how it was found: then a better source can
 * replace a worse one later, and a difference between two sources is shown
 * calmly instead of silently overwritten.
 */

/** Sources of a measurement, from the roughest to the finest. */
export const MEASURE_ORIGINS = ["estimated", "map", "scan", "plan", "laser"] as const;
export type MeasureOrigin = (typeof MEASURE_ORIGINS)[number];

/**
 * Typical uncertainty in metres. A map outline is good to about half a
 * metre, a room scan to a few centimetres, a laser to millimetres; a plan
 * is exact on paper but may differ from what was built.
 */
export const ORIGIN_ACCURACY: Readonly<Record<MeasureOrigin, number>> = {
  estimated: 1,
  map: 0.5,
  scan: 0.05,
  plan: 0.02,
  laser: 0.005,
};

/** Where a value came from; stored with a wall, room or opening. */
export interface Provenance {
  readonly origin: MeasureOrigin;
  /** Uncertainty in metres when the source states it, else the typical one. */
  readonly accuracy?: number;
  /** ISO 8601 date of the measurement. */
  readonly at?: string;
}

export const isMeasureOrigin = (value: unknown): value is MeasureOrigin =>
  typeof value === "string" && (MEASURE_ORIGINS as readonly string[]).includes(value);

export const accuracyOf = (p: Provenance): number => p.accuracy ?? ORIGIN_ACCURACY[p.origin];

/** True when `incoming` is the better source: more accurate, or as accurate and newer. */
export function isBetter(incoming: Provenance, current: Provenance | undefined): boolean {
  if (!current) return true;
  const a = accuracyOf(incoming);
  const b = accuracyOf(current);
  if (a !== b) return a < b;
  return (incoming.at ?? "") >= (current.at ?? "");
}

export type MeasureVerdict =
  /** Same within what both sources can tell: keep, nothing to say. */
  | { readonly kind: "agree"; readonly keep: "current" | "incoming"; readonly difference: number }
  /** The better source wins; the difference is worth a calm hint. */
  | { readonly kind: "replace"; readonly difference: number }
  /** The worse source disagrees; keep the better value and mention it. */
  | { readonly kind: "keep"; readonly difference: number };

/**
 * Compares a new value with the one stored. Differences within the summed
 * uncertainty of both sources count as agreement; the better source is
 * kept either way.
 */
export function compareMeasure(
  current: { readonly value: number; readonly provenance?: Provenance },
  incoming: { readonly value: number; readonly provenance: Provenance },
): MeasureVerdict {
  const difference = Math.abs(incoming.value - current.value);
  const better = isBetter(incoming.provenance, current.provenance);
  const tolerance =
    accuracyOf(incoming.provenance) +
    (current.provenance ? accuracyOf(current.provenance) : ORIGIN_ACCURACY.estimated);
  if (difference <= tolerance) {
    return { kind: "agree", keep: better ? "incoming" : "current", difference };
  }
  return better ? { kind: "replace", difference } : { kind: "keep", difference };
}
