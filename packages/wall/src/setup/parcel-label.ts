/** A point on the map in metres (x east, y south). */
export interface MapPoint {
  readonly x: number;
  readonly y: number;
}

/** True if the point lies inside the polygon (even-odd rule). */
export function inside(point: MapPoint, polygon: readonly MapPoint[]): boolean {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (!a || !b) continue;
    if (a.y > point.y !== b.y > point.y) {
      const x = a.x + ((point.y - a.y) / (b.y - a.y)) * (b.x - a.x);
      if (point.x < x) hit = !hit;
    }
  }
  return hit;
}

/** The distance from a point to the nearest edge of a polygon. */
function edgeDistance(point: MapPoint, polygon: readonly MapPoint[]): number {
  let best = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    const t =
      length === 0
        ? 0
        : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length));
    best = Math.min(best, Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy)));
  }
  return best;
}

/**
 * Where a parcel's number goes (#550): well inside the parcel, away from its
 * edges and off the buildings, so it neither hides a building number nor sits
 * on a boundary. Searches a grid over the parcel; falls back to the middle of
 * its corners when the parcel is too thin to hold a point of the grid.
 */
export function parcelLabelPoint(
  ring: readonly MapPoint[],
  buildings: readonly (readonly MapPoint[])[] = [],
  steps = 24,
): MapPoint {
  const xs = ring.map((p) => p.x);
  const ys = ring.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  let best: { point: MapPoint; score: number } | undefined;
  for (let i = 0; i <= steps; i++) {
    for (let j = 0; j <= steps; j++) {
      const point = {
        x: minX + ((maxX - minX) * (i + 0.5)) / (steps + 1),
        y: minY + ((maxY - minY) * (j + 0.5)) / (steps + 1),
      };
      if (!inside(point, ring)) continue;
      let score = edgeDistance(point, ring);
      for (const building of buildings) {
        if (building.length < 3) continue;
        // On a building: strongly avoided. Next to one: a little less good.
        score -= inside(point, building)
          ? 1000
          : Math.max(0, 3 - edgeDistance(point, building)) * 0.5;
      }
      if (!best || score > best.score) best = { point, score };
    }
  }
  if (best) return best.point;
  const n = Math.max(ring.length, 1);
  return {
    x: ring.reduce((s, p) => s + p.x, 0) / n,
    y: ring.reduce((s, p) => s + p.y, 0) / n,
  };
}
