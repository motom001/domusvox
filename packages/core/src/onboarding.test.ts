import { describe, expect, it } from "vitest";
import { floorName, houseFromSetup, withOuterWalls } from "./onboarding.ts";
import { parseHouse } from "./validate.ts";

const site = {
  location: { lat: 51.05, lon: 13.74 }, // pii-check: ignore (synthetic)
  outline: [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 8 },
    { x: 0, y: 8 },
  ],
  sources: [{ source: "OpenStreetMap", licence: "ODbL-1.0", text: "© OpenStreetMap contributors" }],
};

describe("house from the setup assistant", () => {
  it("names floors in English and German", () => {
    expect(floorName(0)).toEqual({ en: "Ground floor", de: "Erdgeschoss" });
    expect(floorName(1)).toEqual({ en: "1st floor", de: "1. Obergeschoss" });
    expect(floorName(2)).toEqual({ en: "2nd floor", de: "2. Obergeschoss" });
    expect(floorName(11)).toEqual({ en: "11th floor", de: "11. Obergeschoss" });
    expect(floorName(-1)).toEqual({ en: "Basement", de: "Keller" });
  });

  it("builds a whole house with a private garden", () => {
    const house = houseFromSetup({
      site,
      levels: 2,
      basement: true,
      area: { kind: "house" },
      garden: "private",
    });
    expect(house.building.floors.map((f) => f.id)).toEqual(["basement-1", "ground", "floor-1"]);
    expect(house.apartment.floorIds).toBeUndefined();
    expect(house.building.site?.outdoor).toEqual([
      { id: "garden", kind: "garden", use: "private" },
    ]);
    expect(parseHouse(JSON.parse(JSON.stringify(house)))).toEqual(house);
  });

  it("builds an apartment on one floor with a shared garden, without names", () => {
    const house = houseFromSetup({
      site,
      levels: 4,
      area: { kind: "apartment", levels: [2] },
      garden: "shared",
    });
    expect(house.apartment.floorIds).toEqual(["floor-2"]);
    expect(house.building.site?.levels).toBe(4);
    expect(JSON.stringify(house.building.site?.outdoor)).toBe(
      '[{"id":"garden","kind":"garden","use":"shared"}]',
    );
    expect(() => parseHouse({ ...house, apartment: { floorIds: ["attic"], rooms: [] } })).toThrow(
      /floorIds must list existing floors/,
    );
  });
});

describe("the floor plan frame (#206)", () => {
  it("puts the outer walls on every floor of a house", () => {
    const house = withOuterWalls(
      houseFromSetup({ site, levels: 2, basement: true, area: { kind: "house" } }),
    );
    for (const floor of house.building.floors) {
      expect(house.apartment.walls?.filter((w) => w.floorId === floor.id)).toHaveLength(4);
    }
    expect(parseHouse(JSON.parse(JSON.stringify(house)))).toEqual(house);
    // Floors with walls keep them: a second frame adds nothing.
    expect(withOuterWalls(house)).toEqual(house);
  });

  it("only on the apartment's own floors", () => {
    const house = withOuterWalls(
      houseFromSetup({ site, levels: 3, area: { kind: "apartment", levels: [1] } }),
    );
    const own = house.apartment.walls?.filter((w) => w.floorId === "floor-1") ?? [];
    expect(own).toHaveLength(4);
    expect(own.every((w) => w.locked)).toBe(true);
  });

  it("puts the outline as a shell on other households' full floors and basements (#298)", () => {
    const base = houseFromSetup({
      site,
      levels: 3,
      basement: true,
      area: { kind: "apartment", levels: [1] },
    });
    // The top floor is an attic: the roof shapes it, so no straight walls there.
    const top = Math.max(...base.building.floors.map((f) => f.level));
    const house = withOuterWalls({
      ...base,
      building: {
        ...base.building,
        floors: base.building.floors.map((f) =>
          f.level === top ? { ...f, kind: "attic" as const } : f,
        ),
      },
    });
    const walled = new Set(house.apartment.walls?.map((w) => w.floorId));
    for (const floor of house.building.floors) {
      expect(walled.has(floor.id)).toBe(floor.level !== top);
    }
    expect(withOuterWalls(house)).toEqual(house);
  });
});
