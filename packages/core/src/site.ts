/**
 * The site: where the house stands and what it looks like from the outside.
 *
 * Filled from public data during onboarding ("Start from the address"). The
 * address itself is never stored here; only a rounded position, the outline
 * of the building and what can be derived from it.
 *
 * Outline coordinates are in metres with north up: x to the east, y to the
 * south, measured from the north-west corner of the outline's bounding box.
 * This matches the floor plan, which also has y downwards.
 */

import { facadeProblems, type SiteFacade } from "./facade.ts";
import type { Provenance } from "./measure-origin.ts";
import type { Point } from "./model.ts";

export interface GeoPoint {
  /** Latitude in degrees (WGS 84). */
  readonly lat: number;
  /** Longitude in degrees (WGS 84). */
  readonly lon: number;
}

/** A position as another system gives it (numbers or text), if it is one: numbers in range, not 0/0 (unset). */
export function geoPointOf(lat: unknown, lon: unknown): GeoPoint | undefined {
  const a = typeof lat === "string" ? Number.parseFloat(lat) : lat;
  const o = typeof lon === "string" ? Number.parseFloat(lon) : lon;
  if (typeof a !== "number" || typeof o !== "number") return undefined;
  if (!Number.isFinite(a) || !Number.isFinite(o)) return undefined;
  if (Math.abs(a) > 90 || Math.abs(o) > 180 || (a === 0 && o === 0)) return undefined;
  return { lat: a, lon: o };
}

/** Where a piece of public data comes from, shown wherever it is used. */
export interface Attribution {
  /** Short name, e.g. "OpenStreetMap". */
  readonly source: string;
  /** Licence identifier, e.g. "ODbL-1.0" or "dl-de/by-2.0". */
  readonly licence: string;
  /** The text the licence asks for, e.g. "© OpenStreetMap contributors". */
  readonly text: string;
  readonly url?: string;
}

export const OUTDOOR_USES = ["private", "shared"] as const;
/** Who uses an outside area. Shared areas are stored without neighbours' names. */
export type OutdoorUse = (typeof OUTDOOR_USES)[number];

export const OUTDOOR_KINDS = ["garden", "balcony", "terrace", "parking"] as const;
export type OutdoorKind = (typeof OUTDOOR_KINDS)[number];

export interface OutdoorArea {
  readonly id: string;
  readonly kind: OutdoorKind;
  readonly use: OutdoorUse;
}

/**
 * An aerial photo of the plot (#552): where to load it and which part of the
 * plan it covers, in the same metres as the outline (x east, y south, north up).
 * Like the address, the address of the picture tells where the house is.
 */
export interface SiteAerial {
  /** The address of the picture, as the region's open map service gives it. */
  readonly url: string;
  /** The box the picture covers, in metres on the plan. */
  readonly box: {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
  };
  /** Its size in pixels. */
  readonly width: number;
  readonly height: number;
  readonly attribution: Attribution;
}

export interface Site {
  /**
   * The state the house lies in, as ISO 3166-2 (e.g. "DE-SN"), for the
   * building code its hints name (#780). Only the state, never the address.
   */
  readonly region?: string;
  /**
   * The position of the building, rounded to about 100 m (three decimals),
   * enough for sun and weather but not enough to find the address.
   */
  readonly location?: GeoPoint;
  /** The building outline in metres, north up (see above). */
  readonly outline: readonly Point[];
  /** Height of the building in metres, if known. */
  readonly height?: number;
  /** Number of floors above ground, from public data or estimated from the height. */
  readonly levels?: number;
  /**
   * Roof shape, with the names OpenStreetMap uses (see ROOF_SHAPES), e.g.
   * "gabled", "flat", "hipped"; other names a source gives are kept as they are.
   */
  readonly roof?: string;
  /**
   * The gable ends of a gabled, half-hipped or mansard roof, by facade index
   * (the sides the ridge points to). Missing: along the long axis, the usual case.
   */
  readonly gables?: readonly number[];
  /** Roof pitch in degrees (0 to 80); on a mansard roof its steep lower part. Missing: not known. */
  readonly roofPitch?: number;
  /** Pitch of the flat upper part of a mansard roof, in degrees. */
  readonly roofUpperPitch?: number;
  /** How far the roof reaches past the walls, in metres. */
  readonly roofOverhang?: number;
  /** Colour of the roof covering, as #rrggbb. */
  readonly roofColor?: string;
  /** Where the roof's pitch and overhang come from (D59). */
  readonly roofProvenance?: Provenance;
  /**
   * How much of the house has a basement below it, from 0 to 1 (1 = all of
   * it). Missing: not known, or no basement.
   */
  readonly basementShare?: number;
  /** Where the data comes from. */
  readonly sources: readonly Attribution[];
  /** Garden, terrace and other outside areas and who uses them. */
  readonly outdoor?: readonly OutdoorArea[];
  /** The sides of the house: direction, length, street or neighbour (#61). */
  readonly facades?: readonly SiteFacade[];
  /** Further buildings on the same plot, such as a garage or a second house (#77). */
  readonly plot?: readonly PlotBuilding[];
  /** The parcels the house and its plot stand on, in the same metres as the outline (#77). */
  readonly parcels?: readonly (readonly Point[])[];
  /** An aerial photo of the plot, to lay under the plan (#552). */
  readonly aerial?: SiteAerial;
}

