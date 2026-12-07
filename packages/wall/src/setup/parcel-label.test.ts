import { describe, expect, it } from "vitest";
import { inside, parcelLabelPoint } from "./parcel-label.ts";

const square = (x: number, y: number, w: number, h = w) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

describe("parcelLabelPoint", () => {
  it("puts the number inside the parcel, away from its edges", () => {
    const p = parcelLabelPoint(square(0, 0, 20));
    expect(inside(p, square(0, 0, 20))).toBe(true);
    expect(p.x).toBeGreaterThan(7);
    expect(p.x).toBeLessThan(13);
  });

  it("keeps the number off the house", () => {
    const parcel = square(0, 0, 30, 20);
    const house = square(0, 0, 18, 20);
    const p = parcelLabelPoint(parcel, [house]);
    expect(inside(p, house)).toBe(false);
    expect(inside(p, parcel)).toBe(true);
  });

  it("finds room in an L-shaped parcel, not in its notch", () => {
    const l = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 30 },
      { x: 0, y: 30 },
    ];
    const p = parcelLabelPoint(l);
    expect(inside(p, l)).toBe(true);
  });

  it("falls back to the middle of a parcel too thin for the grid", () => {
    const p = parcelLabelPoint(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 0 },
      ],
      [],
      4,
    );
    expect(p.x).toBeCloseTo(20 / 3);
  });
});
