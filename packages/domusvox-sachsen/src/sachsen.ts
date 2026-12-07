import {
  SiteSourceError,
  pointInPolygon,
  roofShapeOf,
  requestText,
  toLocalMetres,
  type Attribution,
  type BuildingCandidate,
  type GeoBox,
  type GeoPoint,
  type NumberedParcel,
  type SiteSource,
  type SourceOptions,
} from "@domusvox/core";
import { SACHSEN_NAME, SACHSEN_SENDS } from "./manifest.ts";

/**
 * Official data of the Free State of Saxony from GeoSN: building outlines and
 * parcels from the land register (ALKIS, simplified schema), through the open
 * ALKIS web feature service. Free of charge with the source named.
 */
export const GEOSN_ATTRIBUTION: Attribution = {
  source: "GeoSN",
  licence: "dl-de/by-2.0",
  text: "© Staatsbetrieb Geobasisinformation und Vermessung Sachsen (GeoSN)",
  url: "https://www.govdata.de/dl-de/by-2-0",
};

/** Aerial photos of Saxony, 20 cm per pixel (DOP20 RGB), as an open WMS. */
export const DOP_WMS = "https://geodienste.sachsen.de/wms_geosn_dop-rgb/guest";

/** The credit the aerial photos ask for: "Geodaten Sachsen". */
export const DOP_ATTRIBUTION: Attribution = {
  source: "GeoSN",
  licence: "dl-de/by-2.0",
  text: "Luftbild: Geodaten Sachsen (GeoSN), dl-de/by-2.0",
  url: "https://www.govdata.de/dl-de/by-2-0",
};

/**
 * A GetMap address for the aerial photo of a box (WMS 1.3.0, EPSG:4326, so
 * the box is given latitude first). At most 4096 pixels a side.
 */
export function aerialUrl(
  box: GeoBox,
  width: number,
  height: number,
  wms: string = DOP_WMS,
): string {
  const size = (n: number) => String(Math.max(1, Math.min(4096, Math.round(n))));
  const f = (n: number) => n.toFixed(7);
  const params = new URLSearchParams({
    SERVICE: "WMS",
    VERSION: "1.3.0",
    REQUEST: "GetMap",
    LAYERS: "sn_dop_020",
    STYLES: "",
    CRS: "EPSG:4326",
    BBOX: [f(box.south), f(box.west), f(box.north), f(box.east)].join(","),
    WIDTH: size(width),
    HEIGHT: size(height),
    FORMAT: "image/jpeg",
  });
  return `${wms}?${params.toString()}`;
}

export const ALKIS_WFS = "https://geodienste.sachsen.de/aaa/public_alkis/vereinf/wfs";
const NAMESPACE = "http://repository.gdi-de.org/schemas/adv/produkt/alkis-vereinfacht/2.0";
/** ETRS89 in degrees; for a house the same as GPS (WGS 84). Axis order: latitude, longitude. */
const CRS = "urn:ogc:def:crs:EPSG::4258";

export interface SachsenOptions {
  /** The aerial photo WMS; defaults to the public GeoSN DOP20 service. */
  readonly dopUrl?: string;
  /** The ALKIS WFS; defaults to the public GeoSN service. */
  readonly wfsUrl?: string;
  /** Half the side of the search box around the address, in metres. */
  readonly radius?: number;
  /** Minimum gap between requests in ms (default 1000). */
  readonly gapMs?: number;
}

/** The text inside the first element with this tag name, or undefined. */
function tagText(xml: string, tag: string): string | undefined {
  const open = xml.indexOf(`<${tag}`);
  if (open < 0) return undefined;
  const start = xml.indexOf(">", open);
  const end = xml.indexOf(`</${tag}>`, start);
  if (start < 0 || end < 0) return undefined;
  return xml.slice(start + 1, end).trim();
}

/** Splits a GML answer into its features (WFS 2.0 members). */
function members(xml: string): string[] {
  const parts = xml.split("<wfs:member");
  return parts.slice(1).map((part) => part.slice(0, part.indexOf("</wfs:member>")));
}

