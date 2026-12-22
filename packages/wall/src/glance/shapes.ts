/**
 * The lines of the glance view (#850): the floor as a few glowing strokes,
 * worked out from the house model. Everything here is plain geometry in plan
 * metres; the view turns it into SVG.
 */
import {
  boundingRect,
  furnitureInRoom,
  openingsOnFloor,
  pointInPolygon,
  roomOutline,
  roomsOnFloor,
  wallsOnFloor,
  type Furniture,
  type House,
  type Opening,
  type Point,
  type Rect,
  type Room,
} from "@domusvox/core";

export interface Segment {
  readonly a: Point;
  readonly b: Point;
}

const mix = (a: Point, b: Point, at: number): Point => ({
  x: a.x + (b.x - a.x) * at,
  y: a.y + (b.y - a.y) * at,
});
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
export const middleOf = (o: Opening): Point => mix(o.start, o.end, 0.5);

/** How far an opening may lie off a wall line and still cut it, in metres. */
const ON_WALL = 0.35;
/** The step at which a wall is asked whether it has rooms on both sides, in metres. */
const STEP = 0.1;

/** The parts of a line that no opening takes away. */
export function withoutOpenings(line: Segment, openings: readonly Opening[]): Segment[] {
  const length = distance(line.a, line.b);
  if (length < 0.01) return [];
  const ux = (line.b.x - line.a.x) / length;
  const uy = (line.b.y - line.a.y) / length;
  const along = (p: Point) => (p.x - line.a.x) * ux + (p.y - line.a.y) * uy;
  const off = (p: Point) => Math.abs((p.x - line.a.x) * -uy + (p.y - line.a.y) * ux);
  const gaps = openings
    .filter((o) => off(o.start) < ON_WALL && off(o.end) < ON_WALL)
    .map((o) => {
      const from = along(o.start);
      const to = along(o.end);
      return [Math.max(0, Math.min(from, to)), Math.min(length, Math.max(from, to))] as const;
    })
    // An opening across the line only touches it; it takes nothing away.
    .filter(([from, to]) => to - from > 0.05)
    .sort((p, q) => p[0] - q[0]);
  const parts: Segment[] = [];
  let at = 0;
  for (const [from, to] of [...gaps, [length, length] as const]) {
    if (from - at > 0.02) {
      parts.push({ a: mix(line.a, line.b, at / length), b: mix(line.a, line.b, from / length) });
    }
    at = Math.max(at, to);
  }
  return parts;
}

export interface WallLines {
  /** Between the house and the open air. */
  readonly outer: readonly Segment[];
  /** Between two rooms. */
  readonly inner: readonly Segment[];
}

/**
 * The walls of a floor as lines, with gaps where doors and windows are. A plan
 * without walls (drawn as rooms only) gets them from the room outlines. A part
 * with a room on both sides is an inner one, whatever the scan said.
 */
export function wallLines(house: House, floorId: string): WallLines {
  const rooms = roomsOnFloor(house, floorId).map((r) => roomOutline(r));
  const openings = openingsOnFloor(house, floorId);
  const walls = wallsOnFloor(house, floorId);
  const lines =
    walls.length > 0
      ? walls.map((w) => ({ a: w.start, b: w.end, reach: (w.thickness ?? 0) / 2 + 0.35 }))
      : rooms.flatMap((outline) =>
          outline.map((a, i) => ({ a, b: outline[(i + 1) % outline.length] ?? a, reach: 0.35 })),
        );
  const outer: Segment[] = [];
  const inner: Segment[] = [];
  const covered = (p: Point) => rooms.some((outline) => pointInPolygon(p, outline));
  for (const line of lines) {
    for (const part of withoutOpenings(line, openings)) {
      const length = distance(part.a, part.b);
      const nx = (-(part.b.y - part.a.y) / length) * line.reach;
      const ny = ((part.b.x - part.a.x) / length) * line.reach;
      const steps = Math.max(1, Math.round(length / STEP));
      const between = Array.from({ length: steps }, (_, i) => {
        const p = mix(part.a, part.b, (i + 0.5) / steps);
        return covered({ x: p.x + nx, y: p.y + ny }) && covered({ x: p.x - nx, y: p.y - ny });
      });
      let from = 0;
      for (let i = 1; i <= steps; i++) {
        if (i < steps && between[i] === between[from]) continue;
        (between[from] ? inner : outer).push({
          a: mix(part.a, part.b, from / steps),
          b: mix(part.a, part.b, i / steps),
        });
        from = i;
      }
    }
  }
  return { outer, inner };
}

