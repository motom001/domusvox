import { describe, expect, it } from "vitest";
import {
  furnitureFacing,
  HOUSE_SCHEMA,
  HouseValidationError,
  parseHouse,
  type House,
} from "./index.ts";

const problems = (input: unknown): string[] => {
  try {
    parseHouse(input);
    return [];
  } catch (error) {
    return error instanceof HouseValidationError ? [...error.problems] : [String(error)];
  }
};

/** A module 1 m wide and 1.7 m deep, its front (the last two corners) towards the south. */
const module = (extra: Record<string, unknown> = {}) => ({
  id: "pv-1",
  roomId: "garden",
  category: "solarModule",
  footprint: [
    { x: 1, y: 1 },
    { x: 2, y: 1 },
    { x: 2, y: 2.7 },
    { x: 1, y: 2.7 },
  ],
  height: 0.04,
  ...extra,
});

const house = (furniture: unknown[]): House =>
  ({
    schema: HOUSE_SCHEMA,
    building: { name: "Test", floors: [{ id: "ground", name: "Ground", level: 0 }] },
    apartment: {
      rooms: [
        {
          id: "garden",
          floorId: "ground",
          name: "Garden",
          area: { x: 0, y: 0, width: 6, depth: 6 },
        },
      ],
      furniture,
    },
    household: { devices: [] },
  }) as unknown as House;

describe("tilt and facing of solar modules (#262)", () => {
  it("keeps tilt, peak power and mounting", () => {
    const pv = module({ tilt: 30, solar: { peakPower: 430, mounting: "stand" } });
    expect(problems(house([pv]))).toEqual([]);
    const read = parseHouse(house([pv])).apartment.furniture?.[0];
    expect(read?.tilt).toBe(30);
    expect(read?.solar).toEqual({ peakPower: 430, mounting: "stand" });
  });

  it("names a tilt, power or mounting out of range", () => {
    expect(problems(house([module({ tilt: 95 })]))).toEqual([
      "apartment.furniture[0].tilt must be a number of degrees from 0 to 90",
    ]);
    expect(problems(house([module({ solar: { peakPower: -1, mounting: "tree" } })]))).toEqual([
      "apartment.furniture[0].solar.peakPower must be watts peak above 0",
      "apartment.furniture[0].solar.mounting must be one of stand, roof, railing, facade",
    ]);
    expect(problems(house([module({ solar: "lots" })]))).toEqual([
      "apartment.furniture[0].solar must be an object with peakPower and mounting",
    ]);
  });

  it("faces the way from its first two corners to its last two, north up", () => {
    expect(furnitureFacing(module())).toBe(180);
    const turned = (cos: number, sin: number) => ({
      // The same module, front direction (sin, -cos) on the plan: bearing atan2(sin, cos).
      footprint: [
        { x: -cos * 0.5 - sin * -0.85, y: -sin * 0.5 + cos * -0.85 },
        { x: cos * 0.5 - sin * -0.85, y: sin * 0.5 + cos * -0.85 },
        { x: cos * 0.5 - sin * 0.85, y: sin * 0.5 + cos * 0.85 },
        { x: -cos * 0.5 - sin * 0.85, y: -sin * 0.5 + cos * 0.85 },
      ],
    });
    expect(furnitureFacing(turned(1, 0))).toBe(180);
    expect(furnitureFacing(turned(0, 1))).toBe(270);
    expect(furnitureFacing(turned(-1, 0))).toBe(0);
    expect(furnitureFacing(turned(0, -1))).toBe(90);
    expect(furnitureFacing({ footprint: [{ x: 0, y: 0 }] })).toBeUndefined();
  });
});
