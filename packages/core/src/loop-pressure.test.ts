import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { heatingOf, putManifold } from "./heating.ts";
import { LOOP_PRESSURE_LIMIT, loopPressureLoss, pipePressureLoss } from "./loop-pressure.ts";
import type { House } from "./model.ts";
import { HouseValidationError, parseHouse } from "./validate.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

const invalid = (h: unknown) => {
  try {
    parseHouse(h);
    return [];
  } catch (error) {
    if (error instanceof HouseValidationError) return error.problems;
    throw error;
  }
};

describe("pressure loss of the underfloor loops (#567)", () => {
  it("grows with length and flow and falls with a wider pipe", () => {
    const base = pipePressureLoss(100, 0.012, 2);
    // A 100 m loop of 16×2 at 2 l/min: some 10 to 20 kPa, as in makers' tables.
    expect(base).toBeGreaterThan(10);
    expect(base).toBeLessThan(20);
    expect(pipePressureLoss(200, 0.012, 2)).toBeCloseTo(base * 2, 5);
    expect(pipePressureLoss(100, 0.012, 3)).toBeGreaterThan(base * 1.5);
    expect(pipePressureLoss(100, 0.016, 2)).toBeLessThan(base / 2);
    expect(pipePressureLoss(0, 0.012, 2)).toBe(0);
    expect(pipePressureLoss(100, 0.012, 0)).toBe(0);
  });

  it("names the loop that limits the pump", () => {
    const [m] = loopPressureLoss(house());
    expect(m?.pipeAssumed).toBe(true);
    expect(m?.loops).toHaveLength(5);
    const worst = Math.max(...(m?.loops.map((l) => l.pressure ?? 0) ?? []));
    expect(m?.pressure).toBe(worst);
    expect(m?.loops.find((l) => l.outlet === m.limiting)?.pressure).toBe(worst);
    expect(m?.tooHigh).toBe(worst > LOOP_PRESSURE_LIMIT);
  });

  it("uses the flow set on the meter and flags a loop that is too long", () => {
    const h = house();
    const manifold = heatingOf(h).manifolds[0];
    if (!manifold) throw new Error("demo has a manifold");
    const next = putManifold(h, {
      ...manifold,
      pipe: "14x2",
      outlets: manifold.outlets.map((o) => (o.number === 1 ? { ...o, length: 130, flow: 3.5 } : o)),
    });
    expect(invalid(next)).toEqual([]);
    const [m] = loopPressureLoss(next);
    const one = m?.loops.find((l) => l.outlet === 1);
    expect(one).toMatchObject({ flow: 3.5, flowSet: true, tooLong: true });
    expect(m).toMatchObject({ pipe: "14x2", pipeAssumed: false, limiting: 1, tooHigh: true });
    expect(invalid(putManifold(h, { ...manifold, pipe: "99x9" as "16x2" })).join(" ")).toMatch(
      /pipe must be one of/u,
    );
  });

  it("leaves the pressure out while a length is missing", () => {
    const h = house();
    const manifold = heatingOf(h).manifolds[0];
    if (!manifold) throw new Error("demo has a manifold");
    const next = putManifold(h, {
      ...manifold,
      outlets: manifold.outlets.map((o) => ({
        number: o.number,
        ...(o.feeds && { feeds: o.feeds }),
      })),
    });
    const [m] = loopPressureLoss(next);
    expect(m?.loops.every((l) => l.pressure === undefined)).toBe(true);
    expect(m?.limiting).toBeUndefined();
    expect(m?.tooHigh).toBe(false);
  });
});
