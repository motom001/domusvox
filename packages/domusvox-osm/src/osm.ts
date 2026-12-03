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
import { overpassQuery } from "./query.ts";
import { OPENFREEMAP_STYLE, tileBuildings } from "./tiles.ts";

export { overpassQuery } from "./query.ts";
export { OPENFREEMAP_STYLE, TILES_ATTRIBUTION, buildingsInTile, tilesAround } from "./tiles.ts";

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
  /** How long to wait for one Overpass server at most, in ms (default 15000). */
  readonly timeoutMs?: number;
  /**
   * After this many ms without an answer, the next Overpass server is asked as
   * well, and the first answer wins (default 5000).
   */
  readonly hedgeMs?: number;
  /**
   * When every Overpass server is busy, ask again this many times, waiting
   * longer each time (exponential backoff, as the servers ask; default 2).
   */
  readonly retries?: number;
  /** The first wait before asking again, in ms; it doubles each time (default 5000). */
  readonly backoffMs?: number;
  /**
   * When every Overpass server fails, take the buildings from the vector tiles of
   * this map style instead (#324). Defaults to OpenFreeMap; false switches it off.
   */
  readonly tilesStyleUrl?: string | false;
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

  const tilesStyle =
    config.tilesStyleUrl === false ? undefined : (config.tilesStyleUrl ?? OPENFREEMAP_STYLE);

  // The answer for the last position, also while it is still on its way: buildings
  // and roads are asked for at the same time and share one request.
  let last: { key: string; data: Promise<unknown> } | undefined;

  return {
    id: "osm",
    name: "OpenStreetMap",
    regions: ["*"],
    attribution: OSM_ATTRIBUTION,
    sends: {
      en: "The address you type goes to OpenStreetMap (Nominatim), then the rough position to Overpass to fetch the buildings around it. If every Overpass server is busy, the map tile around the position is loaded from OpenFreeMap instead. If you use your position, it goes to Nominatim to tell the country and state.",
      de: "Die eingegebene Adresse geht an OpenStreetMap (Nominatim), danach die ungefähre Position an Overpass, um die Gebäude ringsum zu holen. Sind alle Overpass-Server ausgelastet, wird stattdessen die Kartenkachel rund um die Position von OpenFreeMap geladen. Nutzt du deine Position, geht sie an Nominatim, um Land und Bundesland zu erkennen.",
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

    async reverse(location: GeoPoint, options: SourceOptions = {}) {
      const params = new URLSearchParams({
        lat: location.lat.toFixed(6),
        lon: location.lon.toFixed(6),
        format: "jsonv2",
        addressdetails: "1",
        zoom: "18",
        ...(options.language ? { "accept-language": options.language } : {}),
      });
      const data = await requestJson(
        "osm",
        `${nominatim}/reverse?${params.toString()}`,
        { headers: headers() },
        polite(options),
      );
      if (isObject(data) && "error" in data) return undefined;
      const [match] = parseNominatim([data]);
      // Buildings are looked for around the device's position, not the address point.
      return match ? { ...match, location } : undefined;
    },

    async buildings(location: GeoPoint, options: SourceOptions = {}) {
      const data = await surroundings(location, options);
      return data instanceof FromTiles ? data.buildings : parseOverpass(data);
    },

    async roads(location: GeoPoint, options: SourceOptions = {}) {
      const data = await surroundings(location, options);
      // Map tiles carry roads too, but cut and simplified: no street side from them.
      return data instanceof FromTiles ? [] : parseRoads(data);
    },
  };

  /** One Overpass request for buildings and roads; the answer is kept for the same position. */
  function surroundings(location: GeoPoint, options: SourceOptions): Promise<unknown> {
    const key = `${location.lat.toFixed(6)},${location.lon.toFixed(6)}`;
    if (last?.key !== key) {
      const data = askWithBackoff(location, options);
      last = { key, data };
      // A failed answer is not kept, so the next try asks again.
      data.catch(() => {
        if (last?.data === data) last = undefined;
      });
    }
    return last.data;
  }

  /** Asks all servers; if all are busy, waits and asks again, longer each time. */
  async function askWithBackoff(location: GeoPoint, options: SourceOptions): Promise<unknown> {
    let wait = config.backoffMs ?? 5_000;
    for (let attempt = 0; ; attempt++) {
      try {
        return await ask(location, options);
      } catch (error) {
        if (!(error instanceof SiteSourceError)) throw error;
        if (attempt === 0 && tilesStyle) {
          // Every Overpass server failed: the same data from map tiles (#324).
          options.onFallback?.({
            source: "osm",
            from: hostOf(overpass[overpass.length - 1] ?? ""),
            to: hostOf(tilesStyle),
            reason: error.code,
            tiles: true,
          });
          try {
            const buildings = await tileBuildings(
              tilesStyle,
              location,
              config.radius ?? 60,
              options,
            );
            if (buildings.length) return new FromTiles(buildings);
          } catch (tileError) {
            if ((tileError as { name?: string } | undefined)?.name === "AbortError") {
              throw tileError;
            }
            // The tiles failed as well: back to waiting for Overpass.
          }
        }
        if (attempt >= (config.retries ?? 2)) throw error;
        options.onRetry?.({ source: "osm", waitMs: wait, code: error.code });
        await new Promise((resolve) => setTimeout(resolve, wait));
        wait *= 2;
      }
    }
  }

  /**
   * Asks the Overpass servers in turn: the next one is asked when one fails or
   * has not answered within a few seconds, and the first good answer wins.
   * Every server's error is kept for support.
   */
  function ask(location: GeoPoint, options: SourceOptions): Promise<unknown> {
    const body = new URLSearchParams({
      data: overpassQuery(location, config.radius ?? 60),
    }).toString();
    const errors: string[] = [];
    let code: SiteSourceError["code"] = "unavailable";
    return new Promise((resolve, reject) => {
      let done = false;
      let next = 0;
      let running = 0;
      const finish = () => {
        if (!done && running === 0 && next >= overpass.length) {
          done = true;
          reject(
            new SiteSourceError(
              code,
              "osm",
              errors.filter(Boolean).join("; ") || "no Overpass server",
            ),
          );
        }
      };
      /** Asks the next server, and says why when it is not the first one. */
      const start = (reason?: SiteSourceError["code"] | "slow") => {
        if (done || next >= overpass.length) return;
        const i = next++;
        const url = overpass[i] ?? "";
        const host = hostOf(url);
        if (i > 0 && reason) {
          options.onFallback?.({
            source: "osm",
            from: hostOf(overpass[i - 1] ?? ""),
            to: host,
            reason,
          });
        }
        running++;
        const hedge = setTimeout(() => {
          start("slow");
        }, config.hedgeMs ?? 5_000);
        within(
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
          config.timeoutMs ?? 15_000,
        )
          .then((data) => {
            parseOverpass(data); // checks the shape before it is kept
            if (!done) {
              done = true;
              resolve(data);
            }
          })
          .catch((error: unknown) => {
            if (!(error instanceof SiteSourceError)) {
              if (!done) {
                done = true;
                reject(error instanceof Error ? error : new Error(String(error)));
              }
              return;
            }
            const prefix = "osm: ";
            const message = error.message.startsWith(prefix)
              ? error.message.slice(prefix.length)
              : error.message;
            errors[i] = `${host}: ${message}`;
            code = error.code;
            start(error.code);
          })
          .finally(() => {
            clearTimeout(hedge);
            running--;
            finish();
          });
      };
      start();
    });
  }
}

/** Buildings taken from map tiles because Overpass was busy (#324). */
class FromTiles {
  constructor(readonly buildings: BuildingCandidate[]) {}
}
