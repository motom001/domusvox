import type { FetchLike } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { nycPackage } from "./manifest.ts";
import { aerialUrl, buildingsUrl, createNycSource, parseBuildings } from "./nyc.ts";

// A synthetic answer in the shape of the footprints feature service, around a fictional block.
const place = { lat: 40.7, lon: -73.95 }; // pii-check: ignore (synthetic)
const square = (lat: number, lon: number, d = 0.0001) => [
  [lon, lat],
  [lon + d, lat],
  [lon + d, lat + d],
  [lon, lat + d],
  [lon, lat],
];
const answer = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      id: 1,
      geometry: { type: "Polygon", coordinates: [square(40.7, -73.95)] }, // pii-check: ignore (synthetic)
      properties: { BIN: 9000001, HEIGHT_ROOF: 32.8, CONSTRUCTION_YEAR: 1931 },
    },
    {
      type: "Feature",
      id: 2,
      geometry: {
        type: "MultiPolygon",
        coordinates: [[square(40.7002, -73.95, 0.00005)], [square(40.7003, -73.95)]], // pii-check: ignore (synthetic)
      },
      properties: { BIN: 9000002, HEIGHT_ROOF: 0 },
    },
    { type: "Feature", id: 3, geometry: null, properties: {} },
  ],
};

describe("New York City source", () => {
  it("reads footprints with their roof height in metres", () => {
    const [first, second, ...rest] = parseBuildings(answer);
    expect(rest).toEqual([]);
    expect(first?.id).toBe("nyc:9000001");
    expect(first?.outline).toHaveLength(4);
    expect(first?.outline[0]).toEqual({ lat: 40.7, lon: -73.95 }); // pii-check: ignore (synthetic)
    expect(first?.height).toBe(10);
    expect(first?.attribution.source).toBe("NYC Open Data");
    // A height of 0 means not measured.
    expect(second?.height).toBeUndefined();
    expect(second?.outline).toHaveLength(4);
  });

  it("says so when the service answers with an error", () => {
    expect(() => parseBuildings({ error: { code: 400, message: "Invalid query" } })).toThrow(
      "Invalid query",
    );
    expect(() => parseBuildings("nonsense")).toThrow();
  });

  it("asks for a small box only, in WGS 84, as GeoJSON", () => {
    const url = new URL(buildingsUrl(place, 60));
    expect(url.searchParams.get("f")).toBe("geojson");
    expect(url.searchParams.get("inSR")).toBe("4326");
    const [west, south, east, north] = (url.searchParams.get("geometry") ?? "")
      .split(",")
      .map(Number);
    expect((north ?? 0) - (south ?? 0)).toBeCloseTo(0.00108, 4);
    expect(west).toBeLessThan(place.lon);
    expect(east).toBeGreaterThan(place.lon);
  });

  it("asks the state's WMS for the aerial photo, latitude first", () => {
    const url = new URL(
      aerialUrl({ south: 40.7, west: -73.951, north: 40.701, east: -73.95 }, 800, 600), // pii-check: ignore (synthetic)
    );
    expect(url.searchParams.get("BBOX")).toBe("40.7000000,-73.9510000,40.7010000,-73.9500000"); // pii-check: ignore (synthetic)
    expect(url.searchParams.get("CRS")).toBe("EPSG:4326");
    expect(url.searchParams.get("LAYERS")).toBe("3,2,1,0");
  });

  it("fetches buildings through the source", async () => {
    const urls: string[] = [];
    const fetch: FetchLike = (url) => {
      urls.push(url);
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(answer),
        text: () => Promise.resolve(JSON.stringify(answer)),
      });
    };
    const source = createNycSource({ gapMs: 0 });
    const found = await source.buildings?.(place, { fetch });
    expect(found).toHaveLength(2);
    expect(urls[0]).toContain("BUILDING_view/FeatureServer/0/query");
  });

  it("is offered only inside the five boroughs and loads its source", async () => {
    expect(nycPackage.regions).toEqual(["US-NY"]);
    expect(nycPackage.bounds?.south).toBeLessThan(place.lat);
    const source = await nycPackage.load();
    expect(source.id).toBe("nyc");
  });
});
