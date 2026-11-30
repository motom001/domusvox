import {
  SiteSourceError,
  requestJson,
  type AddressMatch,
  type Attribution,
  type BuildingCandidate,
  type GeoPoint,
  type SiteSource,
  type SourceOptions,
} from "@domusvox/core";

export const OSM_ATTRIBUTION: Attribution = {
  source: "OpenStreetMap",
  licence: "ODbL-1.0",
  text: "© OpenStreetMap contributors",
  url: "https://www.openstreetmap.org/copyright",
};

export interface OsmOptions {
  /** Nominatim server, e.g. your own. Defaults to the public OpenStreetMap one. */
  readonly nominatimUrl?: string;
  /**
   * Overpass servers, tried in order until one answers. Defaults to the public
   * overpass-api.de, then the public instances of private.coffee and kumi.systems.
   */
  readonly overpassUrl?: string | readonly string[];
  /**
   * Sent as User-Agent from servers, as the Nominatim usage policy asks. Browsers
   * send their own and a Referer, so leave it out there.
   */
  readonly userAgent?: string;
  /** Search radius around the address for buildings, in metres. */
  readonly radius?: number;
  /** Minimum gap between requests to the same server in ms (default 1000). */
  readonly gapMs?: number;
  /** How long to wait for one Overpass server before asking the next, in ms (default 25000). */
  readonly timeoutMs?: number;
}

const NOMINATIM = "https://nominatim.openstreetmap.org";
const OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

/** The host of a URL, for messages that say which server failed. */
function hostOf(url: string): string {
  const rest = url.includes("://") ? url.slice(url.indexOf("://") + 3) : url;
  const ends = ["/", "?", "#"].map((c) => rest.indexOf(c)).filter((i) => i >= 0);
  return ends.length === 0 ? rest : rest.slice(0, Math.min(...ends));
}

/** Rejects with a network error if the promise takes longer than `ms`. */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new SiteSourceError("network", "osm", `no answer within ${String(ms)} ms`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;

/** Reads a number such as "12", "12.5 m" or "12,5" as OSM tags write them. */
export function osmNumber(value: unknown): number | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  const unit = raw.toLowerCase().endsWith("m") ? raw.slice(0, -1).trimEnd() : raw;
  const cleaned = unit.replace(",", ".");
  // Number("") is 0 and Number("1e3") is 1000; only plain decimals count.
  if (cleaned === "" || /[^\d.]/.test(cleaned)) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Turns Nominatim search results into address matches. */
export function parseNominatim(data: unknown): AddressMatch[] {
  if (!Array.isArray(data)) throw new SiteSourceError("bad-response", "osm", "expected a list");
  const matches: AddressMatch[] = [];
  for (const item of data) {
    if (!isObject(item)) continue;
    const lat = Number(item.lat);
    const lon = Number(item.lon);
    const label = text(item.display_name);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !label) continue;
    const address = isObject(item.address) ? item.address : {};
    const country = text(address.country_code)?.toUpperCase();
    const region = text(address["ISO3166-2-lvl4"]);
    const type = text(item.osm_type);
    const id =
      typeof item.osm_id === "number" || typeof item.osm_id === "string" ? item.osm_id : "";
    matches.push({
      id: `osm:${type ?? "place"}/${String(id)}`,
      label,
      location: { lat, lon },
      ...(country ? { country } : {}),
      ...(region ? { region } : {}),
    });
  }
  return matches;
}

const point = (v: unknown): GeoPoint | undefined =>
  isObject(v) && typeof v.lat === "number" && typeof v.lon === "number"
    ? { lat: v.lat, lon: v.lon }
    : undefined;

function ring(geometry: unknown): GeoPoint[] {
  if (!Array.isArray(geometry)) return [];
  const points = geometry.map(point).filter((p): p is GeoPoint => p !== undefined);
  const first = points[0];
  const last = points[points.length - 1];
  if (first && last && points.length > 1 && first.lat === last.lat && first.lon === last.lon) {
    points.pop();
  }
  return points;
}

/** The outer ring of a building relation: its longest closed outer member. */
function relationOuter(members: unknown): GeoPoint[] {
  if (!Array.isArray(members)) return [];
  let best: GeoPoint[] = [];
  for (const member of members) {
    if (!isObject(member) || member.role !== "outer") continue;
    const outline = ring(member.geometry);
    if (outline.length > best.length) best = outline;
  }
  return best;
}

/** Turns an Overpass answer (`out body geom`) into building candidates. */
export function parseOverpass(data: unknown): BuildingCandidate[] {
  if (!isObject(data) || !Array.isArray(data.elements)) {
    throw new SiteSourceError("bad-response", "osm", "expected elements");
  }
  const candidates: BuildingCandidate[] = [];
  for (const element of data.elements) {
    if (!isObject(element)) continue;
    const tags = isObject(element.tags) ? element.tags : {};
    if (!text(tags.building) || tags.building === "no") continue;
    const outline =
      element.type === "relation" ? relationOuter(element.members) : ring(element.geometry);
    if (outline.length < 3) continue;
    const height = osmNumber(tags.height);
    const levels = osmNumber(tags["building:levels"]);
    const roof = text(tags["roof:shape"]);
    const label = text(tags["addr:housenumber"]);
    candidates.push({
      id: `osm:${String(element.type)}/${String(element.id)}`,
      outline,
      attribution: OSM_ATTRIBUTION,
      ...(label ? { label } : {}),
      ...(height ? { height } : {}),
      ...(levels ? { levels } : {}),
      ...(roof ? { roof } : {}),
    });
  }
  return candidates;
}