/** Which way is out of the room through this opening, as a unit vector. */
export function outwards(opening: Opening, room: Room | undefined): Point {
  const length = distance(opening.start, opening.end) || 1;
  const n = {
    x: -(opening.end.y - opening.start.y) / length,
    y: (opening.end.x - opening.start.x) / length,
  };
  if (!room) return n;
  const m = middleOf(opening);
  const outline = roomOutline(room);
  const inside = pointInPolygon({ x: m.x + n.x * 0.3, y: m.y + n.y * 0.3 }, outline);
  return inside ? { x: -n.x, y: -n.y } : n;
}

/** A point well inside the room: the middle of its outline, else of its box. */
export function roomMiddle(room: Room): Point {
  const { x, y, width, depth } = room.area;
  const box = { x: x + width / 2, y: y + depth / 2 };
  const outline = roomOutline(room);
  if (pointInPolygon(box, outline)) return box;
  const mean = {
    x: outline.reduce((s, p) => s + p.x, 0) / outline.length,
    y: outline.reduce((s, p) => s + p.y, 0) / outline.length,
  };
  if (pointInPolygon(mean, outline)) return mean;
  const first = outline[0] ?? box;
  return mix(first, mean, 0.3);
}

/** The space the picture needs, the same for every floor, so switching floors keeps its size. */
export function houseBounds(house: House): Rect {
  const points = house.apartment.rooms.flatMap((r) => [...roomOutline(r)]);
  return points.length > 0 ? boundingRect(points) : { x: 0, y: 0, width: 10, depth: 8 };
}

export type Place = (p: Point) => Point;

export interface Frame {
  /** Left, top, width and depth of the picture in turned metres. */
  readonly box: Rect;
  readonly place: Place;
}

/** The picture's frame around a part of the plan; upright screens turn a wide plan by 90°. */
export function frameOf(area: Rect, pad: number, turned: boolean): Frame {
  const { x, y, width, depth } = area;
  return turned
    ? {
        box: { x: -pad, y: -pad, width: depth + 2 * pad, depth: width + 2 * pad },
        place: (p) => ({ x: y + depth - p.y, y: p.x - x }),
      }
    : {
        box: { x: -pad, y: -pad, width: width + 2 * pad, depth: depth + 2 * pad },
        place: (p) => ({ x: p.x - x, y: p.y - y }),
      };
}

/** True if turning the plan makes it clearly larger on this screen. */
export function betterTurned(area: Rect, width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  const scale = (w: number, d: number) => Math.min(width / w, height / d);
  return scale(area.depth + 1, area.width + 1) > scale(area.width + 1, area.depth + 1) * 1.15;
}

const round = (v: number) => String(Math.round(v * 1000) / 1000);
export const at = (p: Point) => `${round(p.x)} ${round(p.y)}`;

/** Straight lines through points as an SVG path. */
export function linePath(points: readonly Point[], place: Place, closed = false): string {
  if (points.length === 0) return "";
  return `M${points.map((p) => at(place(p))).join("L")}${closed ? "z" : ""}`;
}

export const segmentsPath = (segments: readonly Segment[], place: Place) =>
  segments.map((s) => linePath([s.a, s.b], place)).join("");

