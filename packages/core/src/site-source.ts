/**
 * Site sources: packages that find an address and the building there in
 * public data (OpenStreetMap worldwide, official data per federal state).
 *
 * Each source names the regions it covers. The address search tells which
 * region the house is in, and only the sources for that region are asked,
 * so nobody has to know which state's data portal to pick.
 */

import type { LocalizedName, Point } from "./model.ts";
import { describeFacades } from "./facade.ts";
import {
  distanceToPolygon,
  fromLocalMetres,
  estimateLevels,
  normalizeOutline,
  pointInPolygon,
  polygonArea,
  roundLocation,
  toLocalMetres,
  type Attribution,
  type GeoPoint,
  type Site,
  type SiteAerial,
} from "./site.ts";

export interface AddressMatch {
  /** Stable id within the source, e.g. "osm:way/123". */
  readonly id: string;
  /** The address as the source writes it, for the person to recognise. Never stored. */
  readonly label: string;
  readonly location: GeoPoint;
  /** ISO 3166-1 country code in upper case, e.g. "DE". */
  readonly country?: string;
  /** ISO 3166-2 code of the state, e.g. "DE-SN" for Saxony. */
  readonly region?: string;
}

export interface BuildingCandidate {
  /** Stable id within the source, e.g. "osm:way/123". */
  readonly id: string;
  /** The outer ring of the building, not closed (first point not repeated). */
  readonly outline: readonly GeoPoint[];
  /** Short public label such as a house number, to tell neighbouring buildings apart. */
  readonly label?: string;
  readonly height?: number;
  readonly levels?: number;
  readonly roof?: string;
  readonly attribution: Attribution;
  /** Further sources that added details to this building. */
  readonly also?: readonly Attribution[];
  /** Every source's own version of this building, to compare them (#59). */
  readonly variants?: readonly BuildingCandidate[];
}

/** The part of fetch that sources use, so the core needs no browser types. */
export type FetchLike = (
  url: string,
  init?: {
    readonly method?: string;
    readonly headers?: Record<string, string>;
    readonly body?: string;
    readonly signal?: unknown;
  },
) => Promise<{
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
  /** The raw bytes, e.g. of a map tile; fetch has it, simple fakes may not. */
  arrayBuffer?(): Promise<ArrayBuffer>;
}>;

export interface SourceOptions {
  /** fetch to use; tests pass a fake one. Defaults to the global fetch. */
  readonly fetch?: FetchLike;
  /** An AbortSignal to cancel the request. */
  readonly signal?: unknown;
  /** Preferred language for labels, e.g. "de". */
  readonly language?: string;
  /**
   * Called when a source is busy and will ask again after a pause, so the
   * person can be told how long (#312).
   */
  readonly onRetry?: (retry: {
    readonly source: string;
    readonly waitMs: number;
    readonly code: SiteSourceErrorCode;
  }) => void;
  /**
   * Called when a source turns to another server of the same service, e.g. a
   * mirror, because one is busy or slow, so the person can be told (#312).
   */
  readonly onFallback?: (fallback: {
    readonly source: string;
    /** Host name of the server given up on, e.g. "overpass-api.de". */
    readonly from: string;
    /** Host name of the server asked now. */
    readonly to: string;
    /** Why: it answered with an error ("busy", …), or "slow" when it took too long. */
    readonly reason: SiteSourceErrorCode | "slow";
    /** True when it turns to map tiles with the same data instead of a mirror (#324). */
    readonly tiles?: boolean;
  }) => void;
}

