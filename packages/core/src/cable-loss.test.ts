import { describe, expect, it } from "vitest";
import { cableAdvice, cableLoss, phasesOf } from "./cable-loss.ts";

describe("rough cable check (#496)", () => {
  it("counts a five-core cable three-phase and a three-core one single-phase", () => {
    expect(phasesOf({ cores: 5 })).toBe(3);
    expect(phasesOf({ cores: 3 })).toBe(1);
  });

  it("works out drop and loss for a wallbox on 5 × 6 mm² over 90 m", () => {
    const loss = cableLoss(6, 90, 11000, 3);
    expect(loss.current).toBeCloseTo(15.88, 1);
    expect(loss.dropPercent).toBeCloseTo(1.84, 1);
    expect(loss.lossWatts).toBeCloseTo(202, -1);
  });

  it("works out a single-phase circuit there and back", () => {
    // 3680 W at 230 V = 16 A; 20 m of 1.5 mm²: R = 0.237 Ω per conductor.
    const loss = cableLoss(1.5, 20, 3680, 1);
    expect(loss.current).toBeCloseTo(16, 5);
    expect(loss.dropVolts).toBeCloseTo(7.6, 1);
    expect(loss.dropPercent).toBeCloseTo(3.3, 1);
  });

  it("suggests the next cross-section that keeps within 3 %", () => {
    const advice = cableAdvice({ cores: 5, crossSection: 6, length: 90 }, 22000);
    expect(advice?.fine).toBe(false);
    expect(advice?.loss.dropPercent).toBeCloseTo(3.68, 1);
    expect(advice?.better?.crossSection).toBe(10);
    expect(advice?.better?.loss.dropPercent).toBeCloseTo(2.21, 1);
  });

  it("says nothing while the length or the load is not known", () => {
    expect(cableAdvice({ cores: 3, crossSection: 1.5 }, 2000)).toBeUndefined();
    expect(cableAdvice({ cores: 3, crossSection: 1.5, length: 10 }, undefined)).toBeUndefined();
    expect(cableAdvice(undefined, 2000)).toBeUndefined();
  });

  it("is fine for a short, thick enough cable", () => {
    expect(cableAdvice({ cores: 3, crossSection: 2.5, length: 10 }, 2000)?.fine).toBe(true);
  });
});
