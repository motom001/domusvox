/**
 * Checks the rooms against the outside of the house (#63): do the scanned or
 * drawn rooms fit the outline, the part of the floor that is the apartment,
 * and the windows counted on its sides? Findings are hints with numbers, for
 * the person to decide; nothing is changed automatically.
 */

import { extentArea, extentOutline } from "./extent.ts";
import {
  isPlotFloor,
  roomOutline,
  roomsOnFloor,
  type House,
  type Point,
  type Room,
} from "./model.ts";
import {
  compassOf,
  distanceToPolygon,
  openRing,
  pointInPolygon,
  polygonArea,
  type Compass,
} from "./site.ts";

export type FindingCode =
  | "rooms-larger-than-floor"
  | "rooms-much-smaller"
  | "room-longer-than-house"
  | "fewer-windows"
  | "more-windows"
  | "room-outside"
  | "side-not-filled";

export interface Finding {
  readonly code: FindingCode;
  readonly floorId: string;
  /** The room concerned, if the finding is about one room. */
  readonly roomId?: string;
  /** What was measured in the rooms (m², m or a count). */
  readonly rooms: number;
  /** What the outside of the house allows or suggests (m², m or a count). */
  readonly house: number;
  /**
   * For a finding about one side of the house: which way that side faces. For
   * a room outside the house: on which side it sticks out.
   */
  readonly facing?: Compass;
}

/** Usual thickness of outside walls in metres, for the area that is left inside. */
export const OUTER_WALL = 0.4;
/**
 * Rooms drawn along the outer walls can come out a little larger than the
 * outline (wall thickness, rounding); only beyond this share is a room
 * probably doubled or overlapping.
 */
export const OVER_SHARE = 1.05;
/** Below this share of the inside area, rooms are probably missing. */
export const MISSING_SHARE = 0.6;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** A room reaching further than this beyond the outline is reported (metres). */
export const OUTSIDE_SLACK = 0.5;
/** Sides shorter than this are not checked on their own (metres). */
const MIN_SIDE = 2;
/** Room edges this far inside a side count as along it (metres). */
const ALONG = 1;
/** A side is reported when the rooms along it leave more than this uncovered (metres). */
const SIDE_GAP = 1;

/** The point of a polygon's edges nearest to `p`. */
function nearestOnRing(p: Point, ring: readonly Point[]): Point {
  let best = ring[0] ?? p;
  let bestDistance = Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    const q = { x: a.x + dx * t, y: a.y + dy * t };
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bestDistance) {
      bestDistance = d;
      best = q;
    }
  });
  return best;
}

/**
 * How far the furthest corner of a room lies outside the outline (0 if
 * inside), and on which side of the house: the way from the outline out to it.
 */
function beyond(room: Room, outline: readonly Point[]): { distance: number; facing?: Compass } {
  let distance = 0;
  let facing: Compass | undefined;
  for (const p of roomOutline(room)) {
    if (pointInPolygon(p, outline)) continue;
    const d = distanceToPolygon(p, outline);
    if (d <= distance) continue;
    distance = d;
    const q = nearestOnRing(p, openRing(outline));
    // Plan y runs south: a way out with negative y points north (bearing 0).
    facing = compassOf((Math.atan2(p.x - q.x, -(p.y - q.y)) * 180) / Math.PI);
  }
  return facing ? { distance, facing } : { distance };
}

/**
 * For each outside side of `area` that is long enough: its length, which way
 * it faces, and how much of it the rooms cover (room edges running along it,
 * up to a metre inside). Sides where no room comes close are left out: they
 * may be a stairwell or a neighbour's part.
 */
function sideCover(
  area: readonly Point[],
  outline: readonly Point[],
  rooms: readonly Room[],
): { length: number; covered: number; facing: Compass }[] {
  const ring = openRing(area);
  const signed = ring.reduce((s, p, i) => {
    const q = ring[(i + 1) % ring.length] ?? p;
    return s + p.x * q.y - q.x * p.y;
  }, 0);
  const result: { length: number; covered: number; facing: Compass }[] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < MIN_SIDE) return;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    // Only outside walls: not the cut where the apartment's part of a floor ends.
    if (distanceToPolygon(mid, outline) > 0.05) return;
    const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    // Into the building: left of the side when the ring runs clockwise on the plan (y down).
    const inward = signed > 0 ? { x: -u.y, y: u.x } : { x: u.y, y: -u.x };
    const spans: [number, number][] = [];
    for (const room of rooms) {
      const points = openRing(roomOutline(room));
      points.forEach((p, k) => {
        const q = points[(k + 1) % points.length] ?? p;
        const d = { x: q.x - p.x, y: q.y - p.y };
        const l = Math.hypot(d.x, d.y);
        if (l < 0.1 || Math.abs(u.x * d.y - u.y * d.x) / l > 0.14) return;
        const depth = (r: Point) => (r.x - a.x) * inward.x + (r.y - a.y) * inward.y;
        if (Math.max(depth(p), depth(q)) > ALONG || Math.min(depth(p), depth(q)) < -ALONG) return;
        const s = (r: Point) => (r.x - a.x) * u.x + (r.y - a.y) * u.y;
        const from = Math.max(0, Math.min(s(p), s(q)));
        const to = Math.min(length, Math.max(s(p), s(q)));
        if (to > from) spans.push([from, to]);
      });
    }
    if (spans.length === 0) return;
    spans.sort((x, y) => x[0] - y[0]);
    let covered = 0;
    let end = 0;
    for (const [from, to] of spans) {
      covered += Math.max(0, to - Math.max(from, end));
      end = Math.max(end, to);
    }
    const bearing = ((Math.atan2(-inward.x, inward.y) * 180) / Math.PI + 360) % 360;
    result.push({ length, covered, facing: compassOf(bearing) });
  });
  return result;
}

