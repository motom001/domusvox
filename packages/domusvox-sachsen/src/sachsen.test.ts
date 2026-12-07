import { readFileSync } from "node:fs";
import { candidateToSite, lookupBuildings, type FetchLike } from "@domusvox/core";
import { createOsmSource } from "@domusvox/osm";
import { describe, expect, it } from "vitest";
import {
  bbox,
  createSachsenSource,
  getFeatureUrl,
  parseBuildings,
  numberFromKey,
  parseNumberedParcels,
  parseParcels,
  parseRoadAreas,
} from "./sachsen.ts";

// Synthetic GML in the shape of a GeoSN ALKIS answer, around a fictional town hall.
// eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed fixture path in the repo
const gml = readFileSync(new URL("fixtures/alkis-town-hall.xml", import.meta.url), "utf8");
const townHall = { lat: 51.0466, lon: 13.7424 }; // pii-check: ignore (synthetic)
// eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed fixture path in the repo
const landUse = readFileSync(new URL("fixtures/alkis-road-areas.xml", import.meta.url), "utf8");

function fakeFetch(answer: (url: string) => { status?: number; body: string }) {
  const urls: string[] = [];
  const fetch: FetchLike = (url) => {
    urls.push(url);
    const { status = 200, body } = answer(url);
    return Promise.resolve({
      ok: status < 400,
      status,
      text: () => Promise.resolve(body),
      json: () => Promise.resolve(JSON.parse(body) as unknown),
    });
  };
  return { fetch, urls };
}

