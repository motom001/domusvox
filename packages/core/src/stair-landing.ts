import type { House, Point, Stair, Wall } from "./model.ts";

/**
 * The free space a stair needs at its start and its arrival (#796): someone stepping on or off
 * must have room to stand, at least 0.8 m deep across the flight, as DIN 18065 asks for a
 * landing. A wall, a door or a railing closer than that is a finding; a passage is open.
 */
export const LANDING_DEPTH = 0.8;

export interface StairLandingProblem {
  readonly stairId: string;
  /** "foot": where one steps on at the bottom; "head": where one steps off at the top. */
  readonly end: "foot" | "head";
  readonly floorId: string;
  /** How deep the free space is, in metres, rounded to centimetres. */
  readonly free: number;
}

const unit = (p: Point): Point => {
  const l = Math.hypot(p.x, p.y) || 1;
  return { x: p.x / l, y: p.y / l };
};

/** Which way someone faces stepping off the stair at `at`, away from the stair. */
function outward(stair: Stair, at: "foot" | "head"): Point {
  const here = stair[at];
  const layout = stair.layout;
  if (!layout || layout.shape === "straight") {
    const other = at === "foot" ? stair.head : stair.foot;
    return unit({ x: here.x - other.x, y: here.y - other.y });
  }
  const a = (layout.rotation * Math.PI) / 180;
  const depthAxis = { x: -Math.sin(a), y: Math.cos(a) };
  const widthAxis = { x: Math.cos(a), y: Math.sin(a) };
  const v = { x: here.x - layout.center.x, y: here.y - layout.center.y };
  const along = v.x * depthAxis.x + v.y * depthAxis.y;
  const across = v.x * widthAxis.x + v.y * widthAxis.y;
  const width = stair.width ?? 1;
  // The side of the footprint the point lies on: its end (depth) or its side (width).
  return Math.abs(along) / layout.depth >= Math.abs(across) / width
    ? { x: depthAxis.x * Math.sign(along || 1), y: depthAxis.y * Math.sign(along || 1) }
    : { x: widthAxis.x * Math.sign(across || 1), y: widthAxis.y * Math.sign(across || 1) };
}

/** Distance along the ray from `from` in `dir` to the wall's face and where it crosses its middle line. */
function hit(from: Point, dir: Point, wall: Wall): { face: number; at: Point } | undefined {
  const e = { x: wall.end.x - wall.start.x, y: wall.end.y - wall.start.y };
  const det = dir.x * -e.y - dir.y * -e.x;
  if (Math.abs(det) < 1e-9) return undefined;
  const d = { x: wall.start.x - from.x, y: wall.start.y - from.y };
  const t = (d.x * -e.y - d.y * -e.x) / det;
  const u = (dir.x * d.y - dir.y * d.x) / det;
  if (t < -0.01 || u < 0 || u > 1) return undefined;
  // Its face: half the wall's thickness before its middle line, as the ray meets it.
  const n = unit({ x: -e.y, y: e.x });
  const slant = Math.abs(dir.x * n.x + dir.y * n.y) || 1;
  return {
    face: Math.max(0, t - (wall.thickness ?? 0) / 2 / slant),
    at: { x: from.x + dir.x * t, y: from.y + dir.y * t },
  };
}

/** Whether a point on a wall lies in one of its passages (an opening without a door). */
function inPassage(house: House, wall: Wall, p: Point): boolean {
  return (house.apartment.openings ?? []).some((o) => {
    if (o.wallId !== wall.id || o.kind !== "opening") return false;
    const len = Math.hypot(o.end.x - o.start.x, o.end.y - o.start.y);
    const s = Math.hypot(p.x - o.start.x, p.y - o.start.y);
    const e = Math.hypot(p.x - o.end.x, p.y - o.end.y);
    return s + e <= len + 0.02;
  });
}

/** How deep the free space is from `from` facing `dir` on a floor, up to `limit` metres. */
function freeDepth(house: House, floorId: string, from: Point, dir: Point, limit: number): number {
  let free = limit;
  for (const wall of house.apartment.walls ?? []) {
    if (wall.floorId !== floorId) continue;
    const crossing = hit(from, dir, wall);
    if (crossing === undefined || crossing.face >= free) continue;
    if (inPassage(house, wall, crossing.at)) continue;
    free = crossing.face;
  }
  return free;
}

/**
 * Stairs without room to step on or off (#796): at the foot on its floor and at the head on
 * the floor it leads to, measured across the flight from its walking line, against walls,
 * railings and doors.
 */
export function stairLandingProblems(house: House): StairLandingProblem[] {
  const out: StairLandingProblem[] = [];
  for (const stair of house.building.stairs ?? []) {
    // A U-shaped stair has two flights side by side; one is under the feet.
    const flight = (stair.width ?? 1) / (stair.layout?.shape === "u-shaped" ? 2 : 1);
    for (const end of ["foot", "head"] as const) {
      const floorId = end === "foot" ? stair.floorId : stair.toFloorId;
      const dir = outward(stair, end);
      const side = { x: -dir.y, y: dir.x };
      const free = Math.min(
        ...[-0.25, 0, 0.25].map((k) =>
          freeDepth(
            house,
            floorId,
            { x: stair[end].x + side.x * k * flight, y: stair[end].y + side.y * k * flight },
            dir,
            LANDING_DEPTH,
          ),
        ),
      );
      if (free < LANDING_DEPTH - 0.005)
        out.push({ stairId: stair.id, end, floorId, free: Math.round(free * 100) / 100 });
    }
  }
  return out;
}