function perimeter(points: readonly { x: number; y: number }[]): number {
  const ring = openRing(points);
  return ring.reduce((sum, a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    return sum + Math.hypot(b.x - a.x, b.y - a.y);
  }, 0);
}

/** The longest distance across an outline (its longest diagonal), in metres. */
function span(points: readonly { x: number; y: number }[]): number {
  let best = 0;
  for (const a of points) {
    for (const b of points) best = Math.max(best, Math.hypot(b.x - a.x, b.y - a.y));
  }
  return best;
}

/** Checks every floor of the apartment that already has rooms. */
export function checkPlausibility(house: House): Finding[] {
  const site = house.building.site;
  if (!site || site.outline.length < 3) return [];
  const extent = house.apartment.extent;
  const outer = extent ? extentArea(site.outline, extent) : polygonArea(site.outline);
  // The inside area: minus the outside walls along the outline (roughly, for a band too).
  const inside = Math.max(0, outer - perimeter(site.outline) * OUTER_WALL * (extent ? 0.5 : 1));
  const houseSpan = span(site.outline);
  // The apartment's part of the floor, whose outside sides the rooms should fill.
  const ownPart = extent ? extentOutline(site.outline, extent) : site.outline;
  const own = house.apartment.floorIds;
  // The plot lies round the house, not inside its outline.
  const floors = house.building.floors.filter(
    (f) => !isPlotFloor(f) && (!own || own.includes(f.id)),
  );
  const findings: Finding[] = [];

  for (const floor of floors) {
    const rooms = roomsOnFloor(house, floor.id);
    if (rooms.length === 0) continue;
    const area = rooms.reduce((sum, room) => sum + polygonArea(roomOutline(room)), 0);
    if (area > outer * OVER_SHARE) {
      findings.push({
        code: "rooms-larger-than-floor",
        floorId: floor.id,
        rooms: round1(area),
        house: round1(outer),
      });
    } else if (area < inside * MISSING_SHARE) {
      findings.push({
        code: "rooms-much-smaller",
        floorId: floor.id,
        rooms: round1(area),
        house: round1(inside),
      });
    }
    for (const room of rooms) {
      const length = span(roomOutline(room));
      if (length > houseSpan + 0.5) {
        findings.push({
          code: "room-longer-than-house",
          floorId: floor.id,
          roomId: room.id,
          rooms: round1(length),
          house: round1(houseSpan),
        });
      }
    }
    // Rooms that reach out of the house.
    for (const room of rooms) {
      // Built out on purpose (an oriel, a part over the floor below): said once, not again.
      if (room.overhang) continue;
      const out = beyond(room, site.outline);
      if (out.distance > OUTSIDE_SLACK) {
        findings.push({
          code: "room-outside",
          floorId: floor.id,
          roomId: room.id,
          rooms: round1(out.distance),
          house: 0,
          ...(out.facing ? { facing: out.facing } : {}),
        });
      }
    }
    // Each outside side of the apartment: do the rooms along it fill it?
    for (const side of sideCover(ownPart, site.outline, rooms)) {
      // Outside walls at both ends take some of the length.
      if (side.covered < side.length - 2 * OUTER_WALL - SIDE_GAP) {
        findings.push({
          code: "side-not-filled",
          floorId: floor.id,
          rooms: round1(side.covered),
          house: round1(side.length),
          facing: side.facing,
        });
      }
    }
    // Windows: only when the whole floor is the apartment, so every side counts.
    if (!extent && site.facades?.some((f) => f.openings !== undefined)) {
      const outside = site.facades
        .flatMap((f) => f.openings ?? [])
        .filter((o) => o.kind === "window" && o.level === floor.level).length;
      const scanned = (house.apartment.openings ?? []).filter(
        (o) => o.kind === "window" && o.floorId === floor.id,
      ).length;
      if (scanned < outside) {
        findings.push({ code: "fewer-windows", floorId: floor.id, rooms: scanned, house: outside });
      } else if (outside > 0 && scanned > outside) {
        findings.push({ code: "more-windows", floorId: floor.id, rooms: scanned, house: outside });
      }
    }
  }
  return findings;
}