/** The outer ring of the first polygon of a feature, as positions (latitude, longitude order). */
export function exteriorRing(feature: string): GeoPoint[] {
  const exterior = feature.indexOf("<gml:exterior");
  if (exterior < 0) return [];
  const list = tagText(feature.slice(exterior), "gml:posList");
  if (!list) return [];
  const numbers = list.split(/\s+/).map(Number);
  if (numbers.some((n) => !Number.isFinite(n)) || numbers.length % 2 !== 0) return [];
  const points: GeoPoint[] = [];
  for (let i = 0; i + 1 < numbers.length; i += 2) {
    points.push({ lat: numbers[i] ?? 0, lon: numbers[i + 1] ?? 0 });
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (first && last && points.length > 1 && first.lat === last.lat && first.lon === last.lon) {
    points.pop();
  }
  return points;
}

function featureId(feature: string): string | undefined {
  const at = feature.indexOf('gml:id="');
  if (at < 0) return undefined;
  const start = at + 'gml:id="'.length;
  return feature.slice(start, feature.indexOf('"', start));
}

function checkAnswer(xml: string): void {
  if (xml.includes("ExceptionReport")) {
    throw new SiteSourceError(
      "unavailable",
      "sachsen",
      tagText(xml, "ows:ExceptionText") ?? "WFS error",
    );
  }
  if (!xml.includes("FeatureCollection")) {
    throw new SiteSourceError("bad-response", "sachsen", "expected a feature collection");
  }
}

/** Land use that is a road, path or square, as the ALKIS simplified schema names it. */
const STREET_USES = ["Straßenverkehr", "Platz"];
/** Paths count only where no street is near, so a footpath behind the house is not its street. */
const PATH_USES = ["Weg"];

/**
 * Reads road areas (ave:Nutzung of a road use) from a GML answer of the ALKIS
 * WFS, as outlines. Their edges tell which side of the house faces the street.
 */
export function parseRoadAreas(xml: string): GeoPoint[][] {
  checkAnswer(xml);
  const uses = members(xml)
    .filter((feature) => feature.includes("Nutzung"))
    .map((feature) => ({
      feature,
      // The use is a plain text value; only whole values count ("Weg", not "Wegerecht").
      values: feature
        .split("<")
        .map((part) => part.slice(part.indexOf(">") + 1).trim())
        .filter((value) => value !== ""),
    }));
  const streets = uses.filter(({ values }) => values.some((v) => STREET_USES.includes(v)));
  const roads =
    streets.length > 0
      ? streets
      : uses.filter(({ values }) => values.some((v) => PATH_USES.includes(v)));
  return roads
    .map(({ feature }) => feature)
    .map(exteriorRing)
    .filter((ring) => ring.length >= 3)
    .map((ring) => {
      const first = ring[0];
      return first ? [...ring, first] : ring; // closed, so every edge counts
    });
}

/** Reads buildings (ave:GebaeudeBauwerk) from a GML answer of the ALKIS WFS. */
export function parseBuildings(xml: string): BuildingCandidate[] {
  checkAnswer(xml);
  const candidates: BuildingCandidate[] = [];
  for (const feature of members(xml)) {
    if (!feature.includes("GebaeudeBauwerk")) continue;
    const outline = exteriorRing(feature);
    if (outline.length < 3) continue;
    // Floors above ground, if the land register has them.
    const levels = Number(tagText(feature, "ave:anzahlgs"));
    // The roof shape, where the land register has it (word or AX_Dachform code).
    const roof = roofShapeOf(tagText(feature, "ave:dachform"));
    candidates.push({
      id: `sachsen:${featureId(feature) ?? String(candidates.length)}`,
      outline,
      attribution: GEOSN_ATTRIBUTION,
      ...(Number.isFinite(levels) && levels > 0 ? { levels } : {}),
      ...(roof ? { roof } : {}),
    });
  }
  return candidates;
}

/** Reads parcel outlines (ave:Flurstueck) from a GML answer of the ALKIS WFS. */
export function parseParcels(xml: string): GeoPoint[][] {
  return parseNumberedParcels(xml).map((p) => p.ring);
}

/**
 * Reads parcels (ave:Flurstueck) with their numbers, as the land register
 * writes them: numerator and denominator (flstnrzae, flstnrnen), e.g. "123/4".
 */
export function parseNumberedParcels(xml: string): NumberedParcel[] {
  checkAnswer(xml);
  return members(xml)
    .filter((feature) => feature.includes("Flurstueck"))
    .flatMap((feature) => {
      const ring = exteriorRing(feature);
      if (ring.length < 3) return [];
      const numerator = tagText(feature, "ave:flstnrzae")?.replace(/^0+(?=\d)/, "");
      const denominator = tagText(feature, "ave:flstnrnen")?.replace(/^0+(?=\d)/, "");
      const number = numerator
        ? denominator
          ? `${numerator}/${denominator}`
          : numerator
        : numberFromKey(tagText(feature, "ave:flstkennz"));
      return [number ? { ring, number } : { ring }];
    });
}

/**
 * The parcel number from the parcel identifier (Flurstückskennzeichen, #550),
 * where the numerator and denominator are not given on their own: land (2),
 * district (4), field (3), numerator (5), denominator (4), e.g.
 * "141234001001230004__" is "123/4". Underscores fill empty places.
 */
export function numberFromKey(key: string | undefined): string | undefined {
  const k = key?.trim();
  if (!k || k.length < 14) return undefined;
  const numerator = k
    .slice(9, 14)
    .replace(/_/g, "")
    .replace(/^0+(?=\d)/, "");
  if (!/^\d+$/.test(numerator) || numerator === "0") return undefined;
  const denominator = k
    .slice(14, 18)
    .replace(/_/g, "")
    .replace(/^0+(?=\d)/, "");
  return /^\d+$/.test(denominator) && denominator !== "0"
    ? `${numerator}/${denominator}`
    : numerator;
}

/** A box of ± radius metres around a point, as the WFS BBOX parameter (lat/lon order). */
export function bbox(location: GeoPoint, radius: number): string {
  const r = Math.min(Math.max(radius, 5), 150);
  const dLat = r / 111_320;
  const dLon = r / (111_320 * Math.cos((location.lat * Math.PI) / 180));
  const f = (n: number) => n.toFixed(6);
  return [
    f(location.lat - dLat),
    f(location.lon - dLon),
    f(location.lat + dLat),
    f(location.lon + dLon),
    CRS,
  ].join(",");
}

/** The GetFeature URL for one feature type around a point. */
export function getFeatureUrl(
  wfs: string,
  typeName: "ave:GebaeudeBauwerk" | "ave:Flurstueck" | "ave:Nutzung",
  location: GeoPoint,
  radius: number,
): string {
  const params = new URLSearchParams({
    SERVICE: "WFS",
    VERSION: "2.0.0",
    REQUEST: "GetFeature",
    TYPENAMES: typeName,
    NAMESPACES: `xmlns(ave,${NAMESPACE})`,
    SRSNAME: CRS,
    BBOX: bbox(location, radius),
    COUNT: "100",
  });
  return `${wfs}?${params.toString()}`;
}

/** True if a parcel contains the location. */
const contains = (ring: readonly GeoPoint[], location: GeoPoint) =>
  pointInPolygon({ x: 0, y: 0 }, toLocalMetres(ring, location));

/** Saxony (DE-SN) as a site source: official outlines and parcels, no address search. */
export function createSachsenSource(config: SachsenOptions = {}): SiteSource {
  const wfs = config.wfsUrl ?? ALKIS_WFS;
  /** The parcels around a location with their numbers, the one at the location first. */
  const numbered = async (
    location: GeoPoint,
    options: SourceOptions = {},
  ): Promise<NumberedParcel[]> => {
    const xml = await get(getFeatureUrl(wfs, "ave:Flurstueck", location, 40), options);
    const all = parseNumberedParcels(xml);
    // A crowded box may leave out the parcel under the house: ask a small box then.
    const own =
      all.find((p) => contains(p.ring, location)) ??
      parseNumberedParcels(
        await get(getFeatureUrl(wfs, "ave:Flurstueck", location, 10), options),
      ).find((p) => contains(p.ring, location));
    return own ? [own, ...all.filter((p) => !contains(p.ring, location))] : [];
  };
  const polite = (options: SourceOptions) => ({
    ...options,
    ...(config.gapMs !== undefined ? { gapMs: config.gapMs } : {}),
  });
  const get = (url: string, options: SourceOptions) =>
    requestText(
      "sachsen",
      url,
      { headers: { Accept: "application/gml+xml, text/xml" } },
      polite(options),
    );

  return {
    id: "sachsen",
    name: SACHSEN_NAME,
    regions: ["DE-SN"],
    attribution: GEOSN_ATTRIBUTION,
    aerial: {
      url: (box, width, height) => aerialUrl(box, width, height, config.dopUrl),
      attribution: DOP_ATTRIBUTION,
      age: {
        en: "Saxony is photographed from the air every few years, so the picture may be a little out of date.",
        de: "Sachsen wird alle paar Jahre aus der Luft fotografiert; das Bild kann also etwas älter sein.",
      },
    },
    sends: SACHSEN_SENDS,

    async buildings(location: GeoPoint, options: SourceOptions = {}) {
      const xml = await get(
        getFeatureUrl(wfs, "ave:GebaeudeBauwerk", location, config.radius ?? 60),
        options,
      );
      return parseBuildings(xml);
    },

    async roads(location: GeoPoint, options: SourceOptions = {}) {
      const xml = await get(
        getFeatureUrl(wfs, "ave:Nutzung", location, config.radius ?? 60),
        options,
      );
      return parseRoadAreas(xml);
    },

    async parcel(location: GeoPoint, options: SourceOptions = {}) {
      const xml = await get(getFeatureUrl(wfs, "ave:Flurstueck", location, 10), options);
      return parseParcels(xml).find((ring) => contains(ring, location));
    },

    async parcels(location: GeoPoint, options: SourceOptions = {}) {
      return (await numbered(location, options)).map((p) => p.ring);
    },

    numberedParcels: numbered,
  };
}
