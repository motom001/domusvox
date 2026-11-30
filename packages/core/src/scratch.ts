/**
 * A house from the person's own answers, without an address or map data
 * (#78): how wide the street side is, how deep the house is and which way the
 * street side faces. The result is the same kind of site as from the
 * address, so every later step works the same; nothing is sent anywhere.
 */

import { describeFacades } from "./facade.ts";
import type { Site } from "./site.ts";

export const MAIN_DIRECTIONS = ["N", "E", "S", "W"] as const;
export type MainDirection = (typeof MAIN_DIRECTIONS)[number];

export interface ScratchHouse {
  /** Length of the street side (or the front) in metres. */
  readonly front: number;
  /** How deep the house is from the street side to the back, in metres. */
  readonly depth: number;
  /** Which way the street side faces, if known. */
  readonly street?: MainDirection | undefined;
  /** Floors above ground. */
  readonly levels?: number;
}

/** Sizes people can give without measuring, in metres. */
export const SCRATCH_LIMITS = { min: 3, max: 200 } as const;

const clamp = (n: number) =>
  Math.min(SCRATCH_LIMITS.max, Math.max(SCRATCH_LIMITS.min, Number.isFinite(n) ? n : 10));

/**
 * A rectangle with the street side facing the given direction (north if not
 * known), and its sides described. Without a direction no side is marked as
 * the street side.
 */
export function siteFromScratch(input: ScratchHouse): Site {
  const front = clamp(input.front);
  const depth = clamp(input.depth);
  const facing = input.street ?? "N";
  // Plan in metres, x east and y south.
  const [width, height] = facing === "N" || facing === "S" ? [front, depth] : [depth, front];
  const outline = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
  const facades = describeFacades(outline).map((f) => ({
    ...f,
    kind: input.street !== undefined && f.facing === input.street ? ("street" as const) : f.kind,
  }));
  return {
    outline,
    ...(input.levels !== undefined && input.levels > 0 ? { levels: input.levels } : {}),
    sources: [],
    facades,
  };
}
