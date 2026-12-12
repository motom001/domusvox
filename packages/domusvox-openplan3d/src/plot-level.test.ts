/**
 * The plot of the example family house on openPlan3D's plot level (#793):
 * areas, sloping ground, pieces and lines in the ground, kept apart from what
 * the person drew there, and the plot kept when the plan comes back.
 */
import { HOUSE_SCHEMA, isPlotFloor, type House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { applyOpenPlan, houseToOpenPlan, SITE_ID } from "./convert.ts";
import { exampleHomes } from "./examples.ts";
import { SITE_PREFIX, withPlotLevel } from "./plot-level.ts";

const found = exampleHomes().find((h) => h.key === "family-house");
if (!found) throw new Error("the family house is missing");
const house: House = found.house;
const plot = new Set(house.building.floors.filter(isPlotFloor).map((f) => f.id));
const areas = house.apartment.rooms.filter((r) => plot.has(r.floorId));
const pieces = (house.apartment.furniture ?? []).filter((f) =>
  areas.some((a) => a.id === f.roomId),
);

type Rec = Record<string, unknown>;
const project = (extra: Rec = {}): Rec => ({
  floors: [{ id: "f0", level: 0, walls: [] }],
  ...extra,
});

describe("the plot on openPlan3D's plot level", () => {
  it("puts areas, sloping ground, pieces and lines on a level of its own", () => {
    const out = withPlotLevel(project(), house, undefined, { language: "de" }) as Rec;
    const site = out.site as Rec;
    expect(site.id).toBe(SITE_ID);
    const kinds = (site.areas as Rec[]).map((a) => a.kind);
    expect(kinds).toHaveLength(areas.length);
    expect(new Set(kinds)).toEqual(new Set(["lawn", "bed", "terrace", "path", "driveway"]));
    // The garden rises 1.5 m towards the back.
    const heights = ((site.terrain as Rec).points as Rec[]).map((p) => p.z);
    expect(Math.max(...(heights as number[]))).toBe(150);
    expect(Math.min(...(heights as number[]))).toBe(0);
    const floors = out.floors as Rec[];
    const level = floors.find((f) => f.buildingId === SITE_ID);
    expect(level?.name).toBe("Grundstück");
    expect((level?.furniture as Rec[]).length).toBe(pieces.length);
    const pool = (level?.furniture as Rec[]).find((f) => f.id === `${SITE_PREFIX}pool`);
    expect(pool?.catalogId).toBe("pool_rectangular");
    expect((level?.serviceLines as Rec[]).every((l) => l.run === "ground")).toBe(true);
    // The house is a building of its own, so the plot shows as its own level.
    expect(floors.find((f) => f.id === "f0")?.buildingId).toBe("domusvox-house");
  });

  it("keeps what the person drew there, and gives the same result on every load", () => {
    const drawn = { id: "mine", name: "Kräuter", kind: "bed", points: [] };
    const once = withPlotLevel(
      project({ site: { id: "s", boundary: [], areas: [drawn] } }),
      house,
      undefined,
    );
    const twice = withPlotLevel(once, house, undefined);
    expect(twice).toEqual(once);
    expect(((twice as Rec).site as Rec).areas).toContainEqual(drawn);
  });

  it("leaves a house without a plot as it is", () => {
    const flat: House = {
      schema: HOUSE_SCHEMA,
      building: { name: "x", floors: [{ id: "f", level: 0, name: "EG" }] },
      apartment: { rooms: [] },
      household: { devices: [] },
    };
    const p = project();
    expect(withPlotLevel(p, flat, undefined)).toBe(p);
  });

  it("keeps the plot when the plan comes back from the editor", () => {
    const back = applyOpenPlan(house, houseToOpenPlan(house, { language: "de" }), {
      newName: (n) => `Raum ${String(n)}`,
      language: "de",
      keepPlace: true,
    }).house;
    expect(back.building.floors.filter(isPlotFloor)).toHaveLength(1);
    expect(back.apartment.rooms.filter((r) => plot.has(r.floorId))).toHaveLength(areas.length);
    expect(
      (back.apartment.furniture ?? []).filter((f) => areas.some((a) => a.id === f.roomId)),
    ).toHaveLength(pieces.length);
  });
});
