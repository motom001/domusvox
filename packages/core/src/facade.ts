/**
 * The sides of a house (#61): each outside wall of the outline with the
 * direction it faces, its length, and whether it faces the street or is a
 * wall shared with a neighbouring building. This is how people describe a
 * house ("the street side", "the side with the neighbours"), and later steps
 * hang windows, doors and rooms on these sides (#62, #67).
 */

import type { Point } from "./model.ts";
import { COMPASS, compassOf, openRing, type Compass, type OutdoorArea } from "./site.ts";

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
  /** The side starts at outline corner `index`. */
  readonly index: number;
  /**
   * How many walls of the outline the side spans from `index` (default 1).
   * Small steps in a wall are part of the side, not sides of their own.
   */
  readonly edges?: number;
  readonly facing: Compass;
  /** Width of the side as seen from the front, in metres, rounded to centimetres. */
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

/** A second side is a street side too (a corner house) only if its road is at most this much further. */
const CORNER_MARGIN = 3;

/** Walls up to this long that only step the wall back or forth belong to the side around them. */
const STEP = 2.5;

interface Wall {
  index: number;
  a: Point;
  b: Point;
  length: number;
  normal: Point;
  /** Which of the four sides of the house it belongs to (0–3), by the house's own axes. */
  side: number;
  shared: number;
}

/**
 * The house's own axes: the direction most walls run in, from 0 to 90 degrees,
 * weighted by length (so a house that stands at an angle gets angled sides).
 */
function houseAxis(walls: readonly { length: number; normal: Point }[]): number {
  let x = 0;
  let y = 0;
  for (const w of walls) {
    const angle = Math.atan2(w.normal.y, w.normal.x) * 4;
    x += w.length * Math.cos(angle);
    y += w.length * Math.sin(angle);
  }
  return Math.atan2(y, x) / 4;
}

/**
 * Describes the sides of an outline, as people see them: each side is one
 * face of the house along its own axes, so small steps and short jogs in a wall
 * stay part of that side, and a house that stands at an angle still has four
 * sides. A side is "shared" if at least half of it lies against a neighbouring
 * building, "street" if it is the side nearest to a road (a corner house can have
 * a second one next to it, never one opposite), otherwise "other".
 */
