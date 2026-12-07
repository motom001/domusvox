import { describe, expect, it } from "vitest";
import type { House } from "@domusvox/core";
import demo from "../../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import {
  OVERLAY_COLOUR,
  bandOfChoice,
  coverageOverlay,
  isRadioChoice,
} from "./coverage-overlay.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

/** The demo house with an access point placed in its first room, as from the editor's catalogue. */
function withAccessPoint(): House {
  const h = house();
  const room = h.apartment.rooms[0]!;
  const o = room.outline?.[0] ?? { x: 0, y: 0 };
  const piece = {
    id: "op-ap",
    roomId: room.id,
    category: "storage",
    element: "building_services:wifi_access_point",
    footprint: [
      { x: o.x + 0.5, y: o.y + 0.5 },
      { x: o.x + 0.7, y: o.y + 0.5 },
      { x: o.x + 0.7, y: o.y + 0.7 },
      { x: o.x + 0.5, y: o.y + 0.7 },
    ],
    height: 0.05,
  };
  return {
    ...h,
    apartment: { ...h.apartment, furniture: [...(h.apartment.furniture ?? []), piece] },
  };
}

describe("coverage in the plan editor (#609)", () => {
  it("reads the editor's choice", () => {
    expect(isRadioChoice("dect")).toBe(true);
    expect(isRadioChoice("6")).toBe(false);
    expect(bandOfChoice("2.4")).toBe(2.4);
    expect(bandOfChoice("off")).toBeUndefined();
  });

  it("sends nothing while nothing sends on the band", () => {
    const overlay = coverageOverlay(house(), "dect", undefined, (l) => l);
    expect(overlay).toMatchObject({ kind: "overlay", grids: [], labels: [] });
  });

  it("covers the floors with rooms from an access point placed in the plan, within openPlan3D's limits", () => {
    const overlay = coverageOverlay(withAccessPoint(), 5, undefined, (l) => `5 GHz: ${l}`);
    expect(overlay.grids.length).toBeGreaterThan(0);
    expect(overlay.grids.length).toBeLessThanOrEqual(4);
    expect(overlay.grids.reduce((n, g) => n + g.cols * g.rows, 0)).toBeLessThanOrEqual(40_000);
    for (const g of overlay.grids) expect(g.cells).toHaveLength(g.cols * g.rows);
    const cells = overlay.grids.flatMap((g) => g.cells);
    expect(cells).toContain(OVERLAY_COLOUR.good);
    expect(overlay.labels.some((l) => l.text === "5 GHz: good")).toBe(true);
  });

  it("lays the grid straight with the plan", () => {
    const turned = coverageOverlay(
      withAccessPoint(),
      5,
      { angle: Math.PI / 2, pivot: { x: 0, y: 0 } },
      (l) => l,
    );
    const straight = coverageOverlay(withAccessPoint(), 5, undefined, (l) => l);
    const g = turned.grids[0]!;
    const s = straight.grids[0]!;
    expect(g.cols * g.rows).toBeGreaterThan(0);
    expect([g.cols, g.rows]).not.toEqual([s.cols, s.rows]);
  });
});
