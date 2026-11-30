import { describe, expect, it } from "vitest";
import { describeFacades, spreadOpenings } from "./facade.ts";
import { siteProblems } from "./site.ts";

// A terraced house, 8 m wide (east-west) and 10 m deep, between two neighbours,
// with the street 6 m north of it.
const house = [
  { x: 0, y: 0 },
  { x: 8, y: 0 },
  { x: 8, y: 10 },
  { x: 0, y: 10 },
];
const west = [
  { x: -9, y: 0 },
  { x: 0, y: 0 },
  { x: 0, y: 10 },
  { x: -9, y: 10 },
];
const east = [
  { x: 8.2, y: 1 },
  { x: 15, y: 1 },
  { x: 15, y: 11 },
  { x: 8.2, y: 11 },
];
const street = [
  { x: -20, y: -6 },
  { x: 30, y: -6 },
];

describe("sides of the house", () => {
  it("finds the street side and the shared walls", () => {
    const sides = describeFacades(house, { neighbours: [west, east], roads: [street] });
    expect(sides.map((s) => [s.facing, s.kind, s.length])).toEqual([
      ["N", "street", 8],
      ["E", "shared", 10],
      ["S", "other", 8],
      ["W", "shared", 10],
    ]);
    expect(sides[0]?.streetDistance).toBe(6);
  });

  it("gives a corner house two street sides, in either winding order", () => {
    const side = [
      { x: 14, y: -20 },
      { x: 14, y: 30 },
    ];
    const sides = describeFacades([...house].reverse(), { roads: [street, side] });
    expect(
      sides
        .filter((s) => s.kind === "street")
        .map((s) => s.facing)
        .sort(),
    ).toEqual(["E", "N"]);
  });

  it("knows nothing about streets without roads", () => {
    expect(describeFacades(house).every((s) => s.kind === "other")).toBe(true);
  });

  it("checks the sides in the site", () => {
    const facades = describeFacades(house);
    expect(siteProblems({ outline: house, sources: [], facades })).toEqual([]);
    expect(
      siteProblems({
        outline: house,
        sources: [],
        facades: [{ index: 9, facing: "up", kind: "x", length: -1 }],
      }),
    ).toHaveLength(4);
  });
});

describe("windows and doors on a side", () => {
  it("spreads counted openings evenly", () => {
    expect(spreadOpenings(8, 4, "window", 1).map((o) => o.position)).toEqual([1, 3, 5, 7]);
    expect(spreadOpenings(2, 4, "window", 0)[0]?.width).toBe(0.4);
    expect(spreadOpenings(8, 0, "door", 0)).toEqual([]);
  });

  it("checks openings in the site", () => {
    const facades = describeFacades(house).map((f) => ({
      ...f,
      openings: spreadOpenings(f.length, 2, "window", 0),
    }));
    expect(siteProblems({ outline: house, sources: [], facades })).toEqual([]);
    const bad = [
      { ...facades[0]!, openings: [{ kind: "chimney", level: 0.5, position: 1, width: 0 }] },
    ];
    expect(siteProblems({ outline: house, sources: [], facades: bad })).toHaveLength(1);
  });
});
