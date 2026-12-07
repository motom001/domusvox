import { describe, expect, it } from "vitest";
import type { House } from "@domusvox/core";
import demo from "../../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import {
  OVERLAY_COLOUR,
  bandOfChoice,
  coverageOverlay,
  isRadioChoice,
  needsOf,
  placeLabels,
  type OverlayWords,
} from "./coverage-overlay.ts";

const words: OverlayWords = {
  room: (l) => `5 GHz: ${l}`,
  changed: (b, a) => `5 GHz: ${b} → ${a}`,
  place: (c) => `wifi ${c.wifi ?? "-"}, socket ${c.socket === undefined ? "-" : "yes"}`,
};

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
    const overlay = coverageOverlay(house(), "dect", undefined, words).overlay;
    expect(overlay).toMatchObject({ kind: "overlay", grids: [], labels: [] });
  });

  it("covers the floors with rooms from an access point placed in the plan, within openPlan3D's limits", () => {
    const overlay = coverageOverlay(withAccessPoint(), 5, undefined, words).overlay;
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
      words,
    ).overlay;
    const straight = coverageOverlay(withAccessPoint(), 5, undefined, words).overlay;
    const g = turned.grids[0]!;
    const s = straight.grids[0]!;
    expect(g.cols * g.rows).toBeGreaterThan(0);
    expect([g.cols, g.rows]).not.toEqual([s.cols, s.rows]);
  });

  it("shows before → after for a room whose level changed since the choice was made", () => {
    const h = withAccessPoint();
    const first = coverageOverlay(h, 5, undefined, words);
    const roomId = [...first.levels.keys()][0]!;
    const before = new Map(first.levels).set(
      roomId,
      first.levels.get(roomId) === "none" ? "good" : "none",
    );
    const again = coverageOverlay(h, 5, undefined, words, before).overlay;
    expect(again.labels.some((l) => l.text.includes("→"))).toBe(true);
  });

  it("checks the place of a placed tablet: Wi-Fi and the next socket (#472)", () => {
    expect(needsOf({ element: "electrical:wall_tablet", category: "wallTablet" })).toEqual({
      wifi: true,
      power: true,
    });
    expect(needsOf({ category: "camera" })).toEqual({ wifi: true, power: true });
    expect(needsOf({ element: "basis:sofa", category: "sofa" })).toBeUndefined();
    const h = withAccessPoint();
    const ap = h.apartment.furniture!.at(-1)!;
    const tablet = {
      ...ap,
      id: "op-tablet",
      element: "electrical:wall_tablet",
      category: "wallTablet",
    };
    const withTablet: House = {
      ...h,
      apartment: { ...h.apartment, furniture: [...h.apartment.furniture!, tablet] },
    };
    const labels = placeLabels(withTablet, undefined, words);
    expect(labels).toHaveLength(1);
    expect(labels[0]!.text).toMatch(/^wifi good/);
  });
});
