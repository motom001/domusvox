/**
 * Fits the rooms of a floor into the building outline (from the address
 * assistant): turns them onto the building's axes, moves them inside, and
 * tells the four possible turns apart by where the windows are. Windows lie
 * on outside walls, and the sides of the house may say how many windows each
 * floor has there.
 */
import {
  boundingRect,
  distanceToPolygon,
  extentOutline,
  openRing,
  pointInPolygon,
  roomOutline,
  roomsOnFloor,
  type House,
  type Point,
} from "@domusvox/core";
import { mm, rotate, toSegment } from "./geometry.ts";
import { turnAfter } from "./house.ts";

/** Turn about the origin (radians, as `rotate` turns), then move. */
export interface Transform {
  readonly angle: number;
  readonly offset: Point;
}

export const applyTransform = ({ angle, offset }: Transform) => {
  return (p: Point): Point => {
    const r = rotate(p, angle);
    return { x: mm(r.x + offset.x), y: mm(r.y + offset.y) };
  };
};

/** What is fitted: room outlines and the middle of every window. */
export interface FitInput {
  readonly outlines: readonly (readonly Point[])[];
  readonly windows: readonly Point[];
}

/** The building: its outline, the part the apartment covers, and windows counted per side. */
export interface FitTarget {
  /** The whole building outline (outer faces of the outside walls). */
  readonly outline: readonly Point[];
  /** Where the rooms must lie; the whole outline if not given. */
  readonly area?: readonly Point[];
  /** Windows counted on a side: the side's corners along the outline and how many there are. */
  readonly sides?: readonly { readonly points: readonly Point[]; readonly windows: number }[];
}

export interface Fit {
  readonly transform: Transform;
  /** Lower is better: metres outside, window distance and window count mismatch. */
  readonly score: number;
  /** Quarter turn of this option (0 to 3), relative to the building's long side. */
  readonly turn: number;
}

/** Typical thickness of an outside wall: room outlines lie this far inside the building outline. */
const OUTER_WALL = 0.35;
/** A window counts for a side when it lies this close to it. */
const ON_SIDE = 1;

/** Direction of the longest edge among the outlines, in radians. */
function mainAngle(outlines: readonly (readonly Point[])[]): number {
  let best = 0;
  let bestLength = 0;
  for (const outline of outlines) {
    const ring = openRing(outline);
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length] ?? a;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length > bestLength) {
        bestLength = length;
        best = Math.atan2(b.y - a.y, b.x - a.x);
      }
    });
  }
  return best;
}

const mean = (values: readonly number[]) =>
  values.length === 0 ? 0 : values.reduce((s, v) => s + v, 0) / values.length;

/** Distance from a point to the nearest edge of a polygon, inside or out. */
function distanceToEdge(point: Point, polygon: readonly Point[]): number {
  const ring = openRing(polygon);
  return Math.min(
    ...ring.map((a, i) => toSegment(point, a, ring[(i + 1) % ring.length] ?? a).distance),
  );
}

function score(points: FitInput, target: FitTarget, area: readonly Point[]): number {
  // Corners outside the apartment's part of the building, in metres.
  const corners = points.outlines.flat();
  const outside = mean(corners.map((p) => distanceToPolygon(p, area)));
  // Windows belong on the outside walls.
  const windowGap = mean(points.windows.map((w) => distanceToEdge(w, target.outline)));
  // Windows per side, where the person counted them.
  let mismatch = 0;
  for (const side of target.sides ?? []) {
    const near = points.windows.filter((w) =>
      side.points.some((a, i) => {
        const b = side.points[i + 1];
        return b !== undefined && toSegment(w, a, b).distance <= ON_SIDE;
      }),
    ).length;
    mismatch += Math.abs(near - side.windows);
  }
  return 3 * outside + windowGap + 0.5 * mismatch;
}

/**
 * The four ways to put the rooms into the building, one per quarter turn,
 * best first. Each turn is moved to the place inside the outline where it
 * fits best (centred, or against the sides and corners).
 */