/** Another building on the same plot, in the same metres as the house outline. */
export interface PlotBuilding {
  readonly id: string;
  /** What the person calls it, e.g. "Garage" or "Garden house". */
  readonly name: string;
  readonly outline: readonly Point[];
  readonly levels?: number;
  /** Where the data comes from, e.g. the same map data as the house. */
  readonly sources?: readonly Attribution[];
}

const EARTH_RADIUS = 6_371_008.8;
const RAD = Math.PI / 180;

/** Rounds a position to three decimals (about 100 m), so it no longer points at one house. */
export function roundLocation(point: GeoPoint): GeoPoint {
  return { lat: Math.round(point.lat * 1000) / 1000, lon: Math.round(point.lon * 1000) / 1000 };
}

/**
 * Converts positions to metres around an origin, north up (x east, y south).
 * Accurate to centimetres at the size of a building.
 */
export function toLocalMetres(points: readonly GeoPoint[], origin: GeoPoint): Point[] {
  const cosLat = Math.cos(origin.lat * RAD);
  return points.map((p) => ({
    x: (p.lon - origin.lon) * RAD * EARTH_RADIUS * cosLat,
    y: -(p.lat - origin.lat) * RAD * EARTH_RADIUS,
  }));
}

/** The other way round: metres around an origin (x east, y south) back to positions. */
export function fromLocalMetres(points: readonly Point[], origin: GeoPoint): GeoPoint[] {
  const cosLat = Math.cos(origin.lat * RAD);
  return points.map((p) => ({
    lat: origin.lat - p.y / (RAD * EARTH_RADIUS),
    lon: origin.lon + p.x / (RAD * EARTH_RADIUS * cosLat),
  }));
}

/** Moves an outline so its bounding box starts at 0/0, rounded to centimetres. */
export function normalizeOutline(points: readonly Point[]): Point[] {
  const minX = Math.min(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const round = (n: number) => Math.round(n * 100) / 100;
  return points.map((p) => ({ x: round(p.x - minX), y: round(p.y - minY) }));
}

/** Drops a closing point that repeats the first one. */
export function openRing<T extends { x: number; y: number } | GeoPoint>(points: readonly T[]): T[] {
  if (points.length < 2) return [...points];
  const first = points[0] as Record<string, number>;
  const last = points[points.length - 1] as Record<string, number>;
  const same = Object.keys(first).every((key) => first[key] === last[key]);
  return same ? points.slice(0, -1) : [...points];
}

/** Each edge of a closed ring as a pair of its two corners. */
function edges<T>(ring: readonly T[]): [T, T][] {
  return ring.map((a, i) => [a, ring[(i + 1) % ring.length] ?? a]);
}

/** Signed area by the shoelace formula; positive when clockwise on the plan (y down). */
function signedArea(points: readonly Point[]): number {
  let sum = 0;
  for (const [a, b] of edges(points)) sum += a.x * b.y - b.x * a.y;
  return sum / 2;
}

/** Area of a polygon in square metres. */
export function polygonArea(points: readonly Point[]): number {
  return Math.abs(signedArea(points));
}

/** True if the point lies inside the polygon (ray casting). */
export function pointInPolygon(point: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (const [a, b] of edges(polygon)) {
    if (a.y > point.y !== b.y > point.y) {
      const x = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
      if (point.x < x) inside = !inside;
    }
  }
  return inside;
}

/** Distance from a point to the nearest edge of a polygon, 0 if inside. */
export function distanceToPolygon(point: Point, polygon: readonly Point[]): number {
  if (pointInPolygon(point, polygon)) return 0;
  let best = Infinity;
  for (const [a, b] of edges(polygon)) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length2 = dx * dx + dy * dy;
    const t =
      length2 === 0
        ? 0
        : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2));
    best = Math.min(best, Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy)));
  }
  return best;
}

