import type { Room } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { nameSpot, roomClip } from "./room-shape.ts";

const box: Room = {
  id: "office",
  name: "Office",
  floorId: "eg",
  use: "office",
  area: { x: 0, y: 0, width: 4, depth: 4 },
};

// A square turned by 45 degrees: its corners touch the middle of each side of the box.
const turned: Room = {
  ...box,
  outline: [
    { x: 2, y: 0 },
    { x: 4, y: 2 },
    { x: 2, y: 4 },
    { x: 0, y: 2 },
  ],
};

describe("room shapes on the plan", () => {
  it("leaves plain boxes alone", () => {
    expect(roomClip(box)).toBeUndefined();
    expect(nameSpot(box)).toBeUndefined();
  });

  it("cuts a turned room down to its walls", () => {
    expect(roomClip(turned)).toBe("polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)");
  });

  it("puts the name inside a turned room, below its highest corner", () => {
    expect(nameSpot(turned)).toEqual({ x: "50%", y: "15%" });
  });

  it("keeps the usual corner for a shape that fills it", () => {
    const square = {
      ...box,
      outline: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 4 },
        { x: 0, y: 4 },
      ],
    };
    expect(nameSpot(square)).toBeUndefined();
  });
});
