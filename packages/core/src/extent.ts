/**
 * Where an apartment lies within a floor, roughly: a band across the building
 * along its long side, measured in metres from one end. Enough to tell "the
 * northern half" from "the southern half" and to check later whether the
 * scanned rooms fill that band (#63).
 */

import type { Point } from "./model.ts";
import { COMPASS, compassOf, openRing, polygonArea, type Compass } from "./site.ts";

export interface ApartmentExtent {
  /** The end of the building the distances are measured from, e.g. "N". */
  readonly start: Compass;
  /** Distance from that end where the apartment begins, in metres. */
  readonly from: number;
  /** Distance from that end where the apartment ends, in metres. */
  readonly to: number;
}

export interface LongAxis {
  /** Unit vector along the long side, on the plan (x east, y south). */
  readonly direction: Point;
  /** The building's length along that direction, in metres. */
  readonly length: number;
  /** Lowest projection of a corner on the axis (where distance 0 lies at the `back` end). */
  readonly min: number;
  /** The end the direction points away from, and the one it points to. */
  readonly back: Compass;
  readonly front: Compass;
}

const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;

/** The long axis of a building outline: along its longest wall. */
export function longAxis(outline: readonly Point[]): LongAxis | undefined {
  const ring = openRing(outline);
  let best: Point | undefined;
  let bestLength = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > bestLength) {
      bestLength = length;
      best = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    }
  });
  if (!best || ring.length < 3) return undefined;
  // Point the axis to the eastern half of the compass, so "from the north/west end" reads naturally.
  let direction: Point = best;
  const bearing = (d: Point) => ((Math.atan2(d.x, -d.y) * 180) / Math.PI + 360) % 360;
  if (bearing(direction) >= 180) direction = { x: -direction.x, y: -direction.y };
  const projections = ring.map((p) => dot(p, direction));
  const min = Math.min(...projections);
  const front = compassOf(bearing(direction));
  const back = COMPASS[(COMPASS.indexOf(front) + 4) % 8] ?? "N";
  return { direction, length: Math.max(...projections) - min, min, back, front };
}

/**
 * The axis across the building, at right angles to the long one (#322): for
 * an apartment that is the half of the floor on one long side, e.g. in an
 * L-shaped house.
 */
export function crossAxis(outline: readonly Point[]): LongAxis | undefined {
  const long = longAxis(outline);
  if (!long) return undefined;
  return axisAlong(openRing(outline), { x: -long.direction.y, y: long.direction.x });
}

/** The axis an extent is measured along: across when it starts at an end of the cross axis. */
export function extentAxis(
  outline: readonly Point[],
  extent: Pick<ApartmentExtent, "start">,
): LongAxis | undefined {
  const cross = crossAxis(outline);
  if (cross && (extent.start === cross.back || extent.start === cross.front)) return cross;
  return longAxis(outline);
}

const compassBearing = (d: Point) => ((Math.atan2(d.x, -d.y) * 180) / Math.PI + 360) % 360;

/** An axis in a direction, pointed to the eastern half of the compass. */
function axisAlong(ring: readonly Point[], along: Point): LongAxis {
  const direction = compassBearing(along) >= 180 ? { x: -along.x, y: -along.y } : along;
  const projections = ring.map((p) => dot(p, direction));
  const min = Math.min(...projections);
  const front = compassOf(compassBearing(direction));
  const back = COMPASS[(COMPASS.indexOf(front) + 4) % 8] ?? "N";
  return { direction, length: Math.max(...projections) - min, min, back, front };
}

/** Keeps the part of a polygon where dot(p, n) >= c (one step of Sutherland–Hodgman). */
function clipHalf(polygon: readonly Point[], n: Point, c: number): Point[] {
  const out: Point[] = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length] ?? a;
    const da = dot(a, n) - c;
    const db = dot(b, n) - c;
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    }
  });
  return out;
}

/** Distances measured from the `back` end of the axis, whichever end the extent starts at. */
function fromBack(axis: LongAxis, extent: ApartmentExtent): [number, number] {
  if (extent.start === axis.back) return [extent.from, extent.to];
  return [axis.length - extent.to, axis.length - extent.from];
}

/** The part of the outline that the apartment covers. */
export function extentOutline(outline: readonly Point[], extent: ApartmentExtent): Point[] {
  const axis = extentAxis(outline, extent);
  if (!axis) return [];
  const [from, to] = fromBack(axis, extent);
  const n = axis.direction;
  const ring = openRing(outline);
  const lower = clipHalf(ring, n, axis.min + from);
  return clipHalf(lower, { x: -n.x, y: -n.y }, -(axis.min + to));
}

/** The floor area of the apartment band, in square metres. */
export function extentArea(outline: readonly Point[], extent: ApartmentExtent): number {
  const band = extentOutline(outline, extent);
  return band.length >= 3 ? polygonArea(band) : 0;
}

/** Problems with an extent, empty if fine. */
export function extentProblems(extent: unknown, path = "apartment.extent"): string[] {
  if (typeof extent !== "object" || extent === null) return [`${path} must be an object`];
  const e = extent as Record<string, unknown>;
  const problems: string[] = [];
  if (!(COMPASS as readonly unknown[]).includes(e.start)) {
    problems.push(`${path}.start must be one of ${COMPASS.join(", ")}`);
  }
  const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
  if (!ok(e.from) || !ok(e.to) || e.to <= e.from) {
    problems.push(`${path} needs from >= 0 and to > from in metres`);
  }
  return problems;
}
