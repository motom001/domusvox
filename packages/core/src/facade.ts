/**
 * The sides of a house (#61): each outside wall of the outline with the
 * direction it faces, its length, and whether it faces the street or is a
 * wall shared with a neighbouring building. This is how people describe a
 * house ("the street side", "the side with the neighbours"), and later steps
 * hang windows, doors and rooms on these sides (#62, #67).
 */

import type { Point } from "./model.ts";
import { COMPASS, compassOf, openRing, type Compass } from "./site.ts";

export const FACADE_KINDS = ["street", "shared", "other"] as const;
/** What a side of the house borders: a street, a neighbouring building, or anything else. */
export type FacadeKind = (typeof FACADE_KINDS)[number];

export const FACADE_OPENING_KINDS = ["window", "door", "balcony"] as const;
export type FacadeOpeningKind = (typeof FACADE_OPENING_KINDS)[number];

/** A window, door or balcony on a side of the house, as seen from outside (#67). */
export interface FacadeOpening {
  readonly kind: FacadeOpeningKind;
  /** The floor it is on (0 = ground floor). */
  readonly level: number;
  /** Middle of the opening in metres from the left end of the side, seen from outside. */
  readonly position: number;
  /** Width in metres. */
  readonly width: number;
}

/** Usual widths, used when openings are counted rather than drawn. */
export const OPENING_WIDTH: Readonly<Record<FacadeOpeningKind, number>> = {
  window: 1.2,
  door: 1.1,
  balcony: 3,
};

/**
 * Spreads a number of openings evenly along a side, for people who count
 * instead of draw. Narrows them if they would not fit.
 */
export function spreadOpenings(
  length: number,
  count: number,
  kind: FacadeOpeningKind,
  level: number,
): FacadeOpening[] {
  const n = Math.max(0, Math.floor(count));
  if (n === 0 || length <= 0) return [];
  const step = length / n;
  const width = Math.min(OPENING_WIDTH[kind], step * 0.8);
  return Array.from({ length: n }, (_, i) => ({
    kind,
    level,
    position: Math.round(step * (i + 0.5) * 100) / 100,
    width: Math.round(width * 100) / 100,
  }));
}

export interface SiteFacade {
  /** The wall from outline corner `index` to the next corner. */
  readonly index: number;
  readonly facing: Compass;
  /** Length in metres, rounded to centimetres. */
  readonly length: number;
  readonly kind: FacadeKind;
  /** Distance from the middle of the wall to the nearest road in front of it, in metres. */
  readonly streetDistance?: number;
  /** Windows, doors and balconies on this side, as far as known. */
  readonly openings?: readonly FacadeOpening[];
}

export interface FacadeContext {
  /** Outlines of neighbouring buildings, in the same metres as the outline. */
  readonly neighbours?: readonly (readonly Point[])[];
  /** Roads as lines (centre lines), in the same metres as the outline. */
  readonly roads?: readonly (readonly Point[])[];
}

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const len = (a: Point) => Math.hypot(a.x, a.y);

function closestOnSegment(p: Point, a: Point, b: Point): Point {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  return { x: a.x + t * ab.x, y: a.y + t * ab.y };
}

/** Signed area; positive when the ring runs clockwise as drawn (y down). */
function signedArea(ring: readonly Point[]): number {
  let sum = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    sum += a.x * b.y - b.x * a.y;
  });
  return sum / 2;
}

/** How many metres of the wall a–b lie directly against an edge of the neighbour. */
function sharedLength(a: Point, b: Point, neighbour: readonly Point[]): number {
  const wall = sub(b, a);
  const length = len(wall);
  if (length === 0) return 0;
  const u = { x: wall.x / length, y: wall.y / length };
  const ring = openRing(neighbour);
  let shared = 0;
  ring.forEach((c, i) => {
    const d = ring[(i + 1) % ring.length] ?? c;
    const cd = sub(d, c);
    const cdLength = len(cd);
    if (cdLength < 0.5) return;
    // Parallel within about 6 degrees and within 0.7 m of the wall line.
    if (Math.abs(u.x * cd.y - u.y * cd.x) / cdLength > 0.1) return;
    const offset = (p: Point) => Math.abs(u.x * (p.y - a.y) - u.y * (p.x - a.x));
    if (offset(c) > 0.7 || offset(d) > 0.7) return;
    const t1 = dot(sub(c, a), u);
    const t2 = dot(sub(d, a), u);
    const overlap = Math.min(length, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2));
    if (overlap > 0) shared += overlap;
  });
  return Math.min(shared, length);
}

