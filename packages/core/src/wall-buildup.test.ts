import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { houseToIfcx } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import type { House } from "./model.ts";
import { roomMould } from "./mould.ts";
import { HouseValidationError, parseHouse } from "./validate.ts";
import {
  type WallLayer,
  glaser,
  layersOf,
  putOutsideWallLayers,
  putWallLayers,
  uValueOfLayers,
} from "./wall-buildup.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

const invalid = (h: unknown) => {
  try {
    parseHouse(h);
    return [];
  } catch (error) {
    if (error instanceof HouseValidationError) return error.problems;
    throw error;
  }
};

const brick: WallLayer[] = [
  { material: "gypsum_plaster", thickness: 15 },
  { material: "solid_brick", thickness: 365 },
  { material: "lime_plaster", thickness: 20 },
];

describe("wall build-up and condensation (#570)", () => {
  it("works out the U-value from the layers", () => {
    // 36.5 cm solid brick with plaster: about 1.4 W/m²K, as tables give for old walls.
    expect(uValueOfLayers(brick)).toBeGreaterThan(1.2);
    expect(uValueOfLayers(brick)).toBeLessThan(1.6);
    const insulated = [...brick, { material: "eps", thickness: 140 } as const];
    expect(uValueOfLayers(insulated)).toBeLessThan(0.25);
    expect(uValueOfLayers([])).toBeUndefined();
    expect(uValueOfLayers(undefined)).toBeUndefined();
  });

  it("keeps an uninsulated brick wall and one insulated outside dry", () => {
    expect(glaser(brick)?.condensation).toBe(false);
    const outside = glaser([...brick, { material: "mineral_wool", thickness: 140 }]);
    expect(outside?.condensation).toBe(false);
    // Temperatures fall from inside to outside.
    const t = outside?.points.map((p) => p.celsius) ?? [];
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeLessThan(t[i - 1] ?? 0);
  });

  it("finds condensation behind open inside insulation, and a vapour retarder helps", () => {
    const inside: WallLayer[] = [
      { material: "gypsum_board", thickness: 12.5 },
      { material: "mineral_wool", thickness: 100 },
      ...brick.slice(1),
    ];
    const wet = glaser(inside);
    expect(wet?.condensation).toBe(true);
    // The water forms in the cold part: insulation or brick, not the board.
    expect(wet?.wetLayers).not.toContain(0);
    const tight = glaser([
      { material: "gypsum_board", thickness: 12.5 },
      { material: "vapour_barrier", thickness: 0.2 },
      { material: "mineral_wool", thickness: 100 },
      ...brick.slice(1),
    ]);
    expect(tight?.condensation).toBe(false);
    expect(tight?.sd).toBeGreaterThan(100);
    expect(glaser([])).toBeUndefined();
  });

  it("keeps the layers through validation and IFCX, and the mould estimate uses them", () => {
    const h = putOutsideWallLayers(house(), brick);
    expect(invalid(h)).toEqual([]);
    const back = ifcxToHouse([houseToIfcx(h, { id: "demo" }).built]);
    expect(back.building.outsideWallLayers).toEqual(brick);
    const room = h.apartment.rooms.find((r) => roomMould(h, new Map(), r.id) !== undefined);
    expect(room).toBeDefined();
    const mould = roomMould(h, new Map(), room?.id ?? "");
    expect(mould?.basis.uSource).toBe("layers");
    expect(mould?.basis.uValue).toBe(uValueOfLayers(brick));
    expect(putOutsideWallLayers(h, []).building).not.toHaveProperty("outsideWallLayers");
    const bad = putOutsideWallLayers(house(), [{ material: "cheese" as "eps", thickness: -1 }]);
    expect(invalid(bad).join(" ")).toMatch(/material must be one of/u);
    expect(invalid(bad).join(" ")).toMatch(/thickness must be millimetres/u);
  });

  it("puts layers on a drawn wall, which wins over the building's", () => {
    const h = house();
    const wall = {
      id: "wall-x",
      floorId: h.building.floors[0]?.id ?? "",
      roomIds: ["living-room"],
      start: { x: 0, y: 0 },
      end: { x: 3, y: 0 },
    };
    const withWall: House = { ...h, apartment: { ...h.apartment, walls: [wall] } };
    const own = putWallLayers(
      putOutsideWallLayers(withWall, brick),
      ["wall-x"],
      [{ material: "concrete", thickness: 200 }],
    );
    expect(invalid(own)).toEqual([]);
    expect(layersOf(own, own.apartment.walls?.[0])).toEqual([
      { material: "concrete", thickness: 200 },
    ]);
    const cleared = putWallLayers(own, ["wall-x"], []);
    expect(cleared.apartment.walls?.[0]).not.toHaveProperty("layers");
    expect(layersOf(cleared, cleared.apartment.walls?.[0])).toEqual(brick);
  });
});
