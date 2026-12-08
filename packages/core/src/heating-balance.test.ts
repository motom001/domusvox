import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { heatingOf, putHeatingDesign } from "./heating.ts";
import {
  DEFAULT_STANDARD,
  applyBalance,
  heatingBalance,
  insideTemperature,
  roomArea,
  standardOfYear,
} from "./heating-balance.ts";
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

describe("the rough hydraulic balancing (#480)", () => {
  it("says what it assumed while the house does not tell", () => {
    const demo = house();
    const building = Object.fromEntries(
      Object.entries(demo.building).filter(([k]) => k !== "built"),
    ) as House["building"];
    const bare: House = { ...demo, building, heating: { ...heatingOf(demo), design: {} } };
    const a = heatingBalance(bare).assumptions;
    expect(a).toMatchObject({
      standard: DEFAULT_STANDARD,
      standardAssumed: true,
      outsideTemperature: -12,
      outsideAssumed: true,
      heatLoadPerArea: 65,
      valvePressure: 10,
    });
  });

  it("takes the standard from the year of construction while it is not set", () => {
    expect(standardOfYear(1965)).toBe("before_1977");
    expect(standardOfYear(1977)).toBe("1977_1994");
    expect(standardOfYear(1999)).toBe("1995_2001");
    expect(standardOfYear(2010)).toBe("2002_2015");
    expect(standardOfYear(2020)).toBe("from_2016");
    const old = house();
    const h: House = {
      ...old,
      building: { ...old.building, built: 1965 },
      heating: { ...heatingOf(old), design: {} },
    };
    expect(heatingBalance(h).assumptions).toMatchObject({
      standard: "before_1977",
      standardAssumed: true,
      standardFromYear: 1965,
      heatLoadPerArea: 120,
    });
    // A standard set by hand wins: the house was insulated later.
    const set = heatingBalance(putHeatingDesign(h, { standard: "2002_2015" })).assumptions;
    expect(set).toMatchObject({ standard: "2002_2015", standardAssumed: false });
    expect(set.standardFromYear).toBeUndefined();
  });

  it("gives each heated room a heat load from its area, standard and temperature", () => {
    const h = putHeatingDesign(house(), { standard: "2002_2015", outsideTemperature: -12 });
    const b = heatingBalance(h);
    const living = b.rooms.find((r) => r.roomId === "living-room");
    const room = h.apartment.rooms.find((r) => r.id === "living-room");
    expect(room).toBeDefined();
    if (!living || !room) return;
    expect(living.area).toBeCloseTo(roomArea(room), 1);
    expect(living.load).toBe(Math.round((living.area * 50) / 10) * 10);
    expect(insideTemperature("bathroom")).toBe(24);
    expect(insideTemperature("hallway")).toBe(15);
    // A colder place needs more.
    const colder = heatingBalance(
      putHeatingDesign(h, { standard: "2002_2015", outsideTemperature: -16 }),
    );
    expect(colder.rooms.find((r) => r.roomId === "living-room")?.load).toBeGreaterThan(living.load);
    expect(living.stove).toBe(true);
  });

  it("shares a room's load over its loops by length and gives litres per minute", () => {
    const b = heatingBalance(house());
    const loops = b.manifolds[0]?.outlets ?? [];
    expect(loops.map((o) => o.outlet)).toEqual([1, 2, 3, 4, 5]);
    const [one, two] = loops;
    const m = heatingOf(house()).manifolds[0];
    const l1 = m?.outlets[0]?.length ?? 0;
    const l2 = m?.outlets[1]?.length ?? 0;
    expect(one?.roomId).toBe("living-room");
    expect(two?.roomId).toBe("living-room");
    expect((one?.load ?? 0) / (two?.load ?? 1)).toBeCloseTo(l1 / l2, 1);
    // 35/28 °C: 7 K spread; flow = W / (69.77 × 7).
    expect(one?.spread).toBe(7);
    expect(one?.flow).toBeCloseTo((one?.load ?? 0) / (69.77 * 7), 1);
    expect(b.manifolds[0]?.flow).toBeCloseTo(
      loops.reduce((s, o) => s + (o.flow ?? 0), 0),
      1,
    );
  });

  it("gives radiators litres per hour and the kv value for the valve presetting", () => {
    const b = heatingBalance(house());
    const radiators = b.rooms.flatMap((r) => r.emitters).filter((e) => e.kind === "radiator");
    expect(radiators.length).toBeGreaterThanOrEqual(4);
    for (const r of radiators) {
      expect(r.spread).toBe(10);
      expect(r.flowPerHour).toBeCloseTo((r.load * 0.86) / 10, 0);
      // kv = m³/h ÷ √(0.1 bar)
      expect(r.kv).toBeCloseTo((r.flowPerHour ?? 0) / 1000 / Math.sqrt(0.1), 2);
    }
  });

  it("sums circuits and checks the heat source is big enough", () => {
    const b = heatingBalance(house());
    expect(b.circuits.map((c) => c.id)).toEqual(["hc-underfloor", "hc-radiators"]);
    const boiler = b.sources.find((s) => s.id === "heat-gas-boiler");
    expect(boiler?.load).toBe(b.circuits.reduce((s, c) => s + c.load, 0));
    expect(boiler?.power).toBe(15000);
    expect(boiler?.tooSmall).toBe(false);
    // The stove feeds no circuit and is left out.
    expect(b.sources.map((s) => s.id)).toEqual(["heat-gas-boiler"]);
    const h = house();
    const small = {
      ...h,
      heating: {
        ...heatingOf(h),
        heatSources: heatingOf(h).heatSources.map((s) =>
          s.id === "heat-gas-boiler" ? { ...s, power: 1 } : s,
        ),
      },
    };
    expect(heatingBalance(small).sources[0]?.tooSmall).toBe(true);
  });

  it("says when underfloor heating alone cannot cover a room", () => {
    const h = putHeatingDesign(house(), { standard: "before_1977", outsideTemperature: -20 });
    const b = heatingBalance(h);
    const living = b.rooms.find((r) => r.roomId === "living-room");
    expect(living?.short).toBeGreaterThan(0);
    // Rooms with radiators share the rest over them and are never short.
    const withRadiator = b.rooms.filter((r) => r.emitters.some((e) => e.kind === "radiator"));
    expect(withRadiator.length).toBeGreaterThan(0);
    expect(withRadiator.every((r) => r.short === 0)).toBe(true);
  });

  it("writes the flows to the manifold outlets for the flow meters", () => {
    const b = heatingBalance(house());
    const after = applyBalance(house(), b);
    const outlets = heatingOf(after).manifolds[0]?.outlets ?? [];
    expect(outlets.map((o) => o.flow)).toEqual(b.manifolds[0]?.outlets.map((o) => o.flow));
    expect(invalid(after)).toEqual([]);
  });

  it("keeps its assumptions in the house, checked and through IFCX", () => {
    const h = putHeatingDesign(house(), { standard: "from_2016", outsideTemperature: -14 });
    expect(invalid(h)).toEqual([]);
    expect(
      ifcxToHouse((({ built, heating }) => [built, heating])(houseToIfcx(h, { id: "demo" })))
        .heating?.design,
    ).toEqual({
      standard: "from_2016",
      outsideTemperature: -14,
    });
    expect(
      invalid({
        ...h,
        heating: { ...heatingOf(h), design: { standard: "1890", outsideTemperature: 40 } },
      }),
    ).toEqual([
      expect.stringContaining("heating.design.standard must be one of"),
      "heating.design.outsideTemperature must be °C between -30 and 10",
    ]);
  });
});
