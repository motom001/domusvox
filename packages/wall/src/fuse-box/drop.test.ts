import { describe, expect, it } from "vitest";
import { grabOffset, movedEnough, slotAt } from "./drop.ts";

describe("dropping a module on the rail (#440)", () => {
  it("finds the width under the pointer, minus where the module was taken", () => {
    // 12 widths of 30 px from x = 100.
    expect(slotAt(100, 100, 360, 12, 1)).toBe(0);
    expect(slotAt(250, 100, 360, 12, 1)).toBe(5);
    expect(slotAt(250, 100, 360, 12, 4, 2)).toBe(3);
  });

  it("keeps the module on the rail", () => {
    expect(slotAt(0, 100, 360, 12, 4)).toBe(0);
    expect(slotAt(1000, 100, 360, 12, 4)).toBe(8);
    expect(slotAt(50, 0, 0, 12, 1)).toBe(0);
  });

  it("knows where a module was taken", () => {
    expect(grabOffset(10, 0, 120, 4)).toBe(0);
    expect(grabOffset(95, 0, 120, 4)).toBe(3);
    expect(grabOffset(95, 0, 30, 1)).toBe(0);
    expect(grabOffset(500, 0, 120, 4)).toBe(3);
  });

  it("tells a tap from a drag", () => {
    expect(movedEnough(3, 3)).toBe(false);
    expect(movedEnough(5, 5)).toBe(true);
  });
});
