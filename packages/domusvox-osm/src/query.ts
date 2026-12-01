/**
 * The one Overpass question DomusVox asks: buildings and the roads around a
 * point. Kept free of imports, so the DomusVox server can check and cache
 * exactly this question (cache-server.ts) without the rest of the package.
 */

/** A position as latitude and longitude in degrees. */
export interface LatLon {
  readonly lat: number;
  readonly lon: number;
}

/** The Overpass query for all buildings within a radius around a point. */
export function overpassQuery(location: LatLon, radius: number): string {
  const r = Math.round(Math.min(Math.max(radius, 5), 200));
  const at = `${location.lat.toFixed(6)},${location.lon.toFixed(6)}`;
  const around = `(around:${String(r)},${at})`;
  // Buildings, and the roads people live on, to tell the street side of the house.
  return `[out:json][timeout:20];(way["building"]${around};relation["building"]${around};way["highway"~"^(residential|living_street|unclassified|tertiary|secondary|primary|pedestrian|service)$"]${around};);out body geom;`;
}

/**
 * Reads position and radius back from a query made by overpassQuery, or
 * undefined for any other text: the server answers only DomusVox's own question.
 */
export function readOverpassQuery(query: string): { location: LatLon; radius: number } | undefined {
  const match =
    /^\[out:json\]\[timeout:20\];\(way\["building"\]\(around:(\d{1,3}),(-?\d{1,2}\.\d{6}),(-?\d{1,3}\.\d{6})\);/u.exec(
      query,
    );
  if (!match) return undefined;
  const radius = Number(match[1]);
  const location = { lat: Number(match[2]), lon: Number(match[3]) };
  if (Math.abs(location.lat) > 90 || Math.abs(location.lon) > 180) return undefined;
  return overpassQuery(location, radius) === query ? { location, radius } : undefined;
}
