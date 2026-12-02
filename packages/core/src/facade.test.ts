import { describe, expect, it } from "vitest";
import { describeFacades, facadeRoles, spreadOpenings, type SiteFacade } from "./facade.ts";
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

  it("takes one street side when road areas lie around the house", () => {
    // Official data give road areas as outlines: the street in front, a path
    // behind and a lane to the east, all within a few metres more.
    const area = (x1: number, y1: number, x2: number, y2: number) => [
      { x: x1, y: y1 },
      { x: x2, y: y1 },
      { x: x2, y: y2 },
      { x: x1, y: y2 },
      { x: x1, y: y1 },
    ];
    const sides = describeFacades(house, {
      roads: [area(-30, -14, 40, -5), area(-30, 17, 40, 19), area(18, -30, 21, 40)],
    });
    expect(sides.filter((s) => s.kind === "street").map((s) => s.facing)).toEqual(["N"]);
    expect(sides.find((s) => s.facing === "S")?.streetDistance).toBe(7);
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

describe("sides of a house that stands at an angle", () => {
  // 16 x 9 m, its front stepped twice by 0.8 m, turned by 35 degrees: like a
  // real outline from survey data, with ten walls but four sides.
  const plan = [
    { x: 0, y: 0 },
    { x: 5, y: 0 },
    { x: 5, y: -0.8 },
    { x: 11, y: -0.8 },
    { x: 11, y: 0 },
    { x: 16, y: 0 },
    { x: 16, y: 9 },
    { x: 8, y: 9 },
    { x: 8, y: 9.1 }, // a tiny jog of 10 cm
    { x: 0, y: 9.1 },
  ];
  const turn = (35 * Math.PI) / 180;
  const outline = plan.map((p) => ({
    x: p.x * Math.cos(turn) - p.y * Math.sin(turn),
    y: p.x * Math.sin(turn) + p.y * Math.cos(turn),
  }));

  it("keeps steps in a wall as part of its side", () => {
    const sides = describeFacades(outline);
    expect(sides).toHaveLength(4);
    expect(sides.map((s) => s.length)).toEqual([16, 9, 16, 9.1]);
    expect(sides.map((s) => s.edges ?? 1)).toEqual([5, 1, 3, 1]);
    expect(siteProblems({ outline, sources: [], facades: sides })).toEqual([]);
  });

  it("names the sides by the direction they really face", () => {
    // Turned by 35 degrees clockwise on the plan: the front now faces north-east.
    expect(describeFacades(outline).map((s) => s.facing)).toEqual(["NE", "SE", "SW", "NW"]);
  });

  it("finds the street in front of a stepped side", () => {
    const road = [
      { x: -20, y: -20 },
      { x: 40, y: 22 },
    ];
    const sides = describeFacades(outline, { roads: [road] });
    expect(sides.filter((s) => s.kind === "street").map((s) => s.facing)).toEqual(["NE"]);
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

describe("roles of the sides", () => {
  const sides: SiteFacade[] = [
    { index: 0, facing: "N", length: 10, kind: "street" },
    { index: 1, facing: "E", length: 12, kind: "shared" },
    { index: 2, facing: "S", length: 10, kind: "other" },
    { index: 3, facing: "W", length: 12, kind: "other" },
  ];

  it("names the side opposite the street the back, or the garden side with a garden", () => {
    expect(facadeRoles(sides)).toEqual(["street", "shared", "back", "side"]);
    expect(facadeRoles(sides, { garden: true })).toEqual(["street", "shared", "garden", "side"]);
  });

  it("has no back without a street side", () => {
    const none = sides.map((f) => (f.kind === "street" ? { ...f, kind: "other" as const } : f));
    expect(facadeRoles(none, { garden: true })).toEqual(["side", "shared", "side", "side"]);
  });

  it("does not take a side of a corner house as the back", () => {
    const corner = sides.map((f) => (f.index === 3 ? { ...f, kind: "street" as const } : f));
    expect(facadeRoles(corner)).toEqual(["street", "shared", "side", "street"]);
  });
});
