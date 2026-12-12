import {
  PLOT_PREFIX,
  type OpenPlan,
  type OpenPlanSection,
  type OpenPlanSurface,
} from "./convert.ts";

/** A turn of the plan about a point, in radians, counter-clockwise on the plan (x east, y south). */
export interface PlanTurn {
  readonly angle: number;
  readonly pivot: { readonly x: number; readonly y: number };
}

/** Turns smaller than this (about 0.1°) are left out: the plan is straight already. */
const STRAIGHT = 0.002;

/**
 * The turn that lays the plan's walls along the axes. A house drawn after the
 * map stands at the angle of its street; openPlan3D draws and snaps along x
 * and y, so the plan goes over straightened and comes back turned again. The
 * main direction is the length-weighted mean of the wall directions modulo
 * 90°, so walls at right angles to each other agree; only the house's own
 * walls count, not those of a garage beside it. Undefined when the plan has no
 * walls or is straight already.
 */
export function straighteningTurn(plan: OpenPlan): PlanTurn | undefined {
  let c = 0;
  let s = 0;
  let x = 0;
  let y = 0;
  let total = 0;
  for (const w of plan.walls ?? []) {
    if (w.identifier.startsWith(PLOT_PREFIX)) continue;
    const t = w.transform;
    const dx = t[0] ?? 0;
    const dz = t[2] ?? 0;
    const length = w.dimensions[0] ?? 0;
    if (!(length > 0) || (dx === 0 && dz === 0)) continue;
    const a = Math.atan2(dz, dx);
    c += length * Math.cos(4 * a);
    s += length * Math.sin(4 * a);
    x += length * (t[12] ?? 0);
    y += length * (t[14] ?? 0);
    total += length;
  }
  if (total === 0) return undefined;
  const main = Math.atan2(s, c) / 4;
  if (Math.abs(main) < STRAIGHT) return undefined;
  return { angle: -main, pivot: { x: x / total, y: y / total } };
}

/** The same turn backwards. */
export function reverseTurn(turn: PlanTurn): PlanTurn {
  return { angle: -turn.angle, pivot: turn.pivot };
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Points on the plan (x, y in metres) turned the same way as the plan. */
export function turnPoints(
  points: readonly (readonly [number, number])[],
  turn: PlanTurn | undefined,
): [number, number][] {
  if (!turn) return points.map(([x, y]) => [x, y]);
  const cos = Math.cos(turn.angle);
  const sin = Math.sin(turn.angle);
  const { x: px, y: py } = turn.pivot;
  return points.map(([x, y]) => [
    round((x - px) * cos - (y - py) * sin + px),
    round((x - px) * sin + (y - py) * cos + py),
  ]);
}

/** The plan turned: every block's direction and place, and each room's point. */
export function turnPlan(plan: OpenPlan, turn: PlanTurn | undefined): OpenPlan {
  if (!turn) return plan;
  const cos = Math.cos(turn.angle);
  const sin = Math.sin(turn.angle);
  const { x: px, y: py } = turn.pivot;
  const vector = (x: number, y: number): [number, number] => [
    round(x * cos - y * sin),
    round(x * sin + y * cos),
  ];
  const point = (x: number, y: number): [number, number] => {
    const [rx, ry] = vector(x - px, y - py);
    return [round(rx + px), round(ry + py)];
  };
  const surface = (b: OpenPlanSurface): OpenPlanSurface => {
    const t = [...b.transform];
    // Columns 0–2 are the block's axes, column 3 its place; x is the plan's x, z its y.
    for (const col of [0, 4, 8]) {
      [t[col], t[col + 2]] = vector(t[col] ?? 0, t[col + 2] ?? 0);
    }
    [t[12], t[14]] = point(t[12] ?? 0, t[14] ?? 0);
    return { ...b, transform: t };
  };
  const section = (r: OpenPlanSection): OpenPlanSection => {
    const c = [...r.center];
    [c[0], c[2]] = point(c[0] ?? 0, c[2] ?? 0);
    return { ...r, center: c };
  };
  const next: Record<string, unknown> = { ...plan };
  for (const key of ["walls", "doors", "windows", "openings", "objects"] as const) {
    const blocks = plan[key];
    if (blocks) next[key] = blocks.map(surface);
  }
  if (plan.sections) next.sections = plan.sections.map(section);
  // The stairs' centres turn with the plan, and each stair turns by the same angle.
  if (Array.isArray(plan.stairs)) {
    next.stairs = plan.stairs.map((s: Readonly<Record<string, unknown>>) => {
      const c = Array.isArray(s.center) ? [...(s.center as number[])] : [0, 0, 0];
      [c[0], c[2]] = point(c[0] ?? 0, c[2] ?? 0);
      const rotation = typeof s.rotation === "number" ? s.rotation : 0;
      return { ...s, center: c, rotation: round(rotation + (turn.angle * 180) / Math.PI) };
    });
  }
  return next;
}
