import {
  breakersFor,
  devicePosition,
  isDead,
  moduleLabel,
  routesOnFloor,
  type House,
  type Point,
  type Route,
} from "@domusvox/core";
import { feedParts, planBoxes, type FeedKind } from "../fuse-box/parts.ts";

/** What a point in the electrical layer is, for its symbol and the legend. */
export type PointKind = Exclude<FeedKind, "room"> | "box";

/** The order of the legend. */
export const POINT_KINDS: readonly PointKind[] = ["socket", "light", "switch", "appliance", "box"];

/** One point of the electrical layer: a socket, light, switch, appliance or fuse box in the plan. */
export interface PowerPoint {
  readonly id: string;
  readonly kind: PointKind;
  readonly roomId: string;
  readonly roomName: string;
  /** Where it is on the plan, in metres. */
  readonly at: Point;
  /** "Socket 2, Kitchen" style words come from the caller; this is the name given in the plan. */
  readonly name?: string;
  readonly what?: string;
  readonly number: number;
  /** The labels of the breakers that feed it, e.g. ["F3"]; empty when none is entered. */
  readonly breakers: readonly string[];
}

const middle = (corners: readonly Point[]): Point => {
  if (corners.length === 0) return { x: 0, y: 0 };
  const sum = corners.reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y }), { x: 0, y: 0 });
  return { x: sum.x / corners.length, y: sum.y / corners.length };
};

/** The points of the electrical layer on one floor, in the order of the rooms. */
export function powerPoints(house: House, floorId: string, language: string): PowerPoint[] {
  const rooms = new Set(
    house.apartment.rooms.filter((r) => r.floorId === floorId).map((r) => r.id),
  );
  const furniture = new Map((house.apartment.furniture ?? []).map((f) => [f.id, f]));
  const devices = new Map(house.household.devices.map((d) => [d.id, d]));
  const where = (id: string): Point | undefined => {
    const piece = furniture.get(id);
    if (piece) return middle(piece.footprint);
    const device = devices.get(id);
    return device ? devicePosition(house, device) : undefined;
  };
  const labels = (id: string) => breakersFor(house, id).map((m) => moduleLabel(house, m));
  const points: PowerPoint[] = [];
  for (const part of feedParts(house, language)) {
    if (part.kind === "room" || !rooms.has(part.roomId)) continue;
    const at = where(part.id);
    if (!at) continue;
    points.push({
      id: part.id,
      kind: part.kind,
      roomId: part.roomId,
      roomName: part.roomName,
      at,
      number: part.number,
      breakers: labels(part.id),
      ...(part.name && { name: part.name }),
      ...(part.what && { what: part.what }),
    });
  }
  planBoxes(house, language)
    .filter((b) => rooms.has(b.roomId))
    .forEach((box, i) => {
      const at = where(box.id);
      if (at)
        points.push({
          id: box.id,
          kind: "box",
          roomId: box.roomId,
          roomName: box.roomName,
          at,
          number: i + 1,
          breakers: [],
          ...(box.name && { name: box.name }),
        });
    });
  return points;
}

/** How many points of each kind, for the legend; kinds without points are left out. */
export function countByKind(points: readonly PowerPoint[]): [PointKind, number][] {
  return POINT_KINDS.map((k): [PointKind, number] => [
    k,
    points.filter((p) => p.kind === k).length,
  ]).filter(([, n]) => n > 0);
}

/** The points without power while the modules in `dead` are off. */
export function deadPoints(
  house: House,
  points: readonly PowerPoint[],
  dead: ReadonlySet<string>,
): Set<string> {
  if (dead.size === 0) return new Set();
  return new Set(points.filter((p) => isDead(house, p.id, dead) === true).map((p) => p.id));
}

/** The electrical lines drawn in the plan on this floor: where not to drill. */
export function powerLines(house: House, floorId: string): Route[] {
  return routesOnFloor(house, floorId).filter((r) => r.kind === "electrical");
}