export const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
/** One of the eight compass directions. */
export type Compass = (typeof COMPASS)[number];

/** The compass direction of a bearing in degrees (0 = north, 90 = east). */
export function compassOf(bearing: number): Compass {
  const index = Math.round((((bearing % 360) + 360) % 360) / 45) % 8;
  return COMPASS[index] ?? "N";
}

export interface Facade {
  /** Length of the wall in metres. */
  readonly length: number;
  /** Direction the wall faces (outward), in degrees: 0 north, 90 east, 180 south. */
  readonly bearing: number;
  readonly facing: Compass;
}

/**
 * The outside walls of a building outline and the direction each one faces,
 * longest first. The direction says which side gets the sun.
 */
export function facades(outline: readonly Point[]): Facade[] {
  const ring = openRing(outline);
  if (ring.length < 3) return [];
  // A positive signed area means the outline runs clockwise as drawn (y down);
  // the outward side of each edge is then to its left as seen on screen.
  const clockwise = signedArea(ring) > 0;
  const result: Facade[] = [];
  for (const [a, b] of edges(ring)) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.5) continue;
    // On the plan x is east and y is south. Rotating the edge gives the outward normal.
    const nx = clockwise ? dy : -dy;
    const ny = clockwise ? -dx : dx;
    const bearing = (Math.atan2(nx, -ny) / RAD + 360) % 360;
    result.push({ length, bearing, facing: compassOf(bearing) });
  }
  return result.sort((a, b) => b.length - a.length);
}

/** Typical height of one floor in metres, used to estimate floors from a building height. */
export const FLOOR_HEIGHT = 3;

/**
 * Floors above ground, from a known number of levels or estimated from the
 * height (minus about a third of a floor for the roof). Undefined if unknown.
 */
export function estimateLevels(levels?: number, height?: number): number | undefined {
  if (levels !== undefined && Number.isFinite(levels) && levels >= 1) return Math.round(levels);
  if (height !== undefined && Number.isFinite(height) && height > 0) {
    return Math.max(1, Math.round((height - FLOOR_HEIGHT / 3) / FLOOR_HEIGHT));
  }
  return undefined;
}

