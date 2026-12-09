import { describe, expect, it } from "vitest";
import { canHangOn } from "./ModuleDetails.tsx";

describe("what a part may hang on (#593 review)", () => {
  it("lets breakers hang on an RCD or the main switch, not the other way round", () => {
    expect(canHangOn("mcb", "rcd")).toBe(true);
    expect(canHangOn("mcb", "main_switch")).toBe(true);
    expect(canHangOn("rcd", "mcb")).toBe(false);
    expect(canHangOn("main_switch", "rcd")).toBe(false);
  });

  it("lets N/PE terminals hang only on an RCD, and a blank on nothing", () => {
    expect(canHangOn("busbar", "rcd")).toBe(true);
    expect(canHangOn("busbar", "mcb")).toBe(false);
    expect(canHangOn("busbar", "main_switch")).toBe(false);
    expect(canHangOn("blank", "rcd")).toBe(false);
  });

  it("puts the distribution block between the main switch and the RCDs", () => {
    expect(canHangOn("distribution_block", "main_switch")).toBe(true);
    expect(canHangOn("rcd", "distribution_block")).toBe(true);
    expect(canHangOn("mcb", "distribution_block")).toBe(true);
    expect(canHangOn("distribution_block", "rcd")).toBe(false);
    expect(canHangOn("main_switch", "distribution_block")).toBe(false);
  });

  it("never offers a part that holds nothing", () => {
    expect(canHangOn("mcb", "meter")).toBe(false);
    expect(canHangOn("actuator", "terminals")).toBe(false);
  });
});
