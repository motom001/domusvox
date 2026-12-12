/**
 * How far it is to walk to help (#769, #770, #771): from every point of the
 * house the seconds to the nearest fire extinguisher, manual call point or
 * defibrillator, over doors, hallways and stairs (#772). Shown as rings like
 * the Wi-Fi coverage: 20, 40, 60 and 90 seconds, lighter further out.
 *
 * ASR A2.2 asks a workplace to have a fire extinguisher within about 20 m of
 * walking from anywhere; at a calm walking pace that is the first ring. A
 * defibrillator helps most when the first shock comes within a few minutes,
 * so its way there and back should stay short. In a home none of this is
 * required; the rings show where help is near and where it is far.
 */
import type { Furniture, House, Point } from "./model.ts";
import { roomsAt, walkGraph, WALK_SPEED, type Place } from "./walking.ts";

/** What can be reached: fire extinguishers, manual call points, defibrillators. */
export const REACH_KINDS = ["extinguisher", "callPoint", "defibrillator"] as const;
export type ReachKind = (typeof REACH_KINDS)[number];

/** The rings, in seconds of walking. */
export const REACH_RINGS = [20, 40, 60, 90] as const;

const ELEMENTS: Record<ReachKind, readonly string[]> = {
  extinguisher: ["safety:fire_extinguisher"],
  callPoint: ["safety:manual_call_point"],
  defibrillator: ["safety:defibrillator"],
};
const CATEGORIES: Record<ReachKind, readonly string[]> = {
  extinguisher: ["fireExtinguisher"],
  callPoint: ["callPoint"],
  defibrillator: ["defibrillator"],
};

/** Whether a piece of furniture is one of the kind: by its package element or its category. */
export function isReachSource(
  kind: ReachKind,
  item: Pick<Furniture, "category" | "element">,
): boolean {
  return (
    (item.element !== undefined && ELEMENTS[kind].includes(item.element)) ||
    CATEGORIES[kind].includes(item.category)
  );
}

/** Where each piece of the kind stands: its floor and the middle of its footprint. */
export function reachSources(house: House, kind: ReachKind): Place[] {
  const floorOf = new Map(house.apartment.rooms.map((r) => [r.id, r.floorId]));
  return (house.apartment.furniture ?? []).flatMap((f) => {
    const floorId = floorOf.get(f.roomId);
    if (!floorId || f.footprint.length === 0 || !isReachSource(kind, f)) return [];
    const n = f.footprint.length;
    const point = {
      x: f.footprint.reduce((s, p) => s + p.x, 0) / n,
      y: f.footprint.reduce((s, p) => s + p.y, 0) / n,
    };
    return [{ floorId, point }];
  });
}

const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/**
 * Seconds from any place to the nearest of the sources, walking; undefined
 * where none can be reached (no door, no stair drawn). Worked out once for all
 * sources, so asking many places (a grid over the plan) stays quick.
 */
export function reachField(
  house: House,
  sources: readonly Place[],
): (place: Place) => number | undefined {
  const graph = walkGraph(house);
  // The best time to each point of the way, over all sources.
  const best = new Map<string, number>();
  const direct: { place: Place; rooms: readonly string[] }[] = [];
  for (const source of sources) {
    direct.push({ place: source, rooms: roomsAt(house, source) });
    for (const [id, t] of graph.run(source).seconds) {
      if (t < (best.get(id) ?? Infinity)) best.set(id, t);
    }
  }
  const byRoom = new Map<string, { point: Point; seconds: number }[]>();
  for (const n of graph.nodes) {
    const t = best.get(n.id);
    if (t === undefined) continue;
    for (const r of n.rooms)
      byRoom.set(r, [...(byRoom.get(r) ?? []), { point: n.point, seconds: t }]);
  }
  return (place) => {
    const rooms = roomsAt(house, place);
    let out: number | undefined;
    const take = (t: number) => {
      if (out === undefined || t < out) out = t;
    };
    for (const d of direct) {
      if (d.place.floorId === place.floorId && d.rooms.some((r) => rooms.includes(r)))
        take(dist(d.place.point, place.point) / WALK_SPEED);
    }
    for (const r of rooms) {
      for (const n of byRoom.get(r) ?? [])
        take(n.seconds + dist(n.point, place.point) / WALK_SPEED);
    }
    return out;
  };
}

/** Which ring a time falls in: 0 for the first (up to 20 s), … 3 for the last; undefined beyond. */
export function reachRing(seconds: number | undefined): number | undefined {
  if (seconds === undefined) return undefined;
  const i = REACH_RINGS.findIndex((limit) => seconds <= limit);
  return i < 0 ? undefined : i;
}