/** A smooth line through points as an SVG path. */
export function curvePath(points: readonly Point[], place: Place): string {
  const p = points.map(place);
  return p.reduce((path, q, i) => {
    if (i === 0) return `M${at(q)}`;
    const before = p[i - 2] ?? p[i - 1] ?? q;
    const from = p[i - 1] ?? q;
    const next = p[i + 1] ?? q;
    const c1 = { x: from.x + (q.x - before.x) / 6, y: from.y + (q.y - before.y) / 6 };
    const c2 = { x: q.x - (next.x - from.x) / 6, y: q.y - (next.y - from.y) / 6 };
    return `${path}C${at(c1)} ${at(c2)} ${at(q)}`;
  }, "");
}

/** A piece's outline and the strokes that tell what it is (pillows, a backrest, a basin). */
export function furniturePaths(piece: Furniture, place: Place): string {
  const [p0, p1, , p3] = piece.footprint;
  if (!p0 || !p1 || !p3 || piece.footprint.length !== 4) {
    return linePath(piece.footprint, place, true);
  }
  // u runs along the back edge, v from the back to the front.
  const spot = (u: number, v: number): Point => ({
    x: p0.x + (p1.x - p0.x) * u + (p3.x - p0.x) * v,
    y: p0.y + (p1.y - p0.y) * u + (p3.y - p0.y) * v,
  });
  const w = distance(p0, p1) || 1;
  const d = distance(p0, p3) || 1;
  /** A rounded box between two corners of the piece, radius in metres. */
  const box = (u0: number, v0: number, u1: number, v1: number, radius: number) => {
    const r = Math.min(radius, ((u1 - u0) * w) / 2, ((v1 - v0) * d) / 2);
    const ru = r / w;
    const rv = r / d;
    const s = (u: number, v: number) => at(place(spot(u, v)));
    return (
      `M${s(u0 + ru, v0)}L${s(u1 - ru, v0)}Q${s(u1, v0)} ${s(u1, v0 + rv)}` +
      `L${s(u1, v1 - rv)}Q${s(u1, v1)} ${s(u1 - ru, v1)}` +
      `L${s(u0 + ru, v1)}Q${s(u0, v1)} ${s(u0, v1 - rv)}` +
      `L${s(u0, v0 + rv)}Q${s(u0, v0)} ${s(u0 + ru, v0)}z`
    );
  };
  const stroke = (u0: number, v0: number, u1: number, v1: number) =>
    linePath([spot(u0, v0), spot(u1, v1)], place);
  switch (piece.category) {
    case "sofa":
      return (
        box(0, 0, 1, 1, 0.2) +
        box(0.1, 0.28, 0.9, 1, 0.1) +
        (w > 1.4 ? stroke(0.5, 0.28, 0.5, 1) : "")
      );
    case "chair":
      return box(0, 0, 1, 1, 0.12);
    case "bed":
      return (
        box(0, 0, 1, 1, 0.08) +
        (w > 1.3
          ? box(0.06, 0.04, 0.47, 0.24, 0.1) + box(0.53, 0.04, 0.94, 0.24, 0.1)
          : box(0.12, 0.04, 0.88, 0.24, 0.1)) +
        stroke(0, 0.34, 1, 0.34)
      );
    case "table":
      return box(0, 0, 1, 1, 0.08);
    case "bathtub":
      return box(0, 0, 1, 1, 0.06) + box(0.09, 0.14, 0.91, 0.86, 0.26);
    case "sink":
      return box(0, 0, 1, 1, 0.08) + box(0.18, 0.25, 0.82, 0.85, 0.15);
    case "toilet":
      return box(0.05, 0, 0.95, 0.28, 0.04) + box(0.08, 0.28, 0.92, 1, 0.2);
    case "washerDryer":
    case "stove":
    case "oven":
      return box(0, 0, 1, 1, 0.04) + box(0.2, 0.2, 0.8, 0.8, 0.3);
    default:
      return box(0, 0, 1, 1, 0.03);
  }
}

/** What stands in a room and is worth a line: nothing on the ceiling, no sockets or switches. */
export function drawnFurniture(house: House, roomId: string): Furniture[] {
  return furnitureInRoom(house, roomId).filter(
    (f) =>
      f.element?.startsWith("electrical:") !== true && !/alarm|socket|switch/iu.test(f.category),
  );
}
