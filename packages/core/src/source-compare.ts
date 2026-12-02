/**
 * The house from every data source side by side (#59): each source keeps its
 * own version of the building (see `mergeCandidates`), so people can see how
 * far the sources agree and choose which outline to use.
 */

import { describeFacades } from "./facade.ts";
import { boundingRect, type Point } from "./model.ts";
import type { BuildingCandidate } from "./site-source.ts";
import { polygonArea, toLocalMetres, type Compass, type GeoPoint } from "./site.ts";

/** One source's version of the building, in the same metres as the others. */
export interface SourceVersion {
  /** The source's name, as in its attribution (e.g. "OSM", "GeoSN"). */
  readonly source: string;
  /** The outline in metres around the first source's centre. */
  readonly outline: readonly Point[];
  /** Footprint in square metres, rounded. */
  readonly area: number;
  /** Extent east to west and north to south in metres, rounded to decimetres. */
  readonly width: number;
  readonly depth: number;
  readonly levels?: number;
  readonly height?: number;
  readonly roof?: string;
  /** How far the middle of this outline lies from the first source's, in metres. */
  readonly shift: number;
  /** Length of each side as seen from the front, by the direction it faces. */
  readonly sides: readonly { readonly facing: Compass; readonly length: number }[];
}

/** A side that one source draws longer or shorter than the first source. */
export interface SourceDeviation {
  readonly source: string;
  /** The source the others are measured against: the first one. */
  readonly against: string;
  readonly facing: Compass;
  /** Metres longer (positive) or shorter (negative) than the first source, rounded to decimetres. */
  readonly difference: number;
}

/** Below this, two sources count as agreeing on a side, in metres. */
export const SOURCE_TOLERANCE = 0.5;

const round = (n: number, step: number) => Math.round(n / step) * step;

function centreOf(outline: readonly GeoPoint[]): GeoPoint {
  const n = Math.max(outline.length, 1);
  return {
    lat: outline.reduce((sum, p) => sum + p.lat, 0) / n,
    lon: outline.reduce((sum, p) => sum + p.lon, 0) / n,
  };
}

function middle(points: readonly Point[]): Point {
  const n = Math.max(points.length, 1);
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / n,
    y: points.reduce((sum, p) => sum + p.y, 0) / n,
  };
}

/**
 * Every source's version of a building, the first (the one used by default)
 * first. Empty when only one source knows the building.
 */
export function compareSources(candidate: BuildingCandidate): SourceVersion[] {
  const variants = candidate.variants ?? [];
  const [first] = variants;
  if (!first || variants.length < 2) return [];
  const origin = centreOf(first.outline);
  const base = middle(toLocalMetres(first.outline, origin));
  return variants.map((variant) => {
    const outline = toLocalMetres(variant.outline, origin);
    const rect = boundingRect(outline);
    const centre = middle(outline);
    return {
      source: variant.attribution.source,
      outline,
      area: Math.round(polygonArea(outline)),
      width: round(rect.width, 0.1),
      depth: round(rect.depth, 0.1),
      ...(variant.levels !== undefined ? { levels: variant.levels } : {}),
      ...(variant.height !== undefined ? { height: variant.height } : {}),
      ...(variant.roof !== undefined ? { roof: variant.roof } : {}),
      shift: round(Math.hypot(centre.x - base.x, centre.y - base.y), 0.1),
      sides: describeFacades(outline)
        .filter((f) => f.length >= 1)
        .map((f) => ({ facing: f.facing, length: f.length })),
    };
  });
}

/**
 * The sides where a source differs from the first source by more than the
 * tolerance, matched by the direction they face: "OpenStreetMap is 1.8 m
 * shorter on the side facing south".
 */
export function sourceDeviations(
  versions: readonly SourceVersion[],
  tolerance = SOURCE_TOLERANCE,
): SourceDeviation[] {
  const [first, ...others] = versions;
  if (!first) return [];
  return others.flatMap((version) =>
    version.sides.flatMap((side) => {
      const own = first.sides.find((s) => s.facing === side.facing);
      if (!own) return [];
      const difference = round(side.length - own.length, 0.1);
      return Math.abs(difference) > tolerance
        ? [{ source: version.source, against: first.source, facing: side.facing, difference }]
        : [];
    }),
  );
}

/**
 * The building with the outline of the given source; the other sources still
 * add what they know (house number, floors, roof). Unknown sources change nothing.
 */
export function withOutlineFrom(candidate: BuildingCandidate, source: string): BuildingCandidate {
  const variants = candidate.variants ?? [];
  const chosen = variants.find((v) => v.attribution.source === source);
  if (!chosen || chosen.attribution.source === candidate.attribution.source) return candidate;
  const others = variants.filter((v) => v !== chosen).map((v) => v.attribution);
  return {
    ...candidate,
    outline: chosen.outline,
    attribution: chosen.attribution,
    also: others,
  };
}
