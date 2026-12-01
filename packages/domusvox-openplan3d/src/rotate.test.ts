import { describe, expect, it } from "vitest";
import type { OpenPlan, OpenPlanSurface } from "./convert.ts";
import { reverseTurn, straighteningTurn, turnPlan, turnPoints } from "./rotate.ts";

/** A wall of `length` metres from its middle (x, y) along `deg` degrees. */
function wall(id: string, x: number, y: number, deg: number, length: number): OpenPlanSurface {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return {
    identifier: id,
    category: { wall: {} },
    dimensions: [length, 2.5, 0.2],
    transform: [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, x, 1.25, y, 1],
  };
}

const direction = (w: OpenPlanSurface) =>
  (Math.atan2(w.transform[2] ?? 0, w.transform[0] ?? 0) * 180) / Math.PI;

describe("straightening a plan turned like its street", () => {
  // A 10 × 6 m house turned by 23°: its four walls.
  const plan: OpenPlan = {
    walls: [
      wall("a", 5, 0, 23, 10),
      wall("b", 10, 3, 113, 6),
      wall("c", 5, 6, 203, 10),
      wall("d", 0, 3, -67, 6),
    ],
    sections: [{ label: "livingRoom", center: [5, 0, 3] }],
  };

  it("finds the turn that lays the walls on the axes", () => {
    const turn = straighteningTurn(plan);
    expect(turn?.angle).toBeCloseTo((-23 * Math.PI) / 180, 6);
    const straight = turnPlan(plan, turn);
    for (const w of straight.walls ?? []) {
      const d = ((direction(w) % 90) + 90) % 90;
      expect(Math.min(d, 90 - d)).toBeCloseTo(0, 4);
    }
  });

  it("turns back to where it was", () => {
    const turn = straighteningTurn(plan);
    expect(turn).toBeDefined();
    if (!turn) return;
    const back = turnPlan(turnPlan(plan, turn), reverseTurn(turn));
    (back.walls ?? []).forEach((w, i) => {
      w.transform.forEach((v, k) => {
        expect(v).toBeCloseTo(plan.walls?.[i]?.transform[k] ?? Number.NaN, 5);
      });
    });
    expect(back.sections?.[0]?.center[0]).toBeCloseTo(5, 5);
    expect(back.sections?.[0]?.center[2]).toBeCloseTo(3, 5);
  });

  it("leaves a straight plan as it is", () => {
    const straight: OpenPlan = { walls: [wall("a", 5, 0, 0, 10), wall("b", 10, 3, 90, 6)] };
    expect(straighteningTurn(straight)).toBeUndefined();
    expect(turnPlan(straight, undefined)).toBe(straight);
  });
});

describe("turnPoints", () => {
  it("turns points like the plan and back", () => {
    const turn = { angle: Math.PI / 2, pivot: { x: 1, y: 1 } };
    expect(turnPoints([[2, 1]], turn)).toEqual([[1, 2]]);
    expect(turnPoints(turnPoints([[2, 1]], turn), reverseTurn(turn))).toEqual([[2, 1]]);
    expect(turnPoints([[2, 1]], undefined)).toEqual([[2, 1]]);
  });
});
