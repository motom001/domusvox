import { requestJson, type FetchLike, type RegionPackage, type SiteSource } from "@domusvox/core";
import { createOsmSource } from "@domusvox/osm";
import { newOrleansPackage } from "@domusvox/new-orleans/manifest";
import { nycPackage } from "@domusvox/nyc/manifest";
import { sachsenPackage } from "@domusvox/sachsen/manifest";
import { usgsPackage } from "@domusvox/usgs/manifest";

/**
 * The regional data packages the assistant can offer (#299). OpenStreetMap is
 * built in; these are offered once an address in their region is found, and
 * loaded only after a yes.
 */
export const CATALOGUE: readonly RegionPackage[] = [
  sachsenPackage,
  nycPackage,
  newOrleansPackage,
  usgsPackage,
];

/**
 * Which data sources the setup assistant asks (#91). By default all of them,
 * picked by region (D45); under "Advanced" people can switch single sources off
 * and name their own Overpass server. Kept in this browser only.
 */
export interface SourceSettings {
  /** Ids of sources that are switched off. */
  readonly off: readonly string[];
  /** Regional packages the person said yes to (#299): loaded on every visit. */
  readonly accepted?: readonly string[] | undefined;
  /** Regional packages the person said no to: not offered again. */
  readonly declined?: readonly string[] | undefined;
  /** Own Overpass server, e.g. on a NAS next to Home Assistant. */
  readonly overpassUrl?: string | undefined;
}

export const DEFAULT_SOURCES: SourceSettings = { off: [] };
const KEY = "domusvox.sources";

export function loadSourceSettings(): SourceSettings {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (typeof stored !== "object" || stored === null) return DEFAULT_SOURCES;
    const { off, overpassUrl, accepted, declined } = stored as Record<string, unknown>;
    const ids = (value: unknown) =>
      Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
    return {
      off: ids(off),
      ...(Array.isArray(accepted) ? { accepted: ids(accepted) } : {}),
      ...(Array.isArray(declined) ? { declined: ids(declined) } : {}),
      ...(typeof overpassUrl === "string" && isServerUrl(overpassUrl) ? { overpassUrl } : {}),
    };
  } catch {
    return DEFAULT_SOURCES;
  }
}

export function saveSourceSettings(settings: SourceSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage blocked: the settings last for this visit only.
  }
}

/** True for an http(s) address without user name or password. */
export function isServerUrl(text: string): boolean {
  try {
    const url = new URL(text.trim());
    return (
      (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password
    );
  } catch {
    return false;
  }
}

/** The Overpass cache of the DomusVox server this page came from (#209). */
export const SERVER_OVERPASS = "./api/overpass";

/** Says yes to a regional package: loaded from now on, no longer declined. */
export function acceptPackage(settings: SourceSettings, id: string): SourceSettings {
  return {
    ...settings,
    off: settings.off.filter((other) => other !== id),
    accepted: [...(settings.accepted ?? []).filter((other) => other !== id), id],
    declined: (settings.declined ?? []).filter((other) => other !== id),
  };
}

/** Says no to a regional package: not loaded and not offered again. */
export function declinePackage(settings: SourceSettings, id: string): SourceSettings {
  return {
    ...settings,
    accepted: (settings.accepted ?? []).filter((other) => other !== id),
    declined: [...(settings.declined ?? []).filter((other) => other !== id), id],
  };
}

const loading = new Map<string, Promise<SiteSource>>();

/**
 * Loads the accepted regional packages, each once per visit. A package that
 * fails to load is left out (and tried again next time).
 */
export async function loadPackages(
  ids: readonly string[],
  catalogue: readonly RegionPackage[] = CATALOGUE,
): Promise<SiteSource[]> {
  const loaded = await Promise.all(
    catalogue
      .filter((pack) => ids.includes(pack.id))
      .map((pack) => {
        let source = loading.get(pack.id);
        if (!source) {
          source = pack.load();
          loading.set(pack.id, source);
          source.catch(() => loading.delete(pack.id));
        }
        return source.then(
          (s): SiteSource | undefined => s,
          () => undefined,
        );
      }),
  );
  return loaded.filter((s): s is SiteSource => s !== undefined);
}

/**
 * Every data source the assistant asks: OpenStreetMap with the person's own Overpass
 * server, and the regional packages loaded after a yes (#299). When the DomusVox
 * server keeps Overpass answers (#209), the assistant
 * asks it instead of the public servers: the server asks them, keeps the answer
 * and still has it when they are busy. An own Overpass server is asked directly.
 */
export function buildSources(
  settings: SourceSettings,
  serverCache = false,
  packages: readonly SiteSource[] = [],
): SiteSource[] {
  const own = settings.overpassUrl?.trim();
  const osm =
    own && isServerUrl(own)
      ? { overpassUrl: own }
      : serverCache
        ? // The server tries the public servers in turn, so give it time and do not hedge.
          { overpassUrl: SERVER_OVERPASS, timeoutMs: 70_000, hedgeMs: 70_000, gapMs: 0 }
        : {};
  return [createOsmSource(osm), ...packages];
}

/**
 * True when the DomusVox server this page came from keeps Overpass answers.
 * A static copy (the demo on GitHub Pages) has no /api, so this is false there.
 */
export async function hasServerCache(
  fetch: typeof globalThis.fetch = globalThis.fetch.bind(globalThis),
): Promise<boolean> {
  try {
    const response = await fetch(SERVER_OVERPASS, { headers: { Accept: "application/json" } });
    if (!response.ok) return false;
    const data = (await response.json()) as { cache?: unknown } | null;
    return data?.cache === true;
  } catch {
    return false;
  }
}

/** Asks an Overpass server a tiny question to see whether it answers. */
export async function checkOverpass(url: string, fetch?: FetchLike): Promise<boolean> {
  try {
    const data = await requestJson(
      "osm",
      url.trim(),
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          data: "[out:json][timeout:5];node(0,0,0.0001,0.0001);out count;",
        }).toString(),
      },
      { gapMs: 0, ...(fetch ? { fetch } : {}) },
    );
    return typeof data === "object" && data !== null && "elements" in data;
  } catch {
    return false;
  }
}
