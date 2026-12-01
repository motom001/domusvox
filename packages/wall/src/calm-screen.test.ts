import { describe, expect, it } from "vitest";
import { isNight } from "./components/CalmScreen.tsx";

describe("isNight", () => {
  const place = { lat: 51, lon: 10 };

  it("follows the sun where the house stands", () => {
    expect(isNight(place, new Date("2026-12-01T11:00:00Z"))).toBe(false);
    expect(isNight(place, new Date("2026-12-01T22:00:00Z"))).toBe(true);
    // Midsummer evening: still light at 18:00 UTC (20:00 in Germany).
    expect(isNight(place, new Date("2026-06-21T18:00:00Z"))).toBe(false);
  });

  it("uses 21 to 6 o'clock without a place", () => {
    expect(isNight(undefined, new Date(2026, 11, 1, 20, 59))).toBe(false);
    expect(isNight(undefined, new Date(2026, 11, 1, 21, 0))).toBe(true);
    expect(isNight(undefined, new Date(2026, 11, 1, 5, 59))).toBe(true);
    expect(isNight(undefined, new Date(2026, 11, 1, 6, 0))).toBe(false);
  });
});