export function describeFacades(
  outline: readonly Point[],
  context: FacadeContext = {},
): SiteFacade[] {
  const ring = openRing(outline);
  if (ring.length < 3) return [];
  const clockwise = signedArea(ring) > 0;
  const raw = ring.map((a, index) => {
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
    const shared = (context.neighbours ?? []).reduce((sum, n) => sum + sharedLength(a, b, n), 0);
    return { index, a, b, length, normal, shared };
  });
  const axis = houseAxis(raw);
  const walls: Wall[] = raw.map((w) => {
    const turn = Math.atan2(w.normal.y, w.normal.x) - axis;
    return { ...w, side: ((Math.round(turn / (Math.PI / 2)) % 4) + 4) % 4 };
  });

  // A short wall between two walls of the same side is a step in that side.
  const n = walls.length;
  for (let pass = 0; pass < 2; pass++) {
    walls.forEach((w, i) => {
      const before = walls[(i - 1 + n) % n];
      const after = walls[(i + 1) % n];
      if (w.length <= STEP && before && before.side === after?.side) w.side = before.side;
    });
  }
  // Runs of neighbouring walls on the same side, starting where a side begins.
  const start = walls.findIndex((w, i) => w.side !== walls[(i - 1 + n) % n]?.side);
  const runs: Wall[][] = [];
  for (let k = 0; k < n; k++) {
    const w = walls[((start === -1 ? 0 : start) + k) % n];
    if (!w) continue;
    const run = runs.at(-1);
    if (run?.[0]?.side === w.side) run.push(w);
    else runs.push([w]);
  }

  const sides = runs.map((run) => {
    const first = run[0] ?? walls[0];
    // Facing: the length-weighted outward direction of the walls that face the same way.
    const facingWalls = run.filter((w) => w.length > 0);
    const nx = facingWalls.reduce((sum, w) => sum + w.normal.x * w.length, 0);
    const ny = facingWalls.reduce((sum, w) => sum + w.normal.y * w.length, 0);
    const nl = Math.hypot(nx, ny) || 1;
    const normal = { x: nx / nl, y: ny / nl };
    const bearing = ((Math.atan2(normal.x, -normal.y) * 180) / Math.PI + 360) % 360;
    // Width seen from the front: the extent of the side across its direction.
    const across = { x: -normal.y, y: normal.x };
    const along = run.flatMap((w) => [w.a, w.b]).map((p) => dot(p, across));
    const width = Math.max(...along) - Math.min(...along);
    const wallLength = run.reduce((sum, w) => sum + w.length, 0);
    const shared = run.reduce((sum, w) => sum + Math.min(w.shared, w.length), 0);
    const isShared = shared >= wallLength / 2;
    let street: number | undefined;
    if (width >= 2 && !isShared) {
      for (const w of run) {
        if (w.length < 1) continue;
        const middle = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
        const d = roadInFront(middle, normal, context.roads ?? []);
        if (d !== undefined && (street === undefined || d < street)) street = d;
      }
    }
    return {
      index: first?.index ?? 0,
      edges: run.length,
      length: width,
      facing: compassOf(bearing),
      shared: isShared,
      street,
      normal,
    };
  });
  sides.sort((p, q) => p.index - q.index);

  // The street side is the side nearest to a road. A corner house can have a
  // second one next to it, if that road is about as near; the back of the
  // house never counts, even with a lane or path behind it.
  const byDistance = sides
    .filter((w) => w.street !== undefined && w.street <= STREET_RANGE)
    .sort((p, q) => (p.street ?? 0) - (q.street ?? 0));
  const [front, second] = byDistance;
  const streetSides = new Set(front ? [front] : []);
  if (
    front?.street !== undefined &&
    second?.street !== undefined &&
    second.street <= front.street + CORNER_MARGIN &&
    dot(front.normal, second.normal) > -0.5
  ) {
    streetSides.add(second);
  }
  return sides.map((w) => {
    const isStreet = streetSides.has(w);
    return {
      index: w.index,
      ...(w.edges > 1 ? { edges: w.edges } : {}),
      facing: w.facing,
      length: Math.round(w.length * 100) / 100,
      kind: w.shared ? "shared" : isStreet ? "street" : "other",
      ...(w.street !== undefined && w.street <= STREET_RANGE
        ? { streetDistance: Math.round(w.street * 10) / 10 }
        : {}),
    };
  });
}

/**
 * What a side of the house is to the people living in it (#61): the street
 * side, a wall shared with the neighbours, the garden side (opposite the street,
 * when the house has a garden), the back (opposite the street, without a
 * garden), or just a side.
 */
export type FacadeRole = "street" | "shared" | "garden" | "back" | "side";

const COMPASS_BEARING = (c: Compass) => COMPASS.indexOf(c) * 45;
const bearingGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/** True if the outside areas include a garden, the person's own or shared. */
export function hasGarden(outdoor: readonly OutdoorArea[] | undefined): boolean {
  return (outdoor ?? []).some((area) => area.kind === "garden");
}

/**
 * The role of every side, in the same order as the sides. A side counts as the
 * garden side or the back when it faces away from every street side (more than
 * 135 degrees off); without a street side there is no back either.
 */
export function facadeRoles(
  facades: readonly SiteFacade[],
  options: { garden?: boolean } = {},
): FacadeRole[] {
  const streets = facades.filter((f) => f.kind === "street").map((f) => COMPASS_BEARING(f.facing));
  return facades.map((f) => {
    if (f.kind === "street") return "street";
    if (f.kind === "shared") return "shared";
    const bearing = COMPASS_BEARING(f.facing);
    if (streets.length > 0 && streets.every((s) => bearingGap(s, bearing) > 135)) {
      return options.garden ? "garden" : "back";
    }
    return "side";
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
    if (
      facade.edges !== undefined &&
      (typeof facade.edges !== "number" ||
        !Number.isInteger(facade.edges) ||
        facade.edges < 1 ||
        facade.edges > corners)
    ) {
      problems.push(`${at}.edges must be a whole number of walls, at least 1`);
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