export interface SiteSource {
  /** Package id, e.g. "osm" or "sachsen". */
  readonly id: string;
  readonly name: LocalizedName;
  /**
   * Regions covered: "*" for the whole world, a country ("DE") or a state ("DE-SN").
   * More specific sources are asked first and win where they overlap.
   */
  readonly regions: readonly string[];
  readonly attribution: Attribution;
  /** What this source receives, told to the person before the first request. */
  readonly sends: LocalizedName;
  searchAddress?(query: string, options?: SourceOptions): Promise<AddressMatch[]>;
  /** The address at a position, e.g. the device's own position, to know its region. */
  reverse?(location: GeoPoint, options?: SourceOptions): Promise<AddressMatch | undefined>;
  buildings?(location: GeoPoint, options?: SourceOptions): Promise<BuildingCandidate[]>;
  /** Roads around a location as lines, to find the street side of the house. */
  roads?(location: GeoPoint, options?: SourceOptions): Promise<GeoPoint[][]>;
  /** The outline of the parcel at a location, if the source knows it. */
  parcel?(location: GeoPoint, options?: SourceOptions): Promise<GeoPoint[] | undefined>;
  /**
   * The parcels around a location, the one at the location first, so that
   * neighbouring parcels of the same owner can be added (#77). Empty if the
   * source knows no parcel at the location.
   */
  parcels?(location: GeoPoint, options?: SourceOptions): Promise<GeoPoint[][]>;
  /** An aerial photo of the region, drawn behind the buildings (#265). */
  readonly aerial?: AerialSource;
  /** The same parcels with their numbers from the land register (e.g. "123/4"), if known. */
  numberedParcels?(location: GeoPoint, options?: SourceOptions): Promise<NumberedParcel[]>;
  /** The height of the ground at a point, in metres above sea level, if known (#302). */
  groundHeight?(location: GeoPoint, options?: SourceOptions): Promise<number | undefined>;
}

/** The ground at the house (#302): how high it lies and which way it falls. */
export interface Ground {
  /** Height of the ground at the middle of the house, in metres above sea level. */
  readonly height: number;
  /** How many metres the ground falls over the distance measured, rounded to 0.1 m. */
  readonly fall: number;
  /** Over how many metres the fall was measured. */
  readonly across: number;
  /** The direction the ground falls towards, in degrees: 0 north, 90 east. */
  readonly towards: number;
  readonly attribution: Attribution;
}

/**
 * Asks the first source that knows ground heights for the middle of the house
 * and four points around it (north, east, south, west at `reach` metres), and
 * works out the slope. Undefined if no source knows, or the middle is unknown.
 */
export async function groundAt(
  sources: readonly SiteSource[],
  place: { readonly country?: string; readonly region?: string },
  location: GeoPoint,
  options: SourceOptions = {},
  reach = 15,
): Promise<Ground | undefined> {
  const source = sourcesFor(sources, place).find((s) => s.groundHeight !== undefined);
  if (!source?.groundHeight) return undefined;
  const ask = source.groundHeight.bind(source);
  // x east, y south (as in toLocalMetres).
  const around = fromLocalMetres(
    [
      { x: 0, y: 0 },
      { x: 0, y: -reach },
      { x: reach, y: 0 },
      { x: 0, y: reach },
      { x: -reach, y: 0 },
    ],
    location,
  );
  const heights: (number | undefined)[] = [];
  // One after another: the services ask to be asked politely.
  for (const point of around) heights.push(await ask(point, options));
  const [middle, north, east, south, west] = heights;
  if (middle === undefined) return undefined;
  // Rise per metre towards east and towards north.
  const slopeEast = east !== undefined && west !== undefined ? (east - west) / (2 * reach) : 0;
  const slopeNorth = north !== undefined && south !== undefined ? (north - south) / (2 * reach) : 0;
  const across = 2 * reach;
  const fall = Math.round(Math.hypot(slopeEast, slopeNorth) * across * 10) / 10;
  // The ground falls against the rise.
  const towards = ((Math.atan2(-slopeEast, -slopeNorth) * 180) / Math.PI + 360) % 360;
  return {
    height: Math.round(middle * 10) / 10,
    fall,
    across,
    towards: Math.round(towards),
    attribution: source.attribution,
  };
}

/** A box of positions: south-west and north-east corners. */
export interface GeoBox {
  readonly south: number;
  readonly west: number;
  readonly north: number;
  readonly east: number;
}

/**
 * Aerial photos from an open map service (#265). The browser loads the
 * picture itself, like a map tile: only the box around the house is sent.
 */
