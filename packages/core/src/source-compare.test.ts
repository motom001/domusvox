import { describe, expect, it } from "vitest";
import {
  compareSources,
  mergeCandidates,
  sourceDeviations,
  withOutlineFrom,
  type BuildingCandidate,
} from "./index.ts";

// Synthetic: a building about 14 x 11 m, as the land register and the map draw it.
const official: BuildingCandidate = {
  id: "geosn:1",
  outline: [
    { lat: 51.0001, lon: 13.0 },
    { lat: 51.0001, lon: 13.0002 },
    { lat: 51.0, lon: 13.0002 },
    { lat: 51.0, lon: 13.0 },
  ], // pii-check: ignore (synthetic)
  levels: 3,
  attribution: { source: "GeoSN", licence: "dl-de/by-2-0", text: "© GeoSN" },
};
// The map's outline is about 2 m shorter on the east side and has the roof.
const map: BuildingCandidate = {
  id: "osm:way/1",
  outline: [
    { lat: 51.0001, lon: 13.0 },
    { lat: 51.0001, lon: 13.0002 },
    { lat: 51.00002, lon: 13.0002 },
    { lat: 51.00002, lon: 13.00018 },
    { lat: 51.0, lon: 13.00018 },
    { lat: 51.0, lon: 13.0 },
  ], // pii-check: ignore (synthetic)
  label: "1",
  roof: "gabled",
  attribution: { source: "OSM", licence: "ODbL-1.0", text: "© OpenStreetMap contributors" },
};

describe("the house from every source (#59)", () => {
  const [merged] = mergeCandidates([[official], [map]]);
  if (!merged) throw new Error("not merged");

  it("keeps each source's version with its own numbers", () => {
    const versions = compareSources(merged);
    expect(versions.map((v) => v.source)).toEqual(["GeoSN", "OSM"]);
    const [geosn, osm] = versions;
    expect(geosn?.levels).toBe(3);
    expect(geosn?.shift).toBe(0);
    expect(osm?.roof).toBe("gabled");
    expect(osm?.area).toBeLessThan(geosn?.area ?? 0);
    expect(osm?.shift).toBeGreaterThan(0);
  });

  it("names the sides where the sources differ", () => {
    const deviations = sourceDeviations(compareSources(merged));
    expect(deviations.length).toBeGreaterThan(0);
    expect(deviations.every((d) => d.source === "OSM" && d.against === "GeoSN")).toBe(true);
    expect(deviations.some((d) => d.facing === "S" && d.difference < -1)).toBe(true);
    // Within the tolerance nothing is reported.
    expect(sourceDeviations(compareSources(merged), 100)).toEqual([]);
  });

  it("has nothing to compare with one source", () => {
    expect(compareSources(official)).toEqual([]);
  });

  it("takes the outline from the chosen source and keeps the rest", () => {
    const fromMap = withOutlineFrom(merged, "OSM");
    expect(fromMap.outline).toBe(map.outline);
    expect(fromMap.attribution.source).toBe("OSM");
    expect(fromMap.also?.map((a) => a.source)).toEqual(["GeoSN"]);
    expect(fromMap.levels).toBe(3);
    expect(fromMap.roof).toBe("gabled");
    expect(withOutlineFrom(merged, "GeoSN")).toBe(merged);
    expect(withOutlineFrom(merged, "Unknown")).toBe(merged);
  });
});
