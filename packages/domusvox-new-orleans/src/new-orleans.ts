import {
  featureQueryUrl,
  geoJsonFeatures,
  geoJsonOutline,
  requestJson,
  type Attribution,
  type BuildingCandidate,
  type GeoPoint,
  type SiteSource,
  type SourceOptions,
} from "@domusvox/core";
import { NOLA_NAME, NOLA_SENDS } from "./manifest.ts";

/** Building footprints of the City of New Orleans, public domain (data.nola.gov, prh5-qsuf). */
export const NOLA_ATTRIBUTION: Attribution = {
  source: "City of New Orleans",
  licence: "Public domain (U.S. government works)",
  text: "Building footprints: City of New Orleans, eGIS Team",
  url: "https://www.usa.gov/government-works",
};

/** The building footprints layer of the city's map server (GeoJSON answers). */
export const BUILDINGS_LAYER =
  "https://maps.nola.gov/server/rest/services/Basemap/BuildingFootprints/MapServer/0";

/** The query for the standing buildings in a box around a location, positions in WGS 84. */
export function buildingsUrl(location: GeoPoint, radius = 60, base = BUILDINGS_LAYER): string {
  // ActiveStatus 1 = active; 2 = retired (torn down).
  return featureQueryUrl(base, location, radius, ["StructureID", "GEOPIN"], "ActiveStatus=1");
}

/** Reads building footprints from a GeoJSON answer of the map server. */
export function parseBuildings(data: unknown): BuildingCandidate[] {
  return geoJsonFeatures("new-orleans", data).flatMap(({ geometry, properties, id }, index) => {
    const outline = geoJsonOutline(geometry);
    if (outline.length < 3) return [];
    const structure = properties?.StructureID;
    const key =
      typeof structure === "number" || typeof structure === "string"
        ? String(structure)
        : typeof id === "number" || typeof id === "string"
          ? String(id)
          : String(index);
    return [{ id: `new-orleans:${key}`, outline, attribution: NOLA_ATTRIBUTION }];
  });
}

export interface NewOrleansOptions {
  /** Another footprints layer of a map server, e.g. for tests. */
  readonly buildingsLayer?: string;
  /** Half the size of the box asked for buildings, in metres. */
  readonly radius?: number;
  /** Time between requests, in milliseconds (tests pass 0). */
  readonly gapMs?: number;
}

/** The New Orleans source: official building footprints (#301). */
export function createNewOrleansSource(config: NewOrleansOptions = {}): SiteSource {
  return {
    id: "new-orleans",
    name: NOLA_NAME,
    regions: ["US-LA"],
    attribution: NOLA_ATTRIBUTION,
    sends: NOLA_SENDS,
    async buildings(location: GeoPoint, options: SourceOptions = {}) {
      const data = await requestJson(
        "new-orleans",
        buildingsUrl(location, config.radius, config.buildingsLayer),
        { headers: { Accept: "application/geo+json, application/json" } },
        { ...options, ...(config.gapMs !== undefined ? { gapMs: config.gapMs } : {}) },
      );
      return parseBuildings(data);
    },
  };
}