export interface AerialSource {
  /** The address of one picture of the box, north up, in the given size in pixels. */
  url(box: GeoBox, width: number, height: number): string;
  readonly attribution: Attribution;
  /** How old the photos may be, to say so next to them. */
  readonly age?: LocalizedName;
}

/** A parcel and its number in the land register, e.g. "123/4". */
export interface NumberedParcel {
  readonly ring: GeoPoint[];
  readonly number?: string;
}

/** How specific a region code is for a place: 2 state, 1 country, 0 world, -1 not covered. */
function coverage(code: string, country?: string, region?: string): number {
  const c = code.toUpperCase();
  if (c === region?.toUpperCase()) return 2;
  if (c === country?.toUpperCase()) return 1;
  if (c === "*") return 0;
  return -1;
}

/** The sources that cover a place, most specific first (state, then country, then world). */
export function sourcesFor(
  sources: readonly SiteSource[],
  place: { readonly country?: string; readonly region?: string },
): SiteSource[] {
  return sources
    .map((source) => ({
      source,
      score: Math.max(...source.regions.map((r) => coverage(r, place.country, place.region))),
    }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.source);
}

/**
 * A regional data package that is not built in (#299): official data of one
 * state or city. The address search tells the region; the assistant then
 * offers the package, and loads it only when the person says yes.
 */
export interface RegionPackage {
  /** The id of the source it brings, e.g. "sachsen". */
  readonly id: string;
  readonly name: LocalizedName;
  /** States ("DE-SN") or countries ("US") it covers; never the whole world. */
  readonly regions: readonly string[];
  /** A smaller area within those regions, e.g. one city. */
  readonly bounds?: GeoBox;
  /** What it adds, in a few words, e.g. "official building outlines, parcels". */
  readonly adds: LocalizedName;
  /** What it receives once loaded, told before the person says yes. */
  readonly sends: LocalizedName;
  /** The licence of the data, e.g. "Data licence Germany, attribution, 2.0". */
  readonly licence: LocalizedName;
  /** Loads the package's code and gives its source. */
  load(): Promise<SiteSource>;
}

/**
 * The outline of a building from a GeoJSON geometry in WGS 84, as open data
 * services give it: the outer ring of a polygon, or of the largest part of a
 * multipolygon, without the repeated last point. Empty if there is none.
 */
export function geoJsonOutline(geometry: unknown): GeoPoint[] {
  if (typeof geometry !== "object" || geometry === null) return [];
  const { type, coordinates } = geometry as { type?: unknown; coordinates?: unknown };
  if (!Array.isArray(coordinates)) return [];
  const toPoints = (ring: unknown): GeoPoint[] =>
    Array.isArray(ring)
      ? ring.flatMap((p: unknown) => {
          if (!Array.isArray(p)) return [];
          const [lon, lat] = p as unknown[];
          return typeof lon === "number" && typeof lat === "number" ? [{ lat, lon }] : [];
        })
      : [];
  let points: GeoPoint[] = [];
  if (type === "Polygon") points = toPoints(coordinates[0]);
  if (type === "MultiPolygon") {
    points =
      coordinates
        .map((polygon: unknown) => toPoints(Array.isArray(polygon) ? polygon[0] : undefined))
        .sort((a, b) => b.length - a.length)[0] ?? [];
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (first && last && points.length > 1 && first.lat === last.lat && first.lon === last.lon) {
    points = points.slice(0, -1);
  }
  return points;
}

/** A query of an ArcGIS feature layer for the features in a box around a location, as GeoJSON in WGS 84. */
export function featureQueryUrl(
  layer: string,
  location: GeoPoint,
  radius: number,
  outFields: readonly string[],
  where = "1=1",
): string {
  const dLat = radius / 111_320;
  const dLon = radius / (111_320 * Math.cos((location.lat * Math.PI) / 180));
  const f = (n: number) => n.toFixed(6);
  const params: Record<string, string> = {
    where,
    geometry: [
      f(location.lon - dLon),
      f(location.lat - dLat),
      f(location.lon + dLon),
      f(location.lat + dLat),
    ].join(","),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: outFields.join(","),
    outSR: "4326",
    f: "geojson",
  };
  // Written out by hand: the core has no URLSearchParams (no DOM or Node types).
  const query = Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");
  return `${layer}/query?${query}`;
}

/** The features of a GeoJSON answer; an error answer of the service becomes a SiteSourceError. */
export function geoJsonFeatures(
  source: string,
  data: unknown,
): { geometry?: unknown; properties?: Record<string, unknown> | null; id?: unknown }[] {
  if (typeof data !== "object" || data === null) {
    throw new SiteSourceError("bad-response", source, "not a feature collection");
  }
  const { features, error } = data as { features?: unknown; error?: { message?: unknown } };
  if (error) {
    throw new SiteSourceError(
      "unavailable",
      source,
      typeof error.message === "string" ? error.message : "error",
    );
  }
  if (!Array.isArray(features)) {
    throw new SiteSourceError("bad-response", source, "not a feature collection");
  }
  return features.filter((f): f is Record<string, unknown> => typeof f === "object" && f !== null);
}

/** True when a position lies in a box. */
export function inBox(location: GeoPoint, box: GeoBox): boolean {
  return (
    location.lat >= box.south &&
    location.lat <= box.north &&
    location.lon >= box.west &&
    location.lon <= box.east
  );
}

/**
 * The regional packages for a place, most specific first. A package with
 * bounds is offered only when the position is known and lies inside them.
 */
export function packagesFor(
  catalogue: readonly RegionPackage[],
  place: { readonly country?: string; readonly region?: string },
  location?: GeoPoint,
): RegionPackage[] {
  return catalogue
    .map((pack) => ({
      pack,
      score: Math.max(-1, ...pack.regions.map((r) => coverage(r, place.country, place.region))),
    }))
    .filter(
      ({ pack, score }) =>
        score >= 1 &&
        (pack.bounds === undefined || (location !== undefined && inBox(location, pack.bounds))),
    )
    .sort((a, b) => b.score - a.score)
    .map(({ pack }) => pack);
}

export type SiteSourceErrorCode = "network" | "busy" | "unavailable" | "bad-response";

/** A source could not answer. The code picks a plain message for the person. */
export class SiteSourceError extends Error {
  constructor(
    readonly code: SiteSourceErrorCode,
    readonly source: string,
    message: string,
  ) {
    super(`${source}: ${message}`);
    this.name = "SiteSourceError";
  }
}

const lastRequest = new Map<string, number>();

// The core has no browser or Node.js types; both provide these.
declare const setTimeout: (callback: () => void, ms: number) => unknown;

type RequestOptions = SourceOptions & { readonly gapMs?: number; readonly now?: () => number };

/** Sends one request and reads the answer as JSON (see requestText). */
export async function requestJson(
  source: string,
  url: string,
  init: Parameters<FetchLike>[1],
  options: RequestOptions = {},
): Promise<unknown> {
  const response = await send(source, url, init, options);
  try {
    return await response.json();
  } catch {
    throw new SiteSourceError("bad-response", source, "not JSON");
  }
}

/** Sends one request and reads the answer as text, e.g. GML from a WFS. */
export async function requestText(
  source: string,
  url: string,
  init: Parameters<FetchLike>[1],
  options: RequestOptions = {},
): Promise<string> {
  const response = await send(source, url, init, options);
  try {
    return await response.text();
  } catch {
    throw new SiteSourceError("bad-response", source, "unreadable answer");
  }
}

/** Sends one request and reads the answer as bytes, e.g. a vector map tile (#324). */
export async function requestBytes(
  source: string,
  url: string,
  init: Parameters<FetchLike>[1],
  options: RequestOptions = {},
): Promise<Uint8Array> {
  const response = await send(source, url, init, options);
  try {
    if (!response.arrayBuffer) throw new Error("no bytes");
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    throw new SiteSourceError("bad-response", source, "unreadable answer");
  }
}

/**
 * Sends one request, waiting so that requests to the same
 * host keep the given gap (public services ask for at most one per second).
 */
async function send(
  source: string,
  url: string,
  init: Parameters<FetchLike>[1],
  options: RequestOptions,
): Promise<Awaited<ReturnType<FetchLike>>> {
  const doFetch = options.fetch ?? (globalThis as unknown as { fetch?: FetchLike }).fetch;
  if (!doFetch) throw new SiteSourceError("network", source, "no fetch available");
  const host = /^[a-z]+:\/\/([^/?#]+)/i.exec(url)?.[1] ?? url;
  const gap = options.gapMs ?? 1000;
  const now = options.now ?? Date.now;
  const wait = (lastRequest.get(host) ?? -Infinity) + gap - now();
  lastRequest.set(host, Math.max(now(), now() + wait));
  if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));

  let response: Awaited<ReturnType<FetchLike>>;
  try {
    response = await doFetch(url, { ...init, signal: options.signal });
  } catch (error) {
    if ((error as { name?: string } | undefined)?.name === "AbortError") throw error;
    throw new SiteSourceError("network", source, String(error));
  }
  // 502 is how public Overpass servers say they are at capacity.
  if (response.status === 429 || response.status === 502 || response.status === 504) {
    throw new SiteSourceError("busy", source, `HTTP ${String(response.status)}`);
  }
  if (!response.ok) {
    throw new SiteSourceError("unavailable", source, `HTTP ${String(response.status)}`);
  }
  return response;
}

/** The middle of an outline (average of its corners), enough to tell buildings apart. */
function centre(outline: readonly GeoPoint[]): GeoPoint {
  const n = Math.max(outline.length, 1);
  return {
    lat: outline.reduce((sum, p) => sum + p.lat, 0) / n,
    lon: outline.reduce((sum, p) => sum + p.lon, 0) / n,
  };
}

/** True if two outlines are the same building (the centre of one lies in the other). */
function sameBuilding(a: BuildingCandidate, b: BuildingCandidate): boolean {
  const origin = centre(a.outline);
  const outlineA = toLocalMetres(a.outline, origin);
  const outlineB = toLocalMetres(b.outline, origin);
  const [centreB] = toLocalMetres([centre(b.outline)], origin);
  return (
    pointInPolygon({ x: 0, y: 0 }, outlineB) ||
    (centreB !== undefined && pointInPolygon(centreB, outlineA))
  );
}

/**
 * Combines the buildings of several sources, most specific first: an official
 * outline wins over the OpenStreetMap one of the same building, and fills in
 * what it lacks (house number, height, floors, roof) from the others.
 */
export function mergeCandidates(
  lists: readonly (readonly BuildingCandidate[])[],
): BuildingCandidate[] {
  const merged: BuildingCandidate[] = [];
  for (const list of lists) {
    for (const candidate of list) {
      const index = merged.findIndex((m) => sameBuilding(m, candidate));
      const existing = merged[index];
      if (!existing) {
        merged.push(candidate);
        continue;
      }
      const label = existing.label ?? candidate.label;
      const height = existing.height ?? candidate.height;
      const levels = existing.levels ?? candidate.levels;
      const roof = existing.roof ?? candidate.roof;
      merged[index] = {
        id: existing.id,
        outline: existing.outline,
        attribution: existing.attribution,
        also: [...(existing.also ?? []), candidate.attribution],
        variants: [...(existing.variants ?? [existing]), candidate],
        ...(label !== undefined ? { label } : {}),
        ...(height !== undefined ? { height } : {}),
        ...(levels !== undefined ? { levels } : {}),
        ...(roof !== undefined ? { roof } : {}),
      };
    }
  }
  return merged;
}

export interface RankedBuilding {
  readonly candidate: BuildingCandidate;
  /** Distance from the address to the building in metres, 0 if the address lies inside. */
  readonly distance: number;
  /** Footprint in square metres. */
  readonly area: number;
}

/** Buildings ordered by how close they are to the address; the first is the best guess. */
export function rankBuildings(
  candidates: readonly BuildingCandidate[],
  location: GeoPoint,
): RankedBuilding[] {
  return candidates
    .map((candidate) => {
      const outline = toLocalMetres(candidate.outline, location);
      return {
        candidate,
        distance: Math.round(distanceToPolygon({ x: 0, y: 0 }, outline) * 10) / 10,
        area: Math.round(polygonArea(outline)),
      };
    })
    .sort((a, b) => a.distance - b.distance || b.area - a.area);
}

/** What is around a building, to tell its street side and shared walls. */
export interface Surroundings {
  /** Other buildings nearby. */
  readonly neighbours?: readonly BuildingCandidate[];
  /** Roads nearby as lines of positions. */
  readonly roads?: readonly (readonly GeoPoint[])[];
  /** Further buildings on the same plot, with the names the person gave them (#77). */
  readonly plot?: readonly {
    readonly candidate: BuildingCandidate;
    readonly name: string;
    /** Floors above ground as the person gave them; otherwise estimated from the map. */
    readonly levels?: number;
  }[];
  /** The parcels the house and its plot stand on, from the land register (#77). */
  readonly parcels?: readonly (readonly GeoPoint[])[];
  /** The region's aerial photos, to keep a picture of the plot for the plan (#552). */
  readonly aerial?: AerialSource | undefined;
}

/** A short id from a name, for a building on the plot. */
function plotId(name: string, index: number, taken: Set<string>): string {
  let slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40);
  while (slug.startsWith("-")) slug = slug.slice(1);
  while (slug.endsWith("-")) slug = slug.slice(0, -1);
  const base = slug || "building";
  let id = base;
  for (let n = index + 2; taken.has(id); n++) id = `${base}-${String(n)}`;
  taken.add(id);
  return id;
}

/** The site of the chosen building, ready for the house model. Keeps no address. */
export function candidateToSite(candidate: BuildingCandidate, around: Surroundings = {}): Site {
  const origin = centre(candidate.outline);
  const local = toLocalMetres(candidate.outline, origin);
  const hasContext = around.neighbours !== undefined || around.roads !== undefined;
  const facades = hasContext
    ? describeFacades(local, {
        neighbours: (around.neighbours ?? [])
          .filter((n) => n.id !== candidate.id)
          .map((n) => toLocalMetres(n.outline, origin)),
        roads: (around.roads ?? []).map((r) => toLocalMetres(r, origin)),
      })
    : undefined;
  const levels = estimateLevels(candidate.levels, candidate.height);
  const sources = [candidate.attribution, ...(candidate.also ?? [])].filter(
    (a, i, all) => all.findIndex((b) => b.source === a.source) === i,
  );
  // Further buildings in the same metres as the house outline (shifted like it).
  const minX = Math.min(...local.map((p) => p.x));
  const minY = Math.min(...local.map((p) => p.y));
  const round = (n: number) => Math.round(n * 100) / 100;
  const taken = new Set<string>();
  const plot = (around.plot ?? [])
    .filter((p) => p.candidate.id !== candidate.id)
    .map((p, i) => {
      const plotLevels =
        p.levels !== undefined && p.levels > 0
          ? Math.round(p.levels)
          : estimateLevels(p.candidate.levels, p.candidate.height);
      return {
        id: plotId(p.name, i, taken),
        name: p.name.trim(),
        outline: toLocalMetres(p.candidate.outline, origin).map((q) => ({
          x: round(q.x - minX),
          y: round(q.y - minY),
        })),
        ...(plotLevels !== undefined ? { levels: plotLevels } : {}),
        sources: [p.candidate.attribution],
      };
    });
  const parcels = (around.parcels ?? [])
    .filter((ring) => ring.length >= 3)
    .map((ring) =>
      toLocalMetres(ring, origin).map((q) => ({ x: round(q.x - minX), y: round(q.y - minY) })),
    );
  const aerial = around.aerial
    ? plotAerial(
        around.aerial,
        [normalizeOutline(local), ...plot.map((p) => p.outline), ...parcels],
        { x: minX, y: minY },
        origin,
      )
    : undefined;
  return {
    location: roundLocation(origin),
    outline: normalizeOutline(local),
    ...(candidate.height !== undefined ? { height: candidate.height } : {}),
    ...(levels !== undefined ? { levels } : {}),
    ...(candidate.roof !== undefined ? { roof: candidate.roof } : {}),
    sources,
    ...(facades ? { facades } : {}),
    ...(plot.length > 0 ? { plot } : {}),
    ...(parcels.length > 0 ? { parcels } : {}),
    ...(aerial ? { aerial } : {}),
  };
}

/** Margin around the plot on its aerial photo, in metres: the street and the neighbours' edges. */
const AERIAL_MARGIN = 15;
/** Metres per pixel of the aerial photo: the 20 cm of the official photos. */
const AERIAL_RESOLUTION = 0.2;

/**
 * One aerial photo of the whole plot with a margin (#552), in the metres of the
 * plan: `shapes` are in those metres, `shift` is how far they were moved from
 * the metres around `origin`.
 */
export function plotAerial(
  source: AerialSource,
  shapes: readonly (readonly Point[])[],
  shift: Point,
  origin: GeoPoint,
): SiteAerial | undefined {
  const points = shapes.flat();
  if (points.length === 0) return undefined;
  const round = (n: number) => Math.round(n * 100) / 100;
  const box = {
    minX: round(Math.min(...points.map((p) => p.x)) - AERIAL_MARGIN),
    minY: round(Math.min(...points.map((p) => p.y)) - AERIAL_MARGIN),
    maxX: round(Math.max(...points.map((p) => p.x)) + AERIAL_MARGIN),
    maxY: round(Math.max(...points.map((p) => p.y)) + AERIAL_MARGIN),
  };
  const [north, south] = fromLocalMetres(
    [
      { x: box.minX + shift.x, y: box.minY + shift.y },
      { x: box.maxX + shift.x, y: box.maxY + shift.y },
    ],
    origin,
  );
  if (!north || !south) return undefined;
  const pixels = (metres: number) =>
    Math.max(1, Math.min(2048, Math.round(metres / AERIAL_RESOLUTION)));
  const width = pixels(box.maxX - box.minX);
  const height = pixels(box.maxY - box.minY);
  return {
    url: source.url(
      { south: south.lat, west: north.lon, north: north.lat, east: south.lon },
      width,
      height,
    ),
    box,
    width,
    height,
    attribution: source.attribution,
  };
}

export interface BuildingLookup {
  /** Buildings around the address, best guess first. */
  readonly buildings: readonly RankedBuilding[];
  /** Sources that were asked and answered. */
  readonly used: readonly string[];
  /** Sources that could not answer; the others still count. */
  readonly failed: readonly { readonly source: string; readonly error: unknown }[];
  /** Roads around the address, if a source knows them. */
  readonly roads: readonly (readonly GeoPoint[])[];
}

/**
 * Asks every source that covers the address for buildings, at the same time,
 * and combines the answers. One failing source does not stop the others.
 */
export async function lookupBuildings(
  match: AddressMatch,
  sources: readonly SiteSource[],
  options: SourceOptions = {},
  /**
   * Called whenever another source has answered, so the first buildings can be
   * shown while slower sources are still on their way.
   */
  onUpdate?: (partial: BuildingLookup) => void,
): Promise<BuildingLookup> {
  const ordered = sourcesFor(sources, match);
  const asked = ordered.filter((s) => s.buildings !== undefined);
  const lists = new Map<string, BuildingCandidate[]>();
  const errors = new Map<string, unknown>();
  let roads: GeoPoint[][] = [];
  const snapshot = (): BuildingLookup => ({
    buildings: rankBuildings(
      mergeCandidates(asked.flatMap((s) => (lists.has(s.id) ? [lists.get(s.id) ?? []] : []))),
      match.location,
    ),
    used: asked.filter((s) => lists.has(s.id)).map((s) => s.id),
    failed: asked
      .filter((s) => errors.has(s.id))
      .map((s) => ({ source: s.id, error: errors.get(s.id) })),
    roads,
  });

  const answers = asked.map((s) =>
    (s.buildings?.(match.location, options) ?? Promise.resolve([])).then(
      (list) => {
        lists.set(s.id, list);
        onUpdate?.(snapshot());
      },
      (error: unknown) => {
        errors.set(s.id, error);
      },
    ),
  );
  // Roads only help to name the street side; a missing answer changes nothing else.
  const roadAnswer = (async () => {
    for (const source of ordered) {
      if (!source.roads) continue;
      try {
        const found = await source.roads(match.location, options);
        // An empty answer may just mean the source has no roads here: ask the next one.
        if (found.length === 0) continue;
        roads = found;
        if (lists.size > 0) onUpdate?.(snapshot());
        return;
      } catch {
        // Try the next source.
      }
    }
  })();

  await Promise.all(answers);
  const result = snapshot();
  if (result.used.length === 0 && result.failed[0]) throw result.failed[0].error;
  await roadAnswer;
  return snapshot();
}

export interface ParcelLookup {
  /** The parcel the building stands on first, then the others nearby; empty if none is known. */
  readonly parcels: GeoPoint[][];
  /** The parcels' numbers in the same order ("" where unknown), when the source knows them. */
  readonly numbers?: string[];
  /** Sources that could not answer, so the person can try again later. */
  readonly failed: readonly string[];
}

/**
 * The parcels around a building, from the first source that covers the
 * place and knows parcels (#77): the one the building stands on first, then
 * the others nearby. Asked at the building's middle, not at the address,
 * which often lies on the street. If the parcels around cannot be had, the
 * parcel under the building alone is enough.
 */
export async function findParcels(
  building: BuildingCandidate,
  place: { readonly country?: string; readonly region?: string },
  sources: readonly SiteSource[],
  options: SourceOptions = {},
): Promise<ParcelLookup> {
  const at = centre(building.outline);
  const failed: string[] = [];
  for (const source of sourcesFor(sources, place)) {
    if (!source.parcels && !source.parcel && !source.numberedParcels) continue;
    let broken = false;
    if (source.numberedParcels) {
      try {
        const found = (await source.numberedParcels(at, options)).filter((p) => p.ring.length >= 3);
        if (found.length > 0) {
          const numbers = found.map((p) => p.number ?? "");
          return {
            parcels: found.map((p) => p.ring),
            ...(numbers.some(Boolean) ? { numbers } : {}),
            failed,
          };
        }
      } catch {
        broken = true;
      }
    } else if (source.parcels) {
      try {
        const found = (await source.parcels(at, options)).filter((ring) => ring.length >= 3);
        if (found.length > 0) return { parcels: found, failed };
      } catch {
        broken = true;
      }
    }
    if (source.parcel) {
      try {
        const own = await source.parcel(at, options);
        if (own && own.length >= 3) return { parcels: [own], failed };
        broken = false;
      } catch {
        broken = true;
      }
    }
    if (broken) failed.push(source.id);
  }
  return { parcels: [], failed };
}

/** The ids of the buildings whose middle lies on one of the parcels. */
export function buildingsOnParcels(
  buildings: readonly BuildingCandidate[],
  parcels: readonly (readonly GeoPoint[])[],
): string[] {
  const shapes = parcels.filter((p) => p.length >= 3);
  const first = shapes[0];
  if (!first) return [];
  const origin = centre(first);
  const local = shapes.map((p) => toLocalMetres(p, origin));
  return buildings
    .filter((b) => {
      const middle = toLocalMetres([centre(b.outline)], origin)[0];
      return middle !== undefined && local.some((shape) => pointInPolygon(middle, shape));
    })
    .map((b) => b.id);
}

/** True if two parcels share a border (closer than half a metre anywhere). */
export function parcelsTouch(a: readonly GeoPoint[], b: readonly GeoPoint[]): boolean {
  if (a.length < 3 || b.length < 3) return false;
  const origin = centre(a);
  const one = toLocalMetres(a, origin);
  const two = toLocalMetres(b, origin);
  return (
    one.some((p) => distanceToPolygon(p, two) < 0.5) ||
    two.some((p) => distanceToPolygon(p, one) < 0.5)
  );
}
