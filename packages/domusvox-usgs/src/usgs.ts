import {
  SiteSourceError,
  requestJson,
  type Attribution,
  type GeoPoint,
  type SiteSource,
  type SourceOptions,
} from "@domusvox/core";
import { USGS_NAME, USGS_SENDS } from "./manifest.ts";

/** USGS data is in the U.S. public domain; the USGS asks to be credited. */
export const USGS_ATTRIBUTION: Attribution = {
  source: "USGS",
  licence: "Public domain",
  text: "Ground heights: U.S. Geological Survey, 3D Elevation Program",
  url: "https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits",
};

/** The Elevation Point Query Service: one point per request, metres. */
export const EPQS_URL = "https://epqs.nationalmap.gov/v1/json";

/** The question for the ground height at one point, in WGS 84. */
export function heightUrl(location: GeoPoint, base = EPQS_URL): string {
  const params = new URLSearchParams({
    x: location.lon.toFixed(6),
    y: location.lat.toFixed(6),
    wkid: "4326",
    units: "Meters",
  });
  return `${base}?${params.toString()}`;
}

/**
 * Reads the height from an answer such as `{"value":"8.64", …}`. The service
 * gives a very low number (-1000000) where it has no data.
 */
export function parseHeight(data: unknown): number | undefined {
  if (typeof data !== "object" || data === null || !("value" in data)) {
    throw new SiteSourceError("bad-response", "usgs", "no value");
  }
  const value = Number(data.value);
  return Number.isFinite(value) && value > -1000 ? value : undefined;
}

export interface UsgsOptions {
  /** Another address of the point query service, e.g. for tests. */
  readonly url?: string;
  /** Time between requests, in milliseconds (tests pass 0). */
  readonly gapMs?: number;
}

/** The USGS source: ground heights across the United States (#302). */
export function createUsgsSource(config: UsgsOptions = {}): SiteSource {
  return {
    id: "usgs",
    name: USGS_NAME,
    regions: ["US"],
    attribution: USGS_ATTRIBUTION,
    sends: USGS_SENDS,
    async groundHeight(location: GeoPoint, options: SourceOptions = {}) {
      const data = await requestJson(
        "usgs",
        heightUrl(location, config.url),
        { headers: { Accept: "application/json" } },
        { ...options, gapMs: config.gapMs ?? 200 },
      );
      return parseHeight(data);
    },
  };
}