/** Distance from a point to the nearest road in front of it (within 60° of the direction). */
function roadInFront(
  middle: Point,
  normal: Point,
  roads: readonly (readonly Point[])[],
): number | undefined {
  let best: number | undefined;
  for (const road of roads) {
    road.forEach((a, i) => {
      const b = road[i + 1];
      if (!b) return;
      const p = closestOnSegment(middle, a, b);
      const v = sub(p, middle);
      const distance = len(v);
      if (distance < 0.5 || dot(v, normal) / distance < 0.5) return;
      if (best === undefined || distance < best) best = distance;
    });
  }
  return best;
}

/** Roads further away than this do not make a side the street side. */
const STREET_RANGE = 50;

/**
 * Describes every outside wall of an outline. A wall is "shared" if at least
 * half of it lies against a neighbouring building, "street" if it faces the
 * nearest road (corner houses can have two street sides), otherwise "other".
 */
export function describeFacades(
  outline: readonly Point[],
  context: FacadeContext = {},
): SiteFacade[] {
  const ring = openRing(outline);
  if (ring.length < 3) return [];
  const clockwise = signedArea(ring) > 0;
  const walls = ring.map((a, index) => {
    const b = ring[(index + 1) % ring.length] ?? a;
    const d = sub(b, a);
    const length = len(d);
    // Outward normal on the plan (x east, y south).
    const normal =
      length === 0
        ? { x: 0, y: 0 }
        : clockwise
          ? { x: d.y / length, y: -d.x / length }
          : { x: -d.y / length, y: d.x / length };
    const bearing = ((Math.atan2(normal.x, -normal.y) * 180) / Math.PI + 360) % 360;
    const shared = (context.neighbours ?? []).reduce((sum, n) => sum + sharedLength(a, b, n), 0);
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const street =
      length >= 2 && shared < length / 2
        ? roadInFront(middle, normal, context.roads ?? [])
        : undefined;
    return { index, length, facing: compassOf(bearing), shared: shared >= length / 2, street };
  });
  const distances = walls
    .map((w) => w.street)
    .filter((d): d is number => d !== undefined && d <= STREET_RANGE);
  const nearest = distances.length > 0 ? Math.min(...distances) : undefined;
  return walls.map((w) => {
    const isStreet =
      nearest !== undefined &&
      w.street !== undefined &&
      w.street <= STREET_RANGE &&
      w.street <= Math.max(nearest + 3, 15);
    return {
      index: w.index,
      facing: w.facing,
      length: Math.round(w.length * 100) / 100,
      kind: w.shared ? "shared" : isStreet ? "street" : "other",
      ...(w.street !== undefined && w.street <= STREET_RANGE
        ? { streetDistance: Math.round(w.street * 10) / 10 }
        : {}),
    };
  });
}

/** Problems with a list of sides, empty if fine. */
export function facadeProblems(facades: unknown, corners: number, path: string): string[] {
  if (!Array.isArray(facades)) return [`${path} must be a list`];
  const problems: string[] = [];
  facades.forEach((f: unknown, i) => {
    const at = `${path}[${String(i)}]`;
    if (typeof f !== "object" || f === null) {
      problems.push(`${at} must be an object`);
      return;
    }
    const facade = f as Record<string, unknown>;
    if (
      typeof facade.index !== "number" ||
      !Number.isInteger(facade.index) ||
      facade.index < 0 ||
      facade.index >= corners
    ) {
      problems.push(`${at}.index must name a corner of the outline`);
    }
    if (!(COMPASS as readonly unknown[]).includes(facade.facing)) {
      problems.push(`${at}.facing must be one of ${COMPASS.join(", ")}`);
    }
    if (!(FACADE_KINDS as readonly unknown[]).includes(facade.kind)) {
      problems.push(`${at}.kind must be one of ${FACADE_KINDS.join(", ")}`);
    }
    if (typeof facade.length !== "number" || !(facade.length >= 0)) {
      problems.push(`${at}.length must be a number >= 0 in metres`);
    }
    if (facade.openings !== undefined) {
      if (!Array.isArray(facade.openings)) {
        problems.push(`${at}.openings must be a list`);
      } else {
        facade.openings.forEach((o: unknown, j) => {
          const op = (typeof o === "object" && o !== null ? o : {}) as Record<string, unknown>;
          const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
          if (
            !(FACADE_OPENING_KINDS as readonly unknown[]).includes(op.kind) ||
            !Number.isInteger(op.level) ||
            !num(op.position) ||
            !num(op.width) ||
            (op.width as number) <= 0
          ) {
            problems.push(
              `${at}.openings[${String(j)}] needs kind (${FACADE_OPENING_KINDS.join(", ")}), level, position and width`,
            );
          }
        });
      }
    }
  });
  return problems;
}
