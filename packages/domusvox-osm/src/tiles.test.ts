import type { FetchLike } from "@domusvox/core";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createOsmSource } from "./osm.ts";
import { buildingsInTile, tilesAround } from "./tiles.ts";
import { readVectorTile, tileAt, tilePoint } from "./vector-tile.ts";

// Synthetic tiles, written here, shaped like OpenMapTiles: a "building" layer of polygons.

function varint(n: number): number[] {
  const out: number[] = [];
  while (n >= 0x80) {
    out.push((n % 0x80) | 0x80);
    n = Math.floor(n / 0x80);
  }
  out.push(n);
  return out;
}
const zz = (n: number) => (n < 0 ? -2 * n - 1 : 2 * n);
const field = (no: number, bytes: number[]) => [
  ...varint(no * 8 + 2),
  ...varint(bytes.length),
  ...bytes,
];
const number = (no: number, n: number) => [...varint(no * 8), ...varint(n)];
const text = (s: string) => [...new TextEncoder().encode(s)];

/** A polygon feature with one ring, drawn as MoveTo, LineTo…, ClosePath. */
function polygon(id: number, ring: [number, number][]): number[] {
  const geometry: number[] = [];
  let [x, y] = [0, 0];
  ring.forEach(([px, py], i) => {
    if (i === 0) geometry.push(1 | (1 << 3));
    if (i === 1) geometry.push(2 | ((ring.length - 1) << 3));
    geometry.push(zz(px - x), zz(py - y));
    [x, y] = [px, py];
  });
  geometry.push(7 | (1 << 3));
  const packed = geometry.flatMap(varint);
  return [
    ...number(1, id),
    ...field(2, [0, 0].flatMap(varint)),
    ...number(3, 3),
    ...field(4, packed),
  ];
}

function tileBytes(features: number[][]): Uint8Array {
  const layer = [
    ...field(1, text("building")),
    ...features.flatMap((f) => field(2, f)),
    ...field(3, text("render_height")),
    ...field(4, [...varint(3 * 8 + 1), ...new Uint8Array(new Float64Array([9.5]).buffer)]),
    ...number(5, 4096),
    ...[...varint(15 * 8), 2],
  ];
  return new Uint8Array(field(3, layer));
}

// A clockwise square (y points down) in the middle of the tile, and one cut by its edge.
const house: [number, number][] = [
  [2000, 2000],
  [2100, 2000],
  [2100, 2080],
  [2000, 2080],
];
const cut: [number, number][] = [
  [4050, 100],
  [4150, 100],
  [4150, 180],
  [4050, 180],
];

describe("vector tile buildings (#324)", () => {
  const at = { lat: 51.0466, lon: 13.7424 }; // pii-check: ignore (synthetic)
  const tile = { z: 14, ...tileAt(at, 14) };

  it("reads layers, features and properties", () => {
    const [layer] = readVectorTile(tileBytes([polygon(7, house)]));
    expect(layer?.name).toBe("building");
    expect(layer?.extent).toBe(4096);
    expect(layer?.features[0]?.id).toBe(7);
    expect(layer?.features[0]?.properties).toEqual({ render_height: 9.5 });
    expect(layer?.features[0]?.rings[0]).toEqual(house);
  });

  it("turns tile points into positions, and the tile holds its own position", () => {
    const corner = tilePoint(tile, 4096, [0, 0]);
    const far = tilePoint(tile, 4096, [4096, 4096]);
    expect(corner.lat).toBeGreaterThan(at.lat);
    expect(far.lat).toBeLessThan(at.lat);
    expect(corner.lon).toBeLessThan(at.lon);
    expect(far.lon).toBeGreaterThan(at.lon);
  });

  it("keeps whole buildings and leaves out the ones cut by the tile edge", () => {
    const buildings = buildingsInTile(tileBytes([polygon(7, house), polygon(8, cut)]), tile);
    expect(buildings.map((b) => b.id)).toEqual(["osm:tile/7/0"]);
    expect(buildings[0]?.outline).toHaveLength(4);
    expect(buildings[0]?.attribution.text).toContain("OpenStreetMap");
  });

  it("refuses bytes that are no tile", () => {
    expect(() => buildingsInTile(new Uint8Array([0x0a, 0xff]), tile)).toThrow("not a vector tile");
  });

  it("fetches one tile in the middle of a tile, up to four at a corner", () => {
    const middle = tilePoint(tile, 4096, [2048, 2048]);
    expect(tilesAround(middle, 60)).toHaveLength(1);
    const corner = tilePoint(tile, 4096, [1, 1]);
    expect(tilesAround(corner, 60)).toHaveLength(4);
  });

  it("takes the buildings from map tiles when every Overpass server is busy, and says so", async () => {
    const middle = tilePoint(tile, 4096, [2050, 2040]);
    const urls: string[] = [];
    const fallbacks: unknown[] = [];
    const fetch: FetchLike = (url) => {
      urls.push(url);
      const answer = (body: unknown, bytes?: Uint8Array) =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(body),
          text: () => Promise.resolve(""),
          arrayBuffer: () => Promise.resolve((bytes ?? new Uint8Array()).slice().buffer),
        });
      if (url.includes("interpreter")) {
        return Promise.resolve({
          ok: false,
          status: 502,
          json: () => Promise.reject(new Error("html")),
          text: () => Promise.resolve(""),
        });
      }
      if (url.endsWith("/styles/test")) {
        return answer({
          sources: { omt: { type: "vector", url: "https://tiles.example/planet" } },
        });
      }
      if (url.endsWith("/planet")) {
        return answer({ tiles: ["https://tiles.example/planet/1/{z}/{x}/{y}.pbf"] });
      }
      return answer(undefined, tileBytes([polygon(7, house)]));
    };
    const osm = createOsmSource({
      gapMs: 0,
      retries: 0,
      overpassUrl: ["https://busy.example/api/interpreter"],
      tilesStyleUrl: "https://tiles.example/styles/test",
    });
    const options = { fetch, onFallback: (f: unknown) => fallbacks.push(f) };
    const buildings = await osm.buildings?.(middle, options);
    expect(buildings?.map((b) => b.id)).toEqual(["osm:tile/7/0"]);
    expect(await osm.roads?.(middle, options)).toEqual([]);
    expect(fallbacks).toEqual([
      { source: "osm", from: "busy.example", to: "tiles.example", reason: "busy", tiles: true },
    ]);
    expect(urls).toEqual([
      "https://busy.example/api/interpreter",
      "https://tiles.example/styles/test",
      "https://tiles.example/planet",
      `https://tiles.example/planet/1/14/${String(tile.x)}/${String(tile.y)}.pbf`,
    ]);
  });

  it("finds the fictional town hall in the tile fixture used by the e2e tests", () => {
    const bytes = new Uint8Array(
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed fixture in the repo
      readFileSync(new URL("./fixtures/tile-town-hall.pbf", import.meta.url)),
    );
    const buildings = buildingsInTile(bytes, tile);
    expect(buildings.map((b) => b.id)).toEqual(["osm:tile/101/0", "osm:tile/102/0"]);
    const [hall] = buildings;
    const lats = hall?.outline.map((p) => p.lat) ?? [];
    const lons = hall?.outline.map((p) => p.lon) ?? [];
    expect(Math.min(...lats)).toBeLessThan(at.lat);
    expect(Math.max(...lats)).toBeGreaterThan(at.lat);
    expect(Math.min(...lons)).toBeLessThan(at.lon);
    expect(Math.max(...lons)).toBeGreaterThan(at.lon);
  });
});