export function fitToOutline(input: FitInput, target: FitTarget): Fit[] {
  const area = target.area && target.area.length >= 3 ? target.area : target.outline;
  if (openRing(target.outline).length < 3 || input.outlines.length === 0) return [];
  const building = mainAngle([target.outline]);
  const own = mainAngle(input.outlines);
  // Work in the building's frame, where its long side runs along x.
  const toFrame = (p: Point) => rotate(p, -building);
  const box = boundingRect(openRing(area).map(toFrame));
  const fits: Fit[] = [];
  for (let turn = 0; turn < 4; turn++) {
    const angle = building - own + (turn * Math.PI) / 2;
    const turned = (p: Point) => toFrame(rotate(p, angle));
    const rooms = boundingRect(input.outlines.flat().map(turned));
    // Candidate positions: left, middle or right, and top, middle or bottom of the area.
    const xs = [
      box.x + OUTER_WALL - rooms.x,
      box.x + (box.width - rooms.width) / 2 - rooms.x,
      box.x + box.width - OUTER_WALL - rooms.width - rooms.x,
    ];
    const ys = [
      box.y + OUTER_WALL - rooms.y,
      box.y + (box.depth - rooms.depth) / 2 - rooms.y,
      box.y + box.depth - OUTER_WALL - rooms.depth - rooms.y,
    ];
    let best: Fit | undefined;
    for (const dx of xs) {
      for (const dy of ys) {
        // Back from the frame to the plan: the shift turns with the building.
        const transform = { angle, offset: rotate({ x: dx, y: dy }, building) };
        const move = applyTransform(transform);
        const moved: FitInput = {
          outlines: input.outlines.map((o) => o.map(move)),
          windows: input.windows.map(move),
        };
        const s = score(moved, target, area);
        if (!best || s < best.score) best = { transform, score: s, turn };
      }
    }
    if (best) fits.push(best);
  }
  return fits.sort((a, b) => a.score - b.score);
}

/** The rooms of a floor and their windows, as input for `fitToOutline`. */
export function floorInput(house: House, floorId: string): FitInput {
  const rooms = roomsOnFloor(house, floorId);
  const ids = new Set(rooms.map((r) => r.id));
  const windows = (house.apartment.openings ?? [])
    .filter((o) => o.kind === "window" && o.roomIds.some((id) => ids.has(id)))
    .map((o) => ({ x: (o.start.x + o.end.x) / 2, y: (o.start.y + o.end.y) / 2 }));
  return { outlines: rooms.map(roomOutline), windows };
}

/** The building outline, the apartment's part of it and the windows counted per side on a floor. */
export function houseTarget(house: House, floorId: string): FitTarget | undefined {
  const site = house.building.site;
  if (!site || openRing(site.outline).length < 3) return undefined;
  const ring = openRing(site.outline);
  const level = house.building.floors.find((f) => f.id === floorId)?.level ?? 0;
  const sides = (site.facades ?? [])
    .filter((f) => f.openings !== undefined)
    .map((f) => ({
      points: Array.from(
        { length: (f.edges ?? 1) + 1 },
        (_, i) => ring[(f.index + i) % ring.length] ?? { x: 0, y: 0 },
      ),
      windows: (f.openings ?? []).filter((o) => o.kind === "window" && o.level === level).length,
    }));
  const extent = house.apartment.extent;
  const area = extent ? extentOutline(site.outline, extent) : undefined;
  return {
    outline: site.outline,
    ...(area && area.length >= 3 ? { area } : {}),
    ...(sides.length > 0 ? { sides } : {}),
  };
}

/** Moves and turns all rooms of a floor with their walls, openings and placed devices. */
export function transformFloor(house: House, floorId: string, transform: Transform): House {
  const move = applyTransform(transform);
  const ids = new Set(roomsOnFloor(house, floorId).map((r) => r.id));
  const own = (part: { floorId: string }) => part.floorId === floorId;
  return {
    ...house,
    apartment: {
      ...house.apartment,
      rooms: house.apartment.rooms.map((r) => {
        if (!ids.has(r.id)) return r;
        const outline = roomOutline(r).map(move);
        return {
          ...r,
          outline,
          area: boundingRect(outline),
          ...turnAfter(r.scanTurn, (transform.angle * 180) / Math.PI),
        };
      }),
      ...(house.apartment.walls && {
        walls: house.apartment.walls.map((w) =>
          own(w) ? { ...w, start: move(w.start), end: move(w.end) } : w,
        ),
      }),
      ...(house.apartment.openings && {
        openings: house.apartment.openings.map((o) =>
          own(o) ? { ...o, start: move(o.start), end: move(o.end) } : o,
        ),
      }),
      ...(house.apartment.furniture && {
        furniture: house.apartment.furniture.map((f) =>
          ids.has(f.roomId) ? { ...f, footprint: f.footprint.map(move) } : f,
        ),
      }),
    },
    household: {
      ...house.household,
      devices: house.household.devices.map((d) =>
        ids.has(d.roomId) && d.position ? { ...d, position: move(d.position) } : d,
      ),
    },
  };
}

/** True if every room corner of the floor lies inside the building outline (with a little slack). */
export function insideOutline(house: House, floorId: string, slack = 0.2): boolean {
  const outline = house.building.site?.outline;
  if (!outline) return false;
  return roomsOnFloor(house, floorId)
    .flatMap(roomOutline)
    .every((p) => pointInPolygon(p, outline) || distanceToPolygon(p, outline) <= slack);
}
