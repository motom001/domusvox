import type { FetchLike } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { newOrleansPackage } from "./manifest.ts";
import { buildingsUrl, createNewOrleansSource, parseBuildings } from "./new-orleans.ts";

// A synthetic answer in the shape of the city's map server, around a fictional block.
const place = { lat: 29.95, lon: -90.07 }; // pii-check: ignore (synthetic)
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
      id: 7,
      geometry: { type: "Polygon", coordinates: [square(29.95, -90.07)] }, // pii-check: ignore (synthetic)
      properties: { StructureID: 4711, GEOPIN: 41000000 },
    },
    { type: "Feature", id: 8, geometry: { type: "Point", coordinates: [0, 0] }, properties: {} },
  ],
};

describe("New Orleans source", () => {
  it("reads the footprints", () => {
    const found = parseBuildings(answer);
    expect(found.map((b) => b.id)).toEqual(["new-orleans:4711"]);
    expect(found[0]?.outline).toHaveLength(4);
    expect(found[0]?.attribution.licence).toContain("Public domain");
  });

  it("asks only for standing buildings in a small box", () => {
    const url = new URL(buildingsUrl(place));
    expect(url.pathname).toMatch(/BuildingFootprints\/MapServer\/0\/query$/);
    expect(url.searchParams.get("where")).toBe("ActiveStatus=1");
    expect(url.searchParams.get("f")).toBe("geojson");
    expect(url.searchParams.get("outSR")).toBe("4326");
  });

  it("says so when the map server answers with an error", () => {
    expect(() => parseBuildings({ error: { code: 500, message: "Service not started" } })).toThrow(
      "Service not started",
    );
  });

  it("fetches buildings through the source", async () => {
    const fetch: FetchLike = () =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(answer),
        text: () => Promise.resolve(JSON.stringify(answer)),
      });
    const found = await createNewOrleansSource({ gapMs: 0 }).buildings?.(place, { fetch });
    expect(found).toHaveLength(1);
  });

  it("is offered only inside Orleans Parish and loads its source", async () => {
    expect(newOrleansPackage.regions).toEqual(["US-LA"]);
    expect(newOrleansPackage.bounds?.north).toBeGreaterThan(place.lat);
    expect((await newOrleansPackage.load()).id).toBe("new-orleans");
  });
});