describe("Saxony source", () => {
  it("reads official building outlines and floors", () => {
    const buildings = parseBuildings(gml);
    expect(buildings.map((b) => b.id)).toEqual([
      "sachsen:DESNALK0000TEST1",
      "sachsen:DESNALK0000TEST2",
    ]);
    expect(buildings[0]?.levels).toBe(5);
    // The outer ring only, without the courtyard and without the closing point.
    expect(buildings[0]?.outline).toHaveLength(4);
    expect(buildings[0]?.outline[0]).toEqual({ lat: 51.04692, lon: 13.74178 });
    expect(buildings[1]?.levels).toBeUndefined();
  });

  it("finds the street side from official road areas, without OpenStreetMap", async () => {
    expect(parseRoadAreas(landUse)).toHaveLength(1);
    expect(parseRoadAreas(gml)).toEqual([]);
    const { fetch, urls } = fakeFetch((url) => ({
      body: url.includes("Nutzung") ? landUse : gml,
    }));
    const sachsen = createSachsenSource({ gapMs: 0 });
    const lookup = await lookupBuildings(
      { id: "a", label: "x", location: townHall, country: "DE", region: "DE-SN" },
      [sachsen],
      { fetch },
    );
    expect(urls.some((u) => u.includes("TYPENAMES=ave%3ANutzung"))).toBe(true);
    const site = candidateToSite(lookup.buildings[0]!.candidate, {
      neighbours: lookup.buildings.map((b) => b.candidate),
      roads: lookup.roads,
    });
    expect(site.facades?.filter((f) => f.kind === "street").map((f) => f.facing)).toEqual(["N"]);
  });

  it("reads parcels with their numbers, as the land register writes them", () => {
    expect(parseParcels(gml)).toHaveLength(2);
    expect(parseNumberedParcels(gml).map((p) => p.number)).toEqual(["123/4", "125"]);
  });

  it("reads the parcel number from the parcel identifier where it is not given apart", () => {
    expect(numberFromKey("141234001001230004__")).toBe("123/4");
    expect(numberFromKey("14123400100125______")).toBe("125");
    expect(numberFromKey(undefined)).toBeUndefined();
    expect(numberFromKey("1412")).toBeUndefined();
  });

  it("asks only for a small box around the position, in lat/lon order", () => {
    const box = bbox(townHall, 60).split(",");
    expect(Number(box[0])).toBeLessThan(townHall.lat);
    expect(Number(box[2])).toBeGreaterThan(townHall.lat);
    expect(Number(box[2]) - Number(box[0])).toBeCloseTo(120 / 111_320, 6);
    const url = new URL(getFeatureUrl("https://wfs.example/wfs", "ave:Flurstueck", townHall, 10));
    expect(url.searchParams.get("TYPENAMES")).toBe("ave:Flurstueck");
    expect(url.searchParams.get("SRSNAME")).toBe("urn:ogc:def:crs:EPSG::4258");
  });

  it("refuses WFS errors", () => {
    expect(() =>
      parseBuildings(
        "<ows:ExceptionReport><ows:ExceptionText>bad bbox</ows:ExceptionText></ows:ExceptionReport>",
      ),
    ).toThrow(/bad bbox/);
    expect(() => parseBuildings("<html>maintenance</html>")).toThrow(/feature collection/);
  });

  it("finds the parcel of the address", async () => {
    const { fetch } = fakeFetch(() => ({ body: gml }));
    const parcel = await createSachsenSource({ gapMs: 0 }).parcel?.(townHall, { fetch });
    expect(parcel).toHaveLength(4);
    const around = await createSachsenSource({ gapMs: 0 }).parcels?.(townHall, { fetch });
    expect(around?.[0]).toEqual(parcel);
    expect(around).toHaveLength(2);
    const far = { lat: townHall.lat + 0.01, lon: townHall.lon };
    expect(await createSachsenSource({ gapMs: 0 }).parcels?.(far, { fetch })).toEqual([]);
    // A crowded box without the parcel under the house: the small box finds it.
    const cut = gml.lastIndexOf("<wfs:member>", gml.indexOf("TEST3"));
    const only = gml.slice(0, cut) + gml.slice(gml.indexOf("</wfs:member>", cut) + 13);
    const asked: string[] = [];
    const { fetch: crowded } = fakeFetch((url) => {
      asked.push(url);
      return { body: asked.length === 1 ? only : gml };
    });
    const found = await createSachsenSource({ gapMs: 0 }).parcels?.(townHall, { fetch: crowded });
    expect(found?.[0]).toEqual(parcel);
    expect(found).toHaveLength(2);
    expect(asked).toHaveLength(2);
  });

  it("refines OpenStreetMap in Saxony and is not asked elsewhere", async () => {
    const overpass = JSON.stringify({
      elements: [
        {
          type: "way",
          id: 1,
          tags: { building: "yes", "addr:housenumber": "1", "roof:shape": "hipped" },
          geometry: [
            { lat: 51.0469, lon: 13.7418 },
            { lat: 51.0469, lon: 13.743 },
            { lat: 51.0463, lon: 13.743 },
            { lat: 51.0463, lon: 13.7418 },
          ],
        },
      ],
    });
    const { fetch, urls } = fakeFetch((url) => ({
      body: url.includes("geodienste") ? gml : overpass,
    }));
    const sources = [createOsmSource({ gapMs: 0 }), createSachsenSource({ gapMs: 0 })];
    const match = { id: "m", label: "", location: townHall, country: "DE" };

    const inSaxony = await lookupBuildings({ ...match, region: "DE-SN" }, sources, { fetch });
    expect(inSaxony.used).toEqual(["sachsen", "osm"]);
    const best = inSaxony.buildings[0]?.candidate;
    expect(best).toMatchObject({
      id: "sachsen:DESNALK0000TEST1",
      label: "1",
      levels: 5,
      roof: "hipped",
    });
    expect(best?.variants?.map((v) => v.id)).toEqual(["sachsen:DESNALK0000TEST1", "osm:way/1"]);
    const site = candidateToSite(best ?? parseBuildings(gml)[0]!);
    expect(site.sources.map((s) => s.source)).toEqual(["GeoSN", "OpenStreetMap"]);

    urls.length = 0;
    const inBavaria = await lookupBuildings({ ...match, region: "DE-BY" }, sources, { fetch });
    expect(inBavaria.used).toEqual(["osm"]);
    expect(urls.some((u) => u.includes("geodienste"))).toBe(false);
  });

  it("lets OpenStreetMap answer when the state service is down", async () => {
    const { fetch } = fakeFetch((url) =>
      url.includes("geodienste")
        ? { status: 503, body: "" }
        : { body: JSON.stringify({ elements: [] }) },
    );
    const lookup = await lookupBuildings(
      { id: "m", label: "", location: townHall, country: "DE", region: "DE-SN" },
      [createOsmSource({ gapMs: 0 }), createSachsenSource({ gapMs: 0 })],
      { fetch },
    );
    expect(lookup.used).toEqual(["osm"]);
    expect(lookup.failed[0]).toMatchObject({ source: "sachsen", error: { code: "unavailable" } });
  });

  it("builds the aerial photo request for a box, latitude first", () => {
    const source = createSachsenSource();
    const url = new URL(
      source.aerial?.url({ south: 51.04, west: 13.73, north: 51.05, east: 13.75 }, 800, 5000) ?? "",
    );
    expect(url.origin + url.pathname).toBe("https://geodienste.sachsen.de/wms_geosn_dop-rgb/guest");
    expect(url.searchParams.get("LAYERS")).toBe("sn_dop_020");
    expect(url.searchParams.get("CRS")).toBe("EPSG:4326");
    expect(url.searchParams.get("BBOX")).toBe("51.0400000,13.7300000,51.0500000,13.7500000"); // pii-check: ignore (synthetic)
    expect(url.searchParams.get("HEIGHT")).toBe("4096");
    expect(source.aerial?.attribution.text).toMatch(/Geodaten Sachsen/);
  });
});
