/** Small 2D helpers for floor plans. Coordinates in metres, x to the right, y downwards. */

export interface Point {
  readonly x: number;
  readonly y: number;
}

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Rounds to millimetres, so results are stable and readable. */
export const mm = (value: number): number => Math.round(value * 1000) / 1000 + 0;

export function rotate(point: Point, angle: number): Point {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos };
}

/** Area of a polygon (shoelace formula), always positive. */
export function polygonArea(points: readonly Point[]): number {
  let sum = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length] ?? p;
    sum += p.x * q.y - q.x * p.y;
  });
  return Math.abs(sum) / 2;
}

/** Distance from a point to a segment, and where along the segment (0..1) it is closest. */
export function toSegment(point: Point, a: Point, b: Point): { distance: number; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const raw =
    lengthSquared === 0 ? 0 : ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
  const t = Math.min(1, Math.max(0, raw));
  return { distance: distance(point, { x: a.x + t * dx, y: a.y + t * dy }), t: raw };
}

/** Intersection of the infinite lines through a1-a2 and b1-b2, or undefined if parallel. */
export function lineIntersection(a1: Point, a2: Point, b1: Point, b2: Point): Point | undefined {
  const d = (a1.x - a2.x) * (b1.y - b2.y) - (a1.y - a2.y) * (b1.x - b2.x);
  if (Math.abs(d) < 1e-9) return undefined;
  const p = a1.x * a2.y - a1.y * a2.x;
  const q = b1.x * b2.y - b1.y * b2.x;
  return {
    x: (p * (b1.x - b2.x) - (a1.x - a2.x) * q) / d,
    y: (p * (b1.y - b2.y) - (a1.y - a2.y) * q) / d,
  };
}

/** Convex hull (monotone chain), used when walls do not form a closed outline. */
export function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out.at(-2) ?? p, out.at(-1) ?? p, p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** Whether a point lies inside a polygon (even-odd rule). */
export function insidePolygon(point: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  polygon.forEach((a, i) => {
    const b = polygon[(i + polygon.length - 1) % polygon.length] ?? a;
    if (a.y > point.y !== b.y > point.y) {
      const x = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
      if (point.x < x) inside = !inside;
    }
  });
  return inside;
}
