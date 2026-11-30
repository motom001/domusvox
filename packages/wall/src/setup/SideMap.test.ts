import type { SiteFacade } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { sideWalls, viewpoint } from "./SideMap.tsx";

// A 10 × 6 m box, x east, y south, corners clockwise on the map.
const box = [
  { x: -5, y: -3 },
  { x: 5, y: -3 },
  { x: 5, y: 3 },
  { x: -5, y: 3 },
];
const side = (index: number, edges?: number): SiteFacade => ({
  index,
  ...(edges ? { edges } : {}),
  facing: "N",
  length: 10,
  kind: "other",
});

describe("viewpoint", () => {
  it("stands outside the side and looks at the house", () => {
    const north = viewpoint(box, side(0), 4);
    expect(north?.stand).toEqual({ x: 0, y: -7 });
    expect(north?.look.y).toBeCloseTo(1);
    const east = viewpoint(box, side(1), 4);
    expect(east?.stand).toEqual({ x: 9, y: 0 });
  });

  it("does not depend on which way the outline runs", () => {
    const reversed = [...box].reverse();
    // Corner 2 → 3 of the reversed box is the north wall.
    expect(viewpoint(reversed, side(2), 4)?.stand).toEqual({ x: 0, y: -7 });
  });

  it("covers every wall of a side that spans several", () => {
    expect(sideWalls(box, side(3, 2))).toHaveLength(2);
    // West and north wall together: stand to the north-west.
    const view = viewpoint(box, side(3, 2), 4);
    expect(view?.stand.x).toBeLessThan(-3);
    expect(view?.stand.y).toBeLessThan(-3);
  });
});
