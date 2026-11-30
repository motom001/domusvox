import { describe, expect, it } from "vitest";
import type { RankedBuilding } from "@domusvox/core";
import { offeredParcels, orderParcels, parcelLetter, plotForParcels } from "./Parcels.tsx";
import type { SetupState } from "./state.ts";

// Synthetic parcels of 0.001° × 0.001° in a row from west to east, and one apart.
const box = (lon: number) => [
  { lat: 51.001, lon }, // pii-check: ignore (synthetic)
  { lat: 51.001, lon: lon + 0.001 },
  { lat: 51.0, lon: lon + 0.001 },
  { lat: 51.0, lon },
];
const own = box(13.0);
const east = box(13.001);
const further = box(13.002);
const apart = box(13.01);

const building = (id: string, lon: number): RankedBuilding =>
  ({
    candidate: {
      id,
      outline: box(lon).map((p, i) => ({
        lat: i < 2 ? p.lat - 0.0004 : p.lat + 0.0004,
        lon: i === 0 || i === 3 ? p.lon + 0.0004 : p.lon - 0.0004,
      })),
      attribution: { source: "t", licence: "t", text: "t" },
    },
  }) as unknown as RankedBuilding;

describe("parcels of the plot (#77)", () => {
  it("keeps the own parcel first and orders the others by distance", () => {
    expect(orderParcels([own, apart, east])).toEqual([own, east, apart]);
    expect(orderParcels([])).toEqual([]);
  });

  it("names parcels with letters", () => {
    expect([0, 1, 25, 26, 27].map(parcelLetter)).toEqual(["A", "B", "Z", "AA", "AB"]);
  });

  it("offers the chosen parcels and those bordering on them", () => {
    const all = [own, east, further, apart];
    expect(offeredParcels(all, [0])).toEqual([0, 1]);
    expect(offeredParcels(all, [0, 1])).toEqual([0, 1, 2]);
  });

  it("ticks the buildings on an added parcel and unticks them when it goes", () => {
    const state: SetupState = {
      step: "house",
      example: false,
      chosenId: "house",
      buildings: [building("house", 13.0), building("barn", 13.001), building("shed", 13.01)],
      plot: { shed: "Shed" },
      parcels: { buildingId: "house", all: [own, east], chosen: [0] },
    };
    const added = plotForParcels(state, [0, 1], (n) => `Building ${String(n)}`);
    expect(added).toEqual({ shed: "Shed", barn: "Building 2" });
    const back = plotForParcels(
      {
        ...state,
        plot: { ...added, barn: "Barn" },
        parcels: { ...state.parcels!, chosen: [0, 1] },
      },
      [0],
      (n) => `Building ${String(n)}`,
    );
    expect(back).toEqual({ shed: "Shed" });
  });
});
