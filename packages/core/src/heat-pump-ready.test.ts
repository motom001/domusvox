import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import {
  FLOW_STEPS,
  heatPumpReadiness,
  radiatorOutputAt,
  radiatorRatedOutput,
  surfaceOutputPerArea,
} from "./heat-pump-ready.ts";
import { heatingOf, pruneHeating, putHeatingDesign } from "./heating.ts";
import { houseToIfcx } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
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

describe("ready for a heat pump (#566)", () => {
  it("scales a radiator's output with the exponent method", () => {
    expect(radiatorRatedOutput("22", 1, 0.6)).toBe(1680);
    expect(radiatorRatedOutput("33", 1, 0.6)).toBeGreaterThan(radiatorRatedOutput("22", 1, 0.6));
    expect(radiatorRatedOutput("22", 1, 0.9)).toBeGreaterThan(1680 * 1.3);
    // At its rated temperatures it gives its rated output.
    expect(radiatorOutputAt(1000, 75, 65, 20)).toBeCloseTo(1000, 0);
    // At 55/50 it gives a bit more than half, at 35/30 less than a fifth.
    expect(radiatorOutputAt(1000, 55, 50, 20)).toBeGreaterThan(500);
    expect(radiatorOutputAt(1000, 55, 50, 20)).toBeLessThan(650);
    expect(radiatorOutputAt(1000, 35, 30, 20)).toBeLessThan(200);
    expect(radiatorOutputAt(1000, 20, 15, 20)).toBe(0);
  });

  it("gives an underfloor heating less with wider pipes and stops at the comfort limit", () => {
    expect(surfaceOutputPerArea(10, 32.5, 20, 100)).toBeGreaterThan(
      surfaceOutputPerArea(20, 32.5, 20, 100),
    );
    expect(surfaceOutputPerArea(10, 60, 20, 100)).toBe(100);
    expect(surfaceOutputPerArea(10, 18, 20, 100)).toBe(0);
  });

  it("finds the lowest flow temperature per room and for the house", () => {
    const r = heatPumpReadiness(house());
    expect(r.rooms.length).toBeGreaterThan(0);
    for (const room of r.rooms) {
      expect(room.output).toHaveLength(FLOW_STEPS.length);
      // More heat at a higher flow temperature.
      for (let i = 1; i < room.output.length; i++)
        expect(room.output[i]).toBeGreaterThanOrEqual(room.output[i - 1] ?? 0);
      if (room.lowestFlow !== undefined) {
        const at = FLOW_STEPS.indexOf(room.lowestFlow as (typeof FLOW_STEPS)[number]);
        expect(room.output[at]).toBeGreaterThanOrEqual(room.load);
        if (at > 0) expect(room.output[at - 1]).toBeLessThan(room.load);
      }
    }
    if (r.lowestFlow !== undefined)
      expect(r.lowestFlow).toBe(Math.max(...r.rooms.map((x) => x.lowestFlow ?? 0)));
    expect(r.deciding.length).toBeGreaterThan(0);
    expect(r.assumed).toBe(true);
    const bedroom = r.rooms.find((x) => x.roomId === "bedroom");
    expect(bedroom?.bottleneck).toBe("bedroom-radiator");
    expect(bedroom?.radiators[0]).toMatchObject({ type: "22", typeAssumed: true });
    const bath = r.rooms.find((x) => x.roomId === "bathroom");
    expect(bath?.radiators[0]?.type).toBe("10");
  });

  it("needs a lower flow temperature with a bigger radiator", () => {
    const before = heatPumpReadiness(house()).rooms.find((x) => x.roomId === "bedroom");
    // Keep the demo's own design (its building standard), only add the radiator.
    const h = putHeatingDesign(house(), {
      ...heatingOf(house()).design,
      radiators: { "bedroom-radiator": { type: "33" } },
    });
    const after = heatPumpReadiness(h).rooms.find((x) => x.roomId === "bedroom");
    expect(after?.radiators[0]).toMatchObject({ type: "33", typeAssumed: false });
    expect(after?.lowestFlow ?? 99).toBeLessThanOrEqual(before?.lowestFlow ?? 99);
    const known = putHeatingDesign(house(), {
      ...heatingOf(house()).design,
      radiators: { "bedroom-radiator": { power: 5000 } },
    });
    const big = heatPumpReadiness(known).rooms.find((x) => x.roomId === "bedroom");
    expect(big?.radiators[0]).toMatchObject({ rated: 5000, ratedKnown: true });
  });

  it("keeps radiator types through validation, IFC and pruning", () => {
    const h = putHeatingDesign(house(), {
      standard: "1977_1994",
      radiators: { "bedroom-radiator": { type: "11", power: 900 }, gone: { type: "22" } },
    });
    expect(invalid(h)).toEqual([]);
    const pruned = pruneHeating(h);
    expect(heatingOf(pruned).design).toEqual({
      standard: "1977_1994",
      radiators: { "bedroom-radiator": { type: "11", power: 900 } },
    });
    const back = ifcxToHouse(
      (({ built, heating }) => [built, heating])(houseToIfcx(pruned, { id: "demo" })),
    );
    expect(heatingOf(back).design).toEqual(heatingOf(pruned).design);
    const bad = putHeatingDesign(house(), {
      radiators: { "bedroom-radiator": { type: "44" as "22", power: -1 } },
    });
    expect(invalid(bad).join(" ")).toMatch(/type must be one of/u);
    expect(invalid(bad).join(" ")).toMatch(/power must be W/u);
  });
});
