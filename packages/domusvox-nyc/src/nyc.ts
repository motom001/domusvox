import {
  featureQueryUrl,
  geoJsonFeatures,
  geoJsonOutline,
  requestJson,
  type Attribution,
  type BuildingCandidate,
  type GeoBox,
  type GeoPoint,
  type SiteSource,
  type SourceOptions,
} from "@domusvox/core";
import { NYC_NAME, NYC_SENDS } from "./manifest.ts";

/**
 * Building footprints of New York City from NYC Open Data, through the
 * feature service the city publishes them with. Free to use, as is.
 */
export const NYC_ATTRIBUTION: Attribution = {
  source: "NYC Open Data",
  licence: "NYC Open Data terms of use",
  text: "Building footprints: City of New York, NYC Open Data",
  url: "https://opendata.cityofnewyork.us/overview/#termsofuse",
};

/** The building footprints layer (ArcGIS feature service, GeoJSON answers). */
export const BUILDINGS_LAYER =
  "https://services6.arcgis.com/yG5s3afENB5iO9fj/arcgis/rest/services/BUILDING_view/FeatureServer/0";

/** Orthoimagery of New York State, latest years, as a WMS. */
export const ORTHO_WMS = "https://orthos.its.ny.gov/arcgis/services/wms/Latest/MapServer/WMSServer";

export const ORTHO_ATTRIBUTION: Attribution = {
  source: "NYS ITS",
  licence: "NYS ITS Geospatial Services",
  text: "Aerial photo: NYS ITS Geospatial Services",
  url: "https://orthos.its.ny.gov/",
};

const FEET = 0.3048;

/** The query for the buildings in a box around a location, positions in WGS 84. */
export function buildingsUrl(location: GeoPoint, radius = 60, base = BUILDINGS_LAYER): string {
  return featureQueryUrl(base, location, radius, ["BIN", "HEIGHT_ROOF", "CONSTRUCTION_YEAR"]);
}

/**
 * A GetMap address for the aerial photo of a box (WMS 1.3.0, EPSG:4326, so
 * latitude first). Layer "3" holds the 2025 photos, the others older years.
 */
export function aerialUrl(box: GeoBox, width: number, height: number, wms = ORTHO_WMS): string {
  const size = (n: number) => String(Math.max(1, Math.min(4096, Math.round(n))));
  const f = (n: number) => n.toFixed(7);
  const params = new URLSearchParams({
    SERVICE: "WMS",
    VERSION: "1.3.0",
    REQUEST: "GetMap",
    LAYERS: "3,2,1,0",
    STYLES: "",
    CRS: "EPSG:4326",
    BBOX: [f(box.south), f(box.west), f(box.north), f(box.east)].join(","),
    WIDTH: size(width),
    HEIGHT: size(height),
    FORMAT: "image/jpeg",
  });
  return `${wms}?${params.toString()}`;
}

/** Reads building footprints from a GeoJSON answer of the feature service. */
export function parseBuildings(data: unknown): BuildingCandidate[] {
  return geoJsonFeatures("nyc", data).flatMap(({ geometry, properties, id }, index) => {
    const outline = geoJsonOutline(geometry);
    if (outline.length < 3) return [];
    const bin = properties?.BIN;
    const roof = properties?.HEIGHT_ROOF;
    // Roof height in feet above the ground; 0 means not measured.
    const height =
      typeof roof === "number" && roof > 0 ? Math.round(roof * FEET * 10) / 10 : undefined;
    const key =
      typeof bin === "number" || typeof bin === "string"
        ? String(bin)
        : typeof id === "number" || typeof id === "string"
          ? String(id)
          : String(index);
    return [
      {
        id: `nyc:${key}`,
        outline,
        attribution: NYC_ATTRIBUTION,
        ...(height !== undefined ? { height } : {}),
      },
    ];
  });
}

export interface NycOptions {
  /** Another footprints layer of a feature service, e.g. for tests. */
  readonly buildingsLayer?: string;
  /** Another WMS for the aerial photos. */
  readonly orthoUrl?: string;
  /** Half the size of the box asked for buildings, in metres. */
  readonly radius?: number;
  /** Time between requests, in milliseconds (tests pass 0). */
  readonly gapMs?: number;
}

/** The New York City source: footprints with roof height and aerial photos (#300). */
export function createNycSource(config: NycOptions = {}): SiteSource {
  return {
    id: "nyc",
    name: NYC_NAME,
    regions: ["US-NY"],
    attribution: NYC_ATTRIBUTION,
    sends: NYC_SENDS,
    aerial: {
      url: (box, width, height) => aerialUrl(box, width, height, config.orthoUrl),
      attribution: ORTHO_ATTRIBUTION,
      age: {
        en: "New York State is photographed from the air every few years, so the picture may be a little out of date.",
        de: "New York State wird alle paar Jahre aus der Luft fotografiert; das Bild kann also etwas älter sein.",
      },
    },
    async buildings(location: GeoPoint, options: SourceOptions = {}) {
      const data = await requestJson(
        "nyc",
        buildingsUrl(location, config.radius, config.buildingsLayer),
        { headers: { Accept: "application/geo+json, application/json" } },
        { ...options, ...(config.gapMs !== undefined ? { gapMs: config.gapMs } : {}) },
      );
      return parseBuildings(data);
    },
  };
}
