import { describe, expect, it } from "vitest";
import { HOUSE_SCHEMA, type House } from "./model.ts";
import {
  geoPointOf,
  compassOf,
  distanceToPolygon,
  estimateLevels,
  facades,
  fromLocalMetres,
  normalizeOutline,
  openRing,
  pointInPolygon,
  polygonArea,
  roundLocation,
  siteProblems,
  toLocalMetres,
  type GeoPoint,
  type Site,
} from "./site.ts";
import {
  buildingsOnParcels,
  candidateToSite,
  findParcels,
  groundAt,
  parcelsTouch,
  lookupBuildings,
  packagesFor,
  sourcesFor,
  type RegionPackage,
  type SiteSource,
} from "./site-source.ts";
import { parseHouse } from "./validate.ts";

// A 10 x 20 m rectangle, long sides facing east and west.
const rect = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 20 },
  { x: 0, y: 20 },
];

describe("site geometry", () => {
  it("turns metres back into positions", () => {
    const origin = { lat: 51.05, lon: 13.74 }; // pii-check: ignore (synthetic)
    const [p] = fromLocalMetres(toLocalMetres([{ lat: 51.0512, lon: 13.7377 }], origin), origin); // pii-check: ignore (synthetic)
    expect(p?.lat).toBeCloseTo(51.0512, 9);
    expect(p?.lon).toBeCloseTo(13.7377, 9);
  });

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

  it("offers the regional packages of the place, a city one only inside the city (#299)", () => {
    const pack = (
      id: string,
      regions: string[],
      bounds?: RegionPackage["bounds"],
    ): RegionPackage => ({
      id,
      name: id,
      regions,
      ...(bounds ? { bounds } : {}),
      adds: "data",
      sends: "nothing",
      licence: "test",
      load: () => Promise.resolve(source(id, regions)),
    });
    // A fictional city box. pii-check: ignore (synthetic)
    const city = pack("city", ["US-NY"], { south: 40, west: -75, north: 41, east: -73 });
    const catalogue = [
      pack("everywhere", ["*"]),
      pack("us", ["US"]),
      city,
      pack("sachsen", ["DE-SN"]),
    ];
    const ny = { country: "US", region: "US-NY" };
    expect(packagesFor(catalogue, ny, { lat: 40.5, lon: -74 }).map((p) => p.id)).toEqual([
      // pii-check: ignore (synthetic)
      "city",
      "us",
    ]);
    expect(packagesFor(catalogue, ny, { lat: 43, lon: -76 }).map((p) => p.id)).toEqual(["us"]); // pii-check: ignore (synthetic)
    expect(packagesFor(catalogue, ny).map((p) => p.id)).toEqual(["us"]);
    expect(packagesFor(catalogue, { country: "DE", region: "DE-SN" }).map((p) => p.id)).toEqual([
      "sachsen",
    ]);
    expect(packagesFor(catalogue, { country: "AT" })).toEqual([]);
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

describe("showing the first answers early", () => {
  const osm = { source: "OSM", licence: "ODbL-1.0", text: "© OpenStreetMap contributors" };
  const box = [
    { lat: 51.0001, lon: 13.0 },
    { lat: 51.0001, lon: 13.0002 },
    { lat: 51.0, lon: 13.0002 },
    { lat: 51.0, lon: 13.0 },
  ]; // pii-check: ignore (synthetic)
  const at = { id: "a", label: "x", location: { lat: 51.00005, lon: 13.0001 } }; // pii-check: ignore (synthetic)

  it("reports each source as it answers, the slow one last", async () => {
    let answerSlow: (value: never[]) => void = () => undefined;
    const fast: SiteSource = {
      id: "fast",
      name: "Fast",
      regions: ["*"],
      attribution: osm,
      sends: "",
      buildings: () => Promise.resolve([{ id: "f:1", outline: box, attribution: osm }]),
    };
    const slow: SiteSource = {
      ...fast,
      id: "slow",
      buildings: () =>
        new Promise((resolve) => {
          answerSlow = resolve;
        }),
      roads: () => Promise.reject(new Error("no roads")),
    };
    const updates: string[][] = [];
    const done = lookupBuildings(at, [slow, fast], {}, (partial) => {
      updates.push(partial.used.slice());
    });
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(updates).toEqual([["fast"]]);
    answerSlow([]);
    const lookup = await done;
    expect(lookup.used).toEqual(["slow", "fast"]);
    expect(updates.at(-1)).toEqual(["slow", "fast"]);
  });
});

describe("several buildings on one plot (#77)", () => {
  const osm = { source: "OSM", licence: "ODbL-1.0", text: "© OpenStreetMap contributors" };
  // About 14 x 11 m, and a 7 x 4 m garage 20 m east of it.
  const house = {
    id: "o:1",
    outline: [
      { lat: 51.0001, lon: 13.0 },
      { lat: 51.0001, lon: 13.0002 },
      { lat: 51.0, lon: 13.0002 },
      { lat: 51.0, lon: 13.0 },
    ], // pii-check: ignore (synthetic)
    levels: 2,
    attribution: osm,
  };
  const garage = {
    id: "o:2",
    outline: [
      { lat: 51.0001, lon: 13.0005 },
      { lat: 51.0001, lon: 13.0006 },
      { lat: 51.00006, lon: 13.0006 },
      { lat: 51.00006, lon: 13.0005 },
    ], // pii-check: ignore (synthetic)
    attribution: osm,
  };

  it("keeps the other buildings in the same metres, with their names", () => {
    const site = candidateToSite(house, {
      plot: [
        { candidate: garage, name: " Garage " },
        { candidate: house, name: "Ignored, it is the house" },
        { candidate: { ...garage, id: "o:3" }, name: "Gartenhäuschen" },
      ],
    });
    expect(siteProblems(site)).toEqual([]);
    expect(site.plot?.map((b) => [b.id, b.name])).toEqual([
      ["garage", "Garage"],
      ["gartenhauschen", "Gartenhäuschen"],
    ]);
    const xs = site.plot?.[0]?.outline.map((p) => p.x) ?? [];
    expect(Math.min(...xs)).toBeCloseTo(35, 0);
    expect(Math.min(...(site.plot?.[0]?.outline.map((p) => p.y) ?? []))).toBeCloseTo(0, 0);
  });

  it("takes the floors the person gave for a building on the plot", () => {
    const site = candidateToSite(house, {
      plot: [
        { candidate: { ...garage, levels: 3 }, name: "Garage", levels: 1 },
        { candidate: { ...garage, id: "o:3", levels: 2 }, name: "Barn" },
      ],
    });
    expect(site.plot?.map((b) => b.levels)).toEqual([1, 2]);
  });

  it("keeps an aerial photo of the whole plot with a margin, in the plan's metres (#552)", () => {
    const boxes: { south: number; west: number; north: number; east: number }[] = [];
    const site = candidateToSite(house, {
      plot: [{ candidate: garage, name: "Garage" }],
      aerial: {
        url: (box, w, h) => {
          boxes.push(box);
          return `https://example.org/photo?w=${String(w)}&h=${String(h)}`;
        },
        attribution: osm,
      },
    });
    expect(siteProblems(site)).toEqual([]);
    const aerial = site.aerial;
    expect(aerial?.box.minX).toBeCloseTo(-15, 1);
    expect(aerial?.box.minY).toBeCloseTo(-15, 1);
    // The garage lies about 35 m east of the house: it is on the picture too.
    expect(aerial?.box.maxX).toBeGreaterThan(35 + 15);
    // 20 cm per pixel.
    expect(aerial?.width).toBe(
      Math.round(((aerial?.box.maxX ?? 0) - (aerial?.box.minX ?? 0)) / 0.2),
    );
    // The box asked for starts at the house's north-west corner, less the margin.
    const [north] = fromLocalMetres([{ x: -15, y: -15 }], {
      lat: Math.max(...house.outline.map((p) => p.lat)),
      lon: Math.min(...house.outline.map((p) => p.lon)),
    });
    expect(boxes[0]?.north).toBeCloseTo(north?.lat ?? 0, 4);
    expect(boxes[0]?.west).toBeCloseTo(north?.lon ?? 0, 4);
    expect(siteProblems({ ...site, aerial: { ...aerial, url: "http://x" } })).toHaveLength(1);
  });

  it("gives every building its own id", () => {
    const site = candidateToSite(house, {
      plot: [
        { candidate: garage, name: "Garage" },
        { candidate: { ...garage, id: "o:3" }, name: "Garage" },
        { candidate: { ...garage, id: "o:4" }, name: "!!" },
      ],
    });
    expect(site.plot?.map((b) => b.id)).toEqual(["garage", "garage-3", "building"]);
  });

  it("refuses a building on the plot without a name", () => {
    const problems = siteProblems({
      outline: rect,
      sources: [],
      plot: [{ id: "garage", name: " ", outline: rect }],
    });
    expect(problems.join("\n")).toMatch(/plot\[0\] needs an id, a name/);
  });

  // A parcel around the house and the garage; a shed further east is outside.
  const parcel = [
    { lat: 51.00015, lon: 12.99995 },
    { lat: 51.00015, lon: 13.00065 },
    { lat: 50.99995, lon: 13.00065 },
    { lat: 50.99995, lon: 12.99995 },
  ]; // pii-check: ignore (synthetic)
  const shed = {
    ...garage,
    id: "o:9",
    outline: garage.outline.map((p) => ({ ...p, lon: p.lon + 0.0006 })),
  };

  // A second parcel right next to it in the east, with the shed on it; a third one apart.
  const next = parcel.map((p) => ({ ...p, lon: p.lon + 0.0007 }));
  const apart = parcel.map((p) => ({ ...p, lon: p.lon + 0.003 }));

  it("finds the buildings that stand on the parcels", () => {
    expect(buildingsOnParcels([house, garage, shed], [parcel])).toEqual(["o:1", "o:2"]);
    expect(buildingsOnParcels([house, garage, shed], [parcel, next])).toEqual([
      "o:1",
      "o:2",
      "o:9",
    ]);
    expect(buildingsOnParcels([house], [])).toEqual([]);
  });

  it("knows which parcels share a border", () => {
    expect(parcelsTouch(parcel, next)).toBe(true);
    expect(parcelsTouch(parcel, apart)).toBe(false);
  });

  it("keeps the parcels in the same metres as the house", () => {
    const site = candidateToSite(house, { parcels: [parcel, next] });
    expect(siteProblems(site)).toEqual([]);
    expect(site.parcels).toHaveLength(2);
    const xs = site.parcels?.[0]?.map((p) => p.x) ?? [];
    const ys = site.parcels?.[0]?.map((p) => p.y) ?? [];
    expect(Math.min(...xs)).toBeCloseTo(-3.5, 0);
    expect(Math.max(...xs)).toBeCloseTo(45.4, 0);
    expect(Math.min(...ys)).toBeCloseTo(-5.6, 0);
    expect(siteProblems({ outline: rect, sources: [], parcels: [rect.slice(0, 2)] })).toEqual([
      "building.site.parcels must be a list of outlines of at least three points",
    ]);
  });

  it("asks the parcels at the building, from the sources that cover the place", async () => {
    const asked: { lat: number; lon: number }[] = [];
    const base = { attribution: osm, sends: "" };
    const sources: SiteSource[] = [
      {
        ...base,
        id: "elsewhere",
        name: "x",
        regions: ["DE-BY"],
        parcels: () => Promise.resolve([parcel]),
      },
      {
        ...base,
        id: "broken",
        name: "b",
        regions: ["DE-SN"],
        parcels: () => Promise.reject(new Error("down")),
      },
      {
        ...base,
        id: "state",
        name: "s",
        regions: ["DE"],
        parcels: (at) => {
          asked.push(at);
          return Promise.resolve([parcel, next]);
        },
      },
      { ...base, id: "old", name: "o", regions: ["AT"], parcel: () => Promise.resolve(apart) },
    ];
    expect(await findParcels(house, { country: "DE", region: "DE-SN" }, sources)).toEqual({
      parcels: [parcel, next],
      failed: ["broken"],
    });
    expect(asked[0]?.lat).toBeCloseTo(51.00005, 6);
    expect(asked[0]?.lon).toBeCloseTo(13.0001, 6);
    expect(await findParcels(house, { country: "AT" }, sources)).toEqual({
      parcels: [apart],
      failed: [],
    });
    expect(await findParcels(house, { country: "FR" }, sources)).toEqual({
      parcels: [],
      failed: [],
    });
  });

  it("falls back to the parcel under the house when the parcels around fail", async () => {
    const base = { attribution: osm, sends: "", name: "s", regions: ["DE-SN"] };
    const both: SiteSource = {
      ...base,
      id: "state",
      parcels: () => Promise.reject(new Error("too much")),
      parcel: () => Promise.resolve(parcel),
    };
    expect(await findParcels(house, { region: "DE-SN" }, [both])).toEqual({
      parcels: [parcel],
      failed: [],
    });
    const down: SiteSource = {
      ...base,
      id: "state",
      parcels: () => Promise.reject(new Error("down")),
      parcel: () => Promise.reject(new Error("down")),
    };
    expect(await findParcels(house, { region: "DE-SN" }, [down])).toEqual({
      parcels: [],
      failed: ["state"],
    });
  });
});

describe("ground heights (#302)", () => {
  it("works out how high the ground lies and which way it falls", async () => {
    const asked: GeoPoint[] = [];
    // A synthetic slope: 1 m lower per 10 m towards the east.
    const origin = { lat: 40, lon: -100 }; // pii-check: ignore (synthetic)
    const ground: SiteSource = {
      id: "ground",
      name: "ground",
      regions: ["US"],
      attribution: { source: "test", licence: "test", text: "test" },
      sends: "nothing",
      groundHeight: (p) => {
        asked.push(p);
        const [local] = toLocalMetres([p], origin);
        return Promise.resolve(100 - (local?.x ?? 0) / 10);
      },
    };
    const found = await groundAt([ground], { country: "US" }, origin);
    expect(asked).toHaveLength(5);
    expect(found?.height).toBe(100);
    expect(found?.fall).toBe(3);
    expect(found?.across).toBe(30);
    expect(found?.towards).toBe(90);
    expect(await groundAt([ground], { country: "DE" }, origin)).toBeUndefined();
  });
});

describe("geoPointOf (#366)", () => {
  it("takes latitude and longitude from another system as numbers or text, and nothing else", () => {
    expect(geoPointOf(51.0466, 13.7424)).toEqual({ lat: 51.0466, lon: 13.7424 });
    expect(geoPointOf("51.0466", "13.7424")).toEqual({ lat: 51.0466, lon: 13.7424 });
    expect(geoPointOf(0, 0)).toBeUndefined();
    expect(geoPointOf(91, 10)).toBeUndefined();
    expect(geoPointOf(undefined, 10)).toBeUndefined();
    expect(geoPointOf("north", 10)).toBeUndefined();
  });
});
