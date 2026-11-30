import { describe, expect, it } from "vitest";
import { HOUSE_SCHEMA, type House } from "./model.ts";
import {
  compassOf,
  distanceToPolygon,
  estimateLevels,
  facades,
  normalizeOutline,
  openRing,
  pointInPolygon,
  polygonArea,
  roundLocation,
  siteProblems,
  toLocalMetres,
  type Site,
} from "./site.ts";
import { candidateToSite, lookupBuildings, sourcesFor, type SiteSource } from "./site-source.ts";
import { parseHouse } from "./validate.ts";

// A 10 x 20 m rectangle, long sides facing east and west.
const rect = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 20 },
  { x: 0, y: 20 },
];

describe("site geometry", () => {
  it("rounds a position to about 100 m", () => {
    expect(roundLocation({ lat: 51.123456, lon: 13.987654 })).toEqual({ lat: 51.123, lon: 13.988 });
  });

  it("converts positions to metres, north up", () => {
    const origin = { lat: 51, lon: 13 };
    const [east, north] = toLocalMetres(
      [
        { lat: 51, lon: 13.001 },
        { lat: 51.001, lon: 13 },
      ],
      origin,
    );
    expect(east?.x).toBeCloseTo(70, 0);
    expect(east?.y).toBeCloseTo(0, 5);
    expect(north?.x).toBeCloseTo(0, 5);
    expect(north?.y).toBeCloseTo(-111.2, 0);
  });

  it("moves an outline to start at 0/0 and drops the closing point", () => {
    const ring = openRing([...rect.map((p) => ({ x: p.x - 5, y: p.y + 3 })), { x: -5, y: 3 }]);
    expect(normalizeOutline(ring)).toEqual(rect);
  });

  it("measures area and finds points inside", () => {
    expect(polygonArea(rect)).toBe(200);
    expect(pointInPolygon({ x: 5, y: 5 }, rect)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 5 }, rect)).toBe(false);
    expect(distanceToPolygon({ x: 13, y: 24 }, rect)).toBeCloseTo(5);
  });

  it("tells which way each wall faces, in both winding orders", () => {
    for (const outline of [rect, [...rect].reverse()]) {
      const sides = facades(outline);
      expect(sides.map((f) => f.facing).sort()).toEqual(["E", "N", "S", "W"]);
      expect(sides[0]?.length).toBe(20);
      expect(["E", "W"]).toContain(sides[0]?.facing);
      const south = sides.find((f) => f.facing === "S");
      expect(south?.length).toBe(10);
      expect(south?.bearing).toBeCloseTo(180);
    }
    expect(compassOf(-45)).toBe("NW");
    expect(compassOf(359)).toBe("N");
  });

  it("estimates floors from levels or height", () => {
    expect(estimateLevels(2.4)).toBe(2);
    expect(estimateLevels(undefined, 9.5)).toBe(3);
    expect(estimateLevels(undefined, 2)).toBe(1);
    expect(estimateLevels()).toBeUndefined();
  });
});

describe("site in the house model", () => {
  const site: Site = {
    location: { lat: 51.05, lon: 13.738 },
    outline: rect,
    levels: 3,
    sources: [
      { source: "OpenStreetMap", licence: "ODbL-1.0", text: "© OpenStreetMap contributors" },
    ],
    outdoor: [{ id: "garden", kind: "garden", use: "shared" }],
  };
  const house: House = {
    schema: HOUSE_SCHEMA,
    building: { name: "House", floors: [{ id: "eg", name: "Ground floor", level: 0 }], site },
    apartment: { rooms: [] },
    household: { devices: [] },
  };

  it("accepts a valid site", () => {
    expect(siteProblems(site)).toEqual([]);
    expect(parseHouse(JSON.parse(JSON.stringify(house)))).toEqual(house);
  });

  it("refuses a precise position, a short outline and unknown uses", () => {
    const problems = siteProblems({
      location: { lat: 51.050123, lon: 13.738 },
      outline: [{ x: 0, y: 0 }],
      sources: [],
      outdoor: [{ id: "garden", kind: "garden", use: "neighbour" }],
    });
    expect(problems.join("\n")).toMatch(/rounded to three decimals/);
    expect(problems.join("\n")).toMatch(/outline needs at least three points/);
    expect(problems.join("\n")).toMatch(/use must be one of private, shared/);
  });
});