/** Checks an untrusted site (e.g. from a JSON file) and returns its problems, empty if fine. */
export function siteProblems(site: unknown, path = "building.site"): string[] {
  const problems: string[] = [];
  const isObject = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (!isObject(site)) return [`${path} must be an object`];

  const outline = site.outline;
  if (
    !Array.isArray(outline) ||
    outline.length < 3 ||
    !outline.every((p: unknown) => isObject(p) && isNumber(p.x) && isNumber(p.y))
  ) {
    problems.push(`${path}.outline needs at least three points with x and y in metres`);
  }
  const location = site.location;
  if (
    location !== undefined &&
    !(
      isObject(location) &&
      isNumber(location.lat) &&
      isNumber(location.lon) &&
      Math.abs(location.lat) <= 90 &&
      Math.abs(location.lon) <= 180
    )
  ) {
    problems.push(`${path}.location needs lat and lon in degrees`);
  } else if (location !== undefined) {
    const rounded = roundLocation(location as unknown as GeoPoint);
    if (rounded.lat !== location.lat || rounded.lon !== location.lon) {
      problems.push(`${path}.location must be rounded to three decimals`);
    }
  }
  if (
    site.region !== undefined &&
    (typeof site.region !== "string" || !/^[A-Z]{2}-[A-Z0-9]{1,3}$/.test(site.region))
  ) {
    problems.push(`${path}.region must be an ISO 3166-2 code such as DE-SN`);
  }
  for (const key of ["height", "levels"]) {
    const value = site[key];
    if (value !== undefined && (!isNumber(value) || value <= 0)) {
      problems.push(`${path}.${key} must be a number > 0`);
    }
  }
  if (site.roof !== undefined && typeof site.roof !== "string") {
    problems.push(`${path}.roof must be text`);
  }
  if (
    site.basementShare !== undefined &&
    (!isNumber(site.basementShare) || site.basementShare <= 0 || site.basementShare > 1)
  ) {
    problems.push(`${path}.basementShare must be a number above 0, up to 1`);
  }
  if (
    site.gables !== undefined &&
    (!Array.isArray(site.gables) ||
      !site.gables.every((g: unknown) => typeof g === "number" && Number.isInteger(g) && g >= 0))
  ) {
    problems.push(`${path}.gables must list facade numbers`);
  }
  const aerial = site.aerial;
  if (aerial !== undefined) {
    const box = isObject(aerial) ? aerial.box : undefined;
    if (
      !isObject(aerial) ||
      typeof aerial.url !== "string" ||
      !aerial.url.startsWith("https://") ||
      !isObject(box) ||
      !isNumber(box.minX) ||
      !isNumber(box.minY) ||
      !isNumber(box.maxX) ||
      !isNumber(box.maxY) ||
      box.maxX <= box.minX ||
      box.maxY <= box.minY ||
      !isNumber(aerial.width) ||
      !isNumber(aerial.height) ||
      aerial.width <= 0 ||
      aerial.height <= 0 ||
      !isObject(aerial.attribution)
    ) {
      problems.push(`${path}.aerial needs an https address, a box in metres, a size and a credit`);
    }
  }
  for (const key of ["roofPitch", "roofUpperPitch"] as const) {
    const pitch = site[key];
    if (pitch !== undefined && (!isNumber(pitch) || pitch < 0 || pitch > 80)) {
      problems.push(`${path}.${key} must be degrees from 0 to 80`);
    }
  }
  if (
    site.roofOverhang !== undefined &&
    (!isNumber(site.roofOverhang) || site.roofOverhang < 0 || site.roofOverhang > 3)
  ) {
    problems.push(`${path}.roofOverhang must be metres from 0 to 3`);
  }
  if (
    site.roofColor !== undefined &&
    (typeof site.roofColor !== "string" || !/^#[0-9a-f]{6}$/i.test(site.roofColor))
  ) {
    problems.push(`${path}.roofColor must be a colour like #8a4b3c`);
  }
  const sources = site.sources;
  if (
    !Array.isArray(sources) ||
    !sources.every(
      (s: unknown) =>
        isObject(s) &&
        typeof s.source === "string" &&
        typeof s.licence === "string" &&
        typeof s.text === "string",
    )
  ) {
    problems.push(`${path}.sources must list source, licence and text of each data source`);
  }
  if (site.facades !== undefined) {
    problems.push(
      ...facadeProblems(
        site.facades,
        Array.isArray(outline) ? outline.length : 0,
        `${path}.facades`,
      ),
    );
  }
  const plot = site.plot;
  if (plot !== undefined) {
    if (!Array.isArray(plot)) {
      problems.push(`${path}.plot must be a list`);
    } else {
      plot.forEach((b: unknown, i) => {
        const at = `${path}.plot[${String(i)}]`;
        if (
          !isObject(b) ||
          typeof b.id !== "string" ||
          !/^[a-z0-9][a-z0-9-]*$/.test(b.id) ||
          typeof b.name !== "string" ||
          b.name.trim() === "" ||
          !Array.isArray(b.outline) ||
          b.outline.length < 3 ||
          !b.outline.every((p: unknown) => isObject(p) && isNumber(p.x) && isNumber(p.y)) ||
          (b.levels !== undefined && (!isNumber(b.levels) || b.levels <= 0))
        ) {
          problems.push(`${at} needs an id, a name and an outline of at least three points`);
        }
      });
    }
  }
  const parcels = site.parcels;
  if (
    parcels !== undefined &&
    (!Array.isArray(parcels) ||
      !parcels.every(
        (ring: unknown) =>
          Array.isArray(ring) &&
          ring.length >= 3 &&
          ring.every((p: unknown) => isObject(p) && isNumber(p.x) && isNumber(p.y)),
      ))
  ) {
    problems.push(`${path}.parcels must be a list of outlines of at least three points`);
  }
  const outdoor = site.outdoor;
  if (outdoor !== undefined) {
    if (!Array.isArray(outdoor)) {
      problems.push(`${path}.outdoor must be a list`);
    } else {
      outdoor.forEach((area: unknown, i) => {
        const at = `${path}.outdoor[${i}]`;
        if (
          !isObject(area) ||
          typeof area.id !== "string" ||
          !/^[a-z0-9][a-z0-9-]*$/.test(area.id)
        ) {
          problems.push(`${at}.id must be lowercase letters, digits and dashes`);
          return;
        }
        if (!(OUTDOOR_KINDS as readonly unknown[]).includes(area.kind)) {
          problems.push(`${at}.kind must be one of ${OUTDOOR_KINDS.join(", ")}`);
        }
        if (!(OUTDOOR_USES as readonly unknown[]).includes(area.use)) {
          problems.push(`${at}.use must be one of ${OUTDOOR_USES.join(", ")}`);
        }
      });
    }
  }
  return problems;
}