/** The Overpass query for all buildings within a radius around a point. */
export function overpassQuery(location: GeoPoint, radius: number): string {
  const r = Math.round(Math.min(Math.max(radius, 5), 200));
  const at = `${location.lat.toFixed(6)},${location.lon.toFixed(6)}`;
  const around = `(around:${String(r)},${at})`;
  // Buildings, and the roads people live on, to tell the street side of the house.
  return `[out:json][timeout:20];(way["building"]${around};relation["building"]${around};way["highway"~"^(residential|living_street|unclassified|tertiary|secondary|primary|pedestrian|service)$"]${around};);out body geom;`;
}

/** Roads in an Overpass answer, as lines of positions. */
export function parseRoads(data: unknown): GeoPoint[][] {
  if (!isObject(data) || !Array.isArray(data.elements)) {
    throw new SiteSourceError("bad-response", "osm", "expected elements");
  }
  const roads: GeoPoint[][] = [];
  for (const element of data.elements) {
    if (!isObject(element) || element.type !== "way") continue;
    const tags = isObject(element.tags) ? element.tags : {};
    if (!text(tags.highway) || text(tags.building)) continue;
    const line = Array.isArray(element.geometry)
      ? element.geometry.map(point).filter((p): p is GeoPoint => p !== undefined)
      : [];
    if (line.length >= 2) roads.push(line);
  }
  return roads;
}

/**
 * OpenStreetMap as a site source, worldwide: Nominatim for the address,
 * Overpass for the building outlines around it.
 */
export function createOsmSource(config: OsmOptions = {}): SiteSource {
  let nominatim = config.nominatimUrl ?? NOMINATIM;
  while (nominatim.endsWith("/")) nominatim = nominatim.slice(0, -1);
  const overpass =
    typeof config.overpassUrl === "string"
      ? [config.overpassUrl]
      : (config.overpassUrl ?? OVERPASS);
  const headers = (extra: Record<string, string> = {}) => ({
    Accept: "application/json",
    ...(config.userAgent ? { "User-Agent": config.userAgent } : {}),
    ...extra,
  });
  const polite = (options: SourceOptions) => ({
    ...options,
    ...(config.gapMs !== undefined ? { gapMs: config.gapMs } : {}),
  });

  // The answer for the last position, also while it is still on its way: buildings
  // and roads are asked for at the same time and share one request.
  let last: { key: string; data: Promise<unknown> } | undefined;

  return {
    id: "osm",
    name: "OpenStreetMap",
    regions: ["*"],
    attribution: OSM_ATTRIBUTION,
    sends: {
      en: "The address you type goes to OpenStreetMap (Nominatim), then the rough position to Overpass to fetch the buildings around it.",
      de: "Die eingegebene Adresse geht an OpenStreetMap (Nominatim), danach die ungefähre Position an Overpass, um die Gebäude ringsum zu holen.",
    },

    async searchAddress(query: string, options: SourceOptions = {}) {
      const q = query.trim().slice(0, 200);
      if (q.length < 3) return [];
      const params = new URLSearchParams({
        q,
        format: "jsonv2",
        addressdetails: "1",
        limit: "5",
        ...(options.language ? { "accept-language": options.language } : {}),
      });
      const data = await requestJson(
        "osm",
        `${nominatim}/search?${params.toString()}`,
        { headers: headers() },
        polite(options),
      );
      return parseNominatim(data);
    },

    async buildings(location: GeoPoint, options: SourceOptions = {}) {
      return parseOverpass(await surroundings(location, options));
    },

    async roads(location: GeoPoint, options: SourceOptions = {}) {
      return parseRoads(await surroundings(location, options));
    },
  };

  /** One Overpass request for buildings and roads; the answer is kept for the same position. */
  function surroundings(location: GeoPoint, options: SourceOptions): Promise<unknown> {
    const key = `${location.lat.toFixed(6)},${location.lon.toFixed(6)}`;
    if (last?.key !== key) {
      const data = ask(location, options);
      last = { key, data };
      // A failed answer is not kept, so the next try asks again.
      data.catch(() => {
        if (last?.data === data) last = undefined;
      });
    }
    return last.data;
  }

  async function ask(location: GeoPoint, options: SourceOptions): Promise<unknown> {
    const body = new URLSearchParams({
      data: overpassQuery(location, config.radius ?? 60),
    }).toString();
    // Public Overpass servers are often busy or refuse some networks; the next one
    // is asked if one does not answer. Every server's error is kept for support.
    const errors: string[] = [];
    let code: SiteSourceError["code"] = "unavailable";
    for (const url of overpass) {
      const host = hostOf(url);
      try {
        const data = await within(
          requestJson(
            "osm",
            url,
            {
              method: "POST",
              headers: headers({ "Content-Type": "application/x-www-form-urlencoded" }),
              body,
            },
            polite(options),
          ),
          config.timeoutMs ?? 25_000,
        );
        parseOverpass(data); // checks the shape before it is kept
        return data;
      } catch (error) {
        if (!(error instanceof SiteSourceError)) throw error;
        const prefix = "osm: ";
        const message = error.message.startsWith(prefix)
          ? error.message.slice(prefix.length)
          : error.message;
        errors.push(`${host}: ${message}`);
        code = error.code;
      }
    }
    throw new SiteSourceError(code, "osm", errors.join("; ") || "no Overpass server");
  }
}
