import { describe, expect, it } from "vitest";
import { crossAxis, extentArea, extentOutline, extentProblems, longAxis } from "./extent.ts";
import { houseFromSetup } from "./onboarding.ts";
import { parseHouse } from "./validate.ts";

// 9 m wide (east-west) and 20 m long (north-south).
const outline = [
  { x: 0, y: 0 },
  { x: 9, y: 0 },
  { x: 9, y: 20 },
  { x: 0, y: 20 },
];

describe("apartment extent", () => {
  it("finds the long side of the building", () => {
    const axis = longAxis(outline);
    expect(axis?.length).toBeCloseTo(20);
    expect([axis?.back, axis?.front].sort()).toEqual(["N", "S"]);
  });

  it("cuts the band of an apartment from either end", () => {
    const north = { start: "N" as const, from: 0, to: 8 };
    expect(extentArea(outline, north)).toBeCloseTo(72);
    const band = extentOutline(outline, north);
    expect(Math.max(...band.map((p) => p.y))).toBeCloseTo(8);
    const south = { start: "S" as const, from: 0, to: 8 };
    expect(Math.min(...extentOutline(outline, south).map((p) => p.y))).toBeCloseTo(12);
    expect(extentArea(outline, { start: "S", from: 5, to: 30 })).toBeCloseTo(135);
  });

  it("cuts a half across the long side too (#322)", () => {
    const cross = crossAxis(outline);
    expect(cross?.length).toBeCloseTo(9);
    expect([cross?.back, cross?.front].sort()).toEqual(["E", "W"]);
    const west = { start: "W" as const, from: 0, to: 4.5 };
    expect(extentArea(outline, west)).toBeCloseTo(90);
    expect(Math.max(...extentOutline(outline, west).map((p) => p.x))).toBeCloseTo(4.5);
    const east = { start: "E" as const, from: 0, to: 4.5 };
    expect(Math.min(...extentOutline(outline, east).map((p) => p.x))).toBeCloseTo(4.5);
  });

  it("works for an L-shaped house", () => {
    const l = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 6 },
      { x: 8, y: 6 },
      { x: 8, y: 14 },
      { x: 0, y: 14 },
    ];
    // From the west end, the first 8 m cover the long wing and the short wing.
    expect(extentArea(l, { start: "W", from: 0, to: 8 })).toBeCloseTo(112);
    expect(extentArea(l, { start: "E", from: 0, to: 12 })).toBeCloseTo(72);
  });

  it("is checked in the house model", () => {
    expect(extentProblems({ start: "up", from: 3, to: 1 })).toHaveLength(2);
    const house = houseFromSetup({
      site: { outline, sources: [] },
      levels: 3,
      area: { kind: "apartment", levels: [1], extent: { start: "N", from: 0, to: 10 } },
    });
    expect(house.apartment.extent).toEqual({ start: "N", from: 0, to: 10 });
    expect(parseHouse(JSON.parse(JSON.stringify(house)))).toEqual(house);
    expect(() =>
      parseHouse({
        ...house,
        apartment: { ...house.apartment, extent: { start: "N", from: 4, to: 2 } },
      }),
    ).toThrow(/to > from/);
  });
});
