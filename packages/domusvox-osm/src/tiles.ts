import {
  SiteSourceError,
  requestBytes,
  requestJson,
  type Attribution,
  type BuildingCandidate,
  type GeoPoint,
  type SourceOptions,
} from "@domusvox/core";
import { readVectorTile, ringArea, tileAt, tilePoint } from "./vector-tile.ts";

/**
 * Building outlines from vector map tiles (#324), for when every Overpass server
 * is busy. OpenFreeMap serves OpenStreetMap data in the OpenMapTiles schema from
 * a CDN, without key or request limit; its building layer holds each building at
 * zoom 14. Only the tiles around the position are fetched.
 */
export const OPENFREEMAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

export const TILES_ATTRIBUTION: Attribution = {
  source: "OpenFreeMap",
  licence: "ODbL-1.0",
  text: "© OpenMapTiles, data © OpenStreetMap contributors",
  url: "https://www.openstreetmap.org/copyright",
};

const ZOOM = 14;

/** The tile address of the style's vector source, found once per style. */
const templates = new Map<string, Promise<string>>();

/** Finds the tile URL template: style → its vector source's TileJSON → tiles. */
export function tileTemplate(styleUrl: string, options: SourceOptions = {}): Promise<string> {
  let template = templates.get(styleUrl);
  if (!template) {
    template = findTemplate(styleUrl, options);
    templates.set(styleUrl, template);
    template.catch(() => templates.delete(styleUrl));
  }
  return template;
}

async function findTemplate(styleUrl: string, options: SourceOptions): Promise<string> {
  const style = await requestJson("osm", styleUrl, {}, { ...options, gapMs: 0 });
  const sources = isObject(style) && isObject(style.sources) ? style.sources : {};
  const vector = Object.values(sources).find(
    (source) => isObject(source) && source.type === "vector",
  );
  if (!isObject(vector)) throw new SiteSourceError("bad-response", "osm", "no vector source");
  let tiles = vector.tiles;
  if (!Array.isArray(tiles) && typeof vector.url === "string" && isHttps(vector.url)) {
    const tileJson = await requestJson("osm", vector.url, {}, { ...options, gapMs: 0 });
    tiles = isObject(tileJson) ? tileJson.tiles : undefined;
  }
  const template: unknown = Array.isArray(tiles) ? tiles[0] : undefined;
  if (typeof template !== "string" || !isHttps(template) || !template.includes("{z}")) {
    throw new SiteSourceError("bad-response", "osm", "no tile address");
  }
  return template;
}

/** The buildings in the tiles around a position, from the given map style's tiles. */
export async function tileBuildings(
  styleUrl: string,
  location: GeoPoint,
  radius: number,
  options: SourceOptions = {},
): Promise<BuildingCandidate[]> {
  const template = await tileTemplate(styleUrl, options);
  const found = new Map<string, BuildingCandidate>();
  for (const tile of tilesAround(location, radius)) {
    const url = template
      .replace("{z}", String(tile.z))
      .replace("{x}", String(tile.x))
      .replace("{y}", String(tile.y));
    const bytes = await unzip(await requestBytes("osm", url, {}, { ...options, gapMs: 0 }));
    for (const building of buildingsInTile(bytes, tile)) found.set(building.id, building);
  }
  return [...found.values()].filter((building) => near(building.outline, location, radius));
}

/** The tiles at zoom 14 that the square around the position touches (one to four). */
export function tilesAround(
  location: GeoPoint,
  radius: number,
): { z: number; x: number; y: number }[] {
  const dLat = radius / 111_320;
  const dLon = radius / (111_320 * Math.cos((location.lat * Math.PI) / 180));
  const tiles = new Map<string, { z: number; x: number; y: number }>();
  for (const lat of [location.lat - dLat, location.lat + dLat]) {
    for (const lon of [location.lon - dLon, location.lon + dLon]) {
      const { x, y } = tileAt({ lat, lon }, ZOOM);
      tiles.set(`${String(x)}/${String(y)}`, { z: ZOOM, x, y });
    }
  }
  return [...tiles.values()];
}

/**
 * The buildings of one tile. A building cut by the tile edge is left out, rather
 * than shown in part: its outline would be wrong.
 */
export function buildingsInTile(
  bytes: Uint8Array,
  tile: { z: number; x: number; y: number },
): BuildingCandidate[] {
  let layers;
  try {
    layers = readVectorTile(bytes);
  } catch {
    throw new SiteSourceError("bad-response", "osm", "not a vector tile");
  }
  const layer = layers.find((l) => l.name === "building");
  if (!layer) return [];
  const candidates: BuildingCandidate[] = [];
  layer.features.forEach((feature, index) => {
    if (feature.type !== 3) return;
    for (const [part, ring] of feature.rings.entries()) {
      if (ring.length < 3 || ringArea(ring) <= 0) continue; // holes and slivers
      const cut = ring.some(([x, y]) => x < 0 || y < 0 || x > layer.extent || y > layer.extent);
      if (cut) continue;
      const outline = ring.map((point) => round(tilePoint(tile, layer.extent, point)));
      // A ring may repeat its first point at the end.
      const first = outline[0];
      const last = outline[outline.length - 1];
      if (first && last && outline.length > 3 && first.lat === last.lat && first.lon === last.lon) {
        outline.pop();
      }
      const key =
        feature.id !== undefined
          ? `${String(feature.id)}/${String(part)}`
          : `${String(tile.x)}/${String(tile.y)}/${String(index)}/${String(part)}`;
      candidates.push({ id: `osm:tile/${key}`, outline, attribution: TILES_ATTRIBUTION });
    }
  });
  return candidates;
}

function round(point: GeoPoint): GeoPoint {
  return { lat: Math.round(point.lat * 1e7) / 1e7, lon: Math.round(point.lon * 1e7) / 1e7 };
}

function near(outline: readonly GeoPoint[], location: GeoPoint, radius: number): boolean {
  const dLat = radius / 111_320;
  const dLon = radius / (111_320 * Math.cos((location.lat * Math.PI) / 180));
  return outline.some(
    (p) => Math.abs(p.lat - location.lat) <= dLat && Math.abs(p.lon - location.lon) <= dLon,
  );
}

/** Tiles normally arrive unpacked by the browser; unpack them if not. */
async function unzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const Stream = (globalThis as { DecompressionStream?: new (format: string) => unknown })
    .DecompressionStream;
  if (!Stream) throw new SiteSourceError("bad-response", "osm", "packed tile");
  const body = new Blob([bytes as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new Stream("gzip") as TransformStream<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(body).arrayBuffer());
}

function isHttps(url: string): boolean {
  return /^https:\/\/[^/?#@]+\//i.test(url);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
