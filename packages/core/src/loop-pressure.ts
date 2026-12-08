/**
 * Pressure loss of the underfloor heating loops (#567): for each loop of a
 * manifold the pressure the pump has to give for its length, pipe and flow,
 * the loop that limits the pump, and loops that are too long.
 *
 * A rough estimate, like the balancing (#480) it builds on:
 *
 * - The flow of a loop is the one set on the flow meter (`outlets[].flow`),
 *   else the one the balancing computes.
 * - Pressure loss of the pipe after Darcy–Weisbach, Δp = λ · L/d · ρ·v²/2,
 *   with water at about 35 °C (ρ 994 kg/m³, ν 0.72 mm²/s); λ = 64/Re while
 *   the flow is laminar (Re < 2300), else after Blasius 0.3164 · Re^−0.25.
 *   Bends add 10 %. The valves and the flow meter of the manifold are not
 *   counted; their maker's table gives them.
 * - A loop longer than the usual limit for its pipe (14×2 80 m, 16×2 100 m,
 *   17×2 120 m, 20×2 150 m) gets a calm hint, as does a loop over 25 kPa,
 *   about what a usual heating pump gives for the floor heating.
 */
import { heatingBalance, type HeatingBalance } from "./heating-balance.ts";
import { type LoopPipe, heatingOf } from "./heating.ts";
import type { House } from "./model.ts";

/** Inner diameter in metres per pipe. */
const INNER: Record<LoopPipe, number> = {
  "14x2": 0.01,
  "16x2": 0.012,
  "17x2": 0.013,
  "20x2": 0.016,
};
/** Usual longest loop in metres per pipe. */
export const LOOP_MAX_LENGTH: Record<LoopPipe, number> = {
  "14x2": 80,
  "16x2": 100,
  "17x2": 120,
  "20x2": 150,
};
export const DEFAULT_LOOP_PIPE: LoopPipe = "16x2";
/** Above this a loop needs more than a usual floor heating pump gives, in kPa. */
export const LOOP_PRESSURE_LIMIT = 25;
const DENSITY = 994;
const VISCOSITY = 0.72e-6;
const BENDS = 1.1;

const round = (value: number, step: number) => Number((Math.round(value / step) * step).toFixed(3));

/** Pressure loss in kPa of a pipe of this length and inner diameter at a flow in l/min. */
export function pipePressureLoss(length: number, inner: number, flow: number): number {
  if (!(length > 0 && inner > 0 && flow > 0)) return 0;
  const velocity = flow / 60_000 / ((Math.PI * inner * inner) / 4);
  const reynolds = (velocity * inner) / VISCOSITY;
  const friction = reynolds < 2300 ? 64 / reynolds : 0.3164 * reynolds ** -0.25;
  return (friction * (length / inner) * DENSITY * velocity * velocity * BENDS) / 2 / 1000;
}

export interface LoopLoss {
  readonly outlet: number;
  readonly roomId?: string;
  readonly length?: number;
  /** l/min used: the set one, else the computed one. */
  readonly flow?: number;
  /** True when the flow is the one set on the meter. */
  readonly flowSet: boolean;
  /** kPa, missing while length or flow is unknown. */
  readonly pressure?: number;
  /** m/s. */
  readonly velocity?: number;
  readonly tooLong: boolean;
}

export interface ManifoldLoss {
  readonly id: string;
  readonly pipe: LoopPipe;
  readonly pipeAssumed: boolean;
  readonly loops: readonly LoopLoss[];
  /** The loop with the highest pressure loss: it decides the pump setting. */
  readonly limiting?: number;
  /** kPa of the limiting loop. */
  readonly pressure?: number;
  /** The limiting loop needs more than a usual floor heating pump gives. */
  readonly tooHigh: boolean;
}

/** Pressure loss per loop for every manifold of the house. */
export function loopPressureLoss(
  house: House,
  balance: HeatingBalance = heatingBalance(house),
): ManifoldLoss[] {
  return heatingOf(house).manifolds.map((m) => {
    const pipe = m.pipe ?? DEFAULT_LOOP_PIPE;
    const inner = INNER[pipe];
    const computed = balance.manifolds.find((x) => x.id === m.id)?.outlets ?? [];
    const loops = m.outlets.map((o): LoopLoss => {
      const c = computed.find((x) => x.outlet === o.number);
      const flow = o.flow ?? c?.flow;
      const known = o.length !== undefined && flow !== undefined && flow > 0;
      const velocity = known ? flow / 60_000 / ((Math.PI * inner * inner) / 4) : undefined;
      return {
        outlet: o.number,
        ...(c?.roomId !== undefined && { roomId: c.roomId }),
        ...(o.length !== undefined && { length: o.length }),
        ...(flow !== undefined && { flow }),
        flowSet: o.flow !== undefined,
        ...(known && {
          pressure: round(pipePressureLoss(o.length ?? 0, inner, flow), 0.1),
          velocity: round(velocity ?? 0, 0.01),
        }),
        tooLong: o.length !== undefined && o.length > LOOP_MAX_LENGTH[pipe],
      };
    });
    const worst = loops
      .filter((l) => l.pressure !== undefined)
      .sort((a, b) => (b.pressure ?? 0) - (a.pressure ?? 0))[0];
    return {
      id: m.id,
      pipe,
      pipeAssumed: m.pipe === undefined,
      loops,
      ...(worst && { limiting: worst.outlet, pressure: worst.pressure }),
      tooHigh: (worst?.pressure ?? 0) > LOOP_PRESSURE_LIMIT,
    };
  });
}
