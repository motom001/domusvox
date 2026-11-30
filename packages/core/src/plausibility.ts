/**
 * Checks the rooms against the outside of the house (#63): do the scanned or
 * drawn rooms fit the outline, the part of the floor that is the apartment,
 * and the windows counted on its sides? Findings are hints with numbers, for
 * the person to decide; nothing is changed automatically.
 */

import { extentArea } from "./extent.ts";
import { roomOutline, roomsOnFloor, type House } from "./model.ts";
import { openRing, polygonArea } from "./site.ts";

export type FindingCode =
  | "rooms-larger-than-floor"
  | "rooms-much-smaller"
  | "room-longer-than-house"
  | "fewer-windows"
  | "more-windows";

export interface Finding {
  readonly code: FindingCode;
  readonly floorId: string;
  /** The room concerned, if the finding is about one room. */
  readonly roomId?: string;
  /** What was measured in the rooms (m², m or a count). */
  readonly rooms: number;
  /** What the outside of the house allows or suggests (m², m or a count). */
  readonly house: number;
}

/** Usual thickness of outside walls in metres, for the area that is left inside. */
export const OUTER_WALL = 0.4;
/** Below this share of the inside area, rooms are probably missing. */
export const MISSING_SHARE = 0.6;

const round1 = (n: number) => Math.round(n * 10) / 10;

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
  const own = house.apartment.floorIds;
  const floors = house.building.floors.filter((f) => !own || own.includes(f.id));
  const findings: Finding[] = [];

  for (const floor of floors) {
    const rooms = roomsOnFloor(house, floor.id);
    if (rooms.length === 0) continue;
    const area = rooms.reduce((sum, room) => sum + polygonArea(roomOutline(room)), 0);
    if (area > outer) {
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
