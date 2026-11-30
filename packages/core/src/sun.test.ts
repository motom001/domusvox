import { describe, expect, it } from "vitest";
import { sunDirection, sunPosition } from "./sun.ts";

// A rounded position in the middle of Germany, not a real home.
const MIDDLE = { lat: 51, lon: 10 };

describe("sun position (#113)", () => {
  it("stands high in the south at midsummer noon", () => {
    const sun = sunPosition(MIDDLE, new Date("2026-06-21T11:20:00Z"));
    expect(sun.altitude).toBeGreaterThan(61);
    expect(sun.altitude).toBeLessThan(63.5);
    expect(sun.azimuth).toBeGreaterThan(170);
    expect(sun.azimuth).toBeLessThan(190);
  });

  it("stays low in winter and has set in the evening", () => {
    const noon = sunPosition(MIDDLE, new Date("2026-12-21T11:20:00Z"));
    expect(noon.altitude).toBeGreaterThan(14);
    expect(noon.altitude).toBeLessThan(17);
    expect(sunPosition(MIDDLE, new Date("2026-12-21T17:00:00Z")).altitude).toBeLessThan(0);
  });

  it("rises in the east and sets in the west", () => {
    const morning = sunPosition(MIDDLE, new Date("2026-03-20T06:00:00Z"));
    const evening = sunPosition(MIDDLE, new Date("2026-03-20T17:00:00Z"));
    expect(morning.azimuth).toBeGreaterThan(80);
    expect(morning.azimuth).toBeLessThan(110);
    expect(evening.azimuth).toBeGreaterThan(250);
    expect(evening.azimuth).toBeLessThan(280);
  });

  it("points the light direction to the sun", () => {
    const south = sunDirection({ azimuth: 180, altitude: 0 });
    expect(south.x).toBeCloseTo(0);
    expect(south.y).toBeCloseTo(1); // y grows to the south on the plan
    expect(sunDirection({ azimuth: 90, altitude: 90 }).z).toBeCloseTo(1);
  });
});
