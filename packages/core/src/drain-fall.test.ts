import { describe, expect, it } from "vitest";
import { DRAIN_FIXTURES, DRAIN_RULES, drainChecks, drainHeight } from "./drain-fall.ts";
import type { Furniture, House } from "./model.ts";
import { planHints } from "./plan-rules.ts";
import type { Riser } from "./risers.ts";
import type { Route } from "./routes.ts";
import { parseHouse } from "./validate.ts";

const box = (x: number, y: number, w = 0.6, d = 0.45) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const basin = (x: number, y: number, over: Partial<Furniture> = {}): Furniture => ({
  id: "basin",
  roomId: "bath",
  category: "sink",
  footprint: box(x, y),
  height: 0.85,
  ...over,
});
// A waste water stack in the bath corner, from the ground floor up, coming out 28 cm above the floor.
const stack: Riser = {
  id: "stack",
  kind: "water",
  medium: "waste",
  position: { x: 0.1, y: 0.1 },
  fromFloorId: "eg",
  toFloorId: "og",
  outlets: { eg: 0.28 },
};
const house = (furniture: Furniture[], risers: Riser[] = [stack], routes: Route[] = []): House =>
  ({
    schema: "domusvox.house/0.1",
    building: {
      name: "Test",
      floors: [
        { id: "eg", name: "EG", level: 0 },
        { id: "og", name: "OG", level: 1 },
      ],
    },
    apartment: {
      rooms: [
        { id: "bath", floorId: "eg", name: "Bath", area: { x: 0, y: 0, width: 7, depth: 3 } },
      ],
      furniture,
    },
    household: { devices: [] },
    ...(risers.length > 0 && { risers }),
    ...(routes.length > 0 && { routes }),
  }) as unknown as House;

describe("the rule package", () => {
  it("keeps the limits of an unventilated connection pipe with their source", () => {
    expect(DRAIN_RULES).toMatchObject({ minFall: 0.01, maxLength: 4, maxDrop: 1 });
    expect(DRAIN_RULES.source).toMatch(/DIN EN 12056-2/);
  });

  it("knows the usual drain height and takes the device's own", () => {
    expect(drainHeight(basin(0, 0))).toBe(DRAIN_FIXTURES.sink.height);
    expect(drainHeight(basin(0, 0, { drainHeight: 0.7 }))).toBe(0.7);
    expect(drainHeight(basin(0, 0, { category: "sofa" }))).toBeUndefined();
  });
});

describe("fall to the riser (#753)", () => {
  it("is fine for a basin next to the stack", () => {
    expect(drainChecks(house([basin(0.5, 0)]))).toEqual([]);
  });

  it("finds a basin 5.5 m away: too little fall and too long, estimated along the walls", () => {
    const checks = drainChecks(house([basin(5.3, 0.1)]));
    expect(checks.map((c) => c.code)).toEqual(["drain-long"]);
    // Raise the outlet: now the fall is too little as well.
    const high = { ...stack, outlets: { eg: 0.53 } };
    const both = drainChecks(house([basin(5.3, 0.1)], [high]));
    expect(both.map((c) => [c.code, c.level])).toEqual([
      ["drain-fall-low", "unusual"],
      ["drain-long", "unusual"],
    ]);
    expect(both[0]).toMatchObject({ fixtureId: "basin", riserId: "stack", estimated: true });
    expect(both[0]?.length).toBeCloseTo(5.725, 3);
    expect(both[0]?.value).toBeLessThan(DRAIN_RULES.minFall);
  });

  it("finds a shower draining below the riser outlet, which only a lifting unit makes work", () => {
    const checks = drainChecks(house([{ ...basin(0.5, 0), category: "shower" }]));
    expect(checks.map((c) => [c.code, c.level])).toEqual([["drain-fall-low", "unusual"]]);
    expect(checks[0]?.fall).toBeLessThan(0);
  });

  it("uses the drawn waste line as the way", () => {
    const line: Route = {
      id: "pipe",
      kind: "water",
      medium: "waste",
      floorId: "eg",
      height: 0.4,
      run: "wall",
      points: [
        { x: 1.0, y: 0.2 },
        { x: 1.0, y: 2.5 },
        { x: 0.1, y: 2.5 },
        { x: 0.1, y: 0.1 },
      ],
    };
    const checks = drainChecks(house([basin(0.9, 0)], [stack], [line]));
    expect(checks.map((c) => [c.code, c.routeId, c.estimated])).toEqual([
      ["drain-long", "pipe", false],
    ]);
  });

  it("says nothing without a waste riser on the floor", () => {
    expect(drainChecks(house([basin(5.3, 0.1)], []))).toEqual([]);
    expect(drainChecks(house([basin(5.3, 0.1)], [{ ...stack, medium: "cold" }]))).toEqual([]);
  });

  it("goes into the plan check with the device first", () => {
    const hints = planHints(house([basin(5.3, 0.1)]));
    expect(hints).toContainEqual(
      expect.objectContaining({ code: "drain-long", ids: ["basin", "stack"], estimated: true }),
    );
  });

  it("is a valid house with risers, media and a drain height", () => {
    expect(() => parseHouse(house([basin(0, 0, { drainHeight: 0.6 })]))).not.toThrow();
    expect(() => parseHouse(house([basin(0, 0)], [{ ...stack, outlets: { nowhere: 1 } }]))).toThrow(
      /outlets/,
    );
  });
});