describe("site sources", () => {
  const source = (id: string, regions: string[]): SiteSource => ({
    id,
    name: id,
    regions,
    attribution: { source: id, licence: "test", text: id },
    sends: "nothing",
  });
  const world = source("osm", ["*"]);
  const germany = source("bkg", ["DE"]);
  const saxony = source("sachsen", ["DE-SN"]);
  const bavaria = source("bayern", ["DE-BY"]);

  it("asks the most specific sources first and skips other regions", () => {
    const all = [world, bavaria, germany, saxony];
    expect(sourcesFor(all, { country: "DE", region: "DE-SN" }).map((s) => s.id)).toEqual([
      "sachsen",
      "bkg",
      "osm",
    ]);
    expect(sourcesFor(all, { country: "AT" }).map((s) => s.id)).toEqual(["osm"]);
    expect(sourcesFor(all, {}).map((s) => s.id)).toEqual(["osm"]);
  });
});

describe("combining sources", () => {
  const box = (lat: number, lon: number, size = 0.0002) => [
    { lat, lon },
    { lat, lon: lon + size },
    { lat: lat - size, lon: lon + size },
    { lat: lat - size, lon },
  ];
  const osm = {
    source: "OpenStreetMap",
    licence: "ODbL-1.0",
    text: "© OpenStreetMap contributors",
  };
  const state = { source: "State survey", licence: "dl-de/by-2.0", text: "© State survey" };
  const at = {
    id: "a",
    label: "x",
    location: { lat: 51.0001, lon: 13.0001 },
    country: "DE",
    region: "DE-SN",
  };

  it("prefers the official outline and keeps details from OpenStreetMap", async () => {
    const official: SiteSource = {
      id: "sachsen",
      name: "Sachsen",
      regions: ["DE-SN"],
      attribution: state,
      sends: "",
      buildings: () =>
        Promise.resolve([
          {
            id: "s:1",
            outline: box(51.0002, 13.0),
            height: 9.5,
            roof: "gabled",
            attribution: state,
          },
        ]),
    };
    const world: SiteSource = {
      id: "osm",
      name: "OSM",
      regions: ["*"],
      attribution: osm,
      sends: "",
      buildings: () =>
        Promise.resolve([
          { id: "o:1", outline: box(51.00021, 13.00001), label: "1", levels: 2, attribution: osm }, // pii-check: ignore (synthetic)
          { id: "o:2", outline: box(51.001, 13.001), label: "3", attribution: osm },
        ]),
    };
    const broken: SiteSource = {
      ...official,
      id: "broken",
      buildings: () => Promise.reject(new Error("down")),
    };

    const lookup = await lookupBuildings(at, [world, official, broken]);
    expect(lookup.used).toEqual(["sachsen", "osm"]);
    expect(lookup.failed.map((f) => f.source)).toEqual(["broken"]);
    expect(lookup.buildings.map((b) => b.candidate.id)).toEqual(["s:1", "o:2"]);
    const best = lookup.buildings[0]?.candidate;
    expect(best).toMatchObject({ label: "1", levels: 2, height: 9.5, roof: "gabled" });
    const site = candidateToSite(best ?? { id: "", outline: [], attribution: osm });
    expect(site.sources.map((s) => s.source)).toEqual(["State survey", "OpenStreetMap"]);
    expect(site.levels).toBe(2);

    await expect(lookupBuildings(at, [broken])).rejects.toThrow("down");
  });
});
