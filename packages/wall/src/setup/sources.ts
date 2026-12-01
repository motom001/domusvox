import { requestJson, type FetchLike, type SiteSource } from "@domusvox/core";
import { createOsmSource } from "@domusvox/osm";
import { createSachsenSource } from "@domusvox/sachsen";

/**
 * Which data sources the setup assistant asks (#91). By default all of them,
 * picked by region (D45); under "Advanced" people can switch single sources off
 * and name their own Overpass server. Kept in this browser only.
 */
export interface SourceSettings {
  /** Ids of sources that are switched off. */
  readonly off: readonly string[];
  /** Own Overpass server, e.g. on a NAS next to Home Assistant. */
  readonly overpassUrl?: string | undefined;
}

export const DEFAULT_SOURCES: SourceSettings = { off: [] };
const KEY = "domusvox.sources";

export function loadSourceSettings(): SourceSettings {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (typeof stored !== "object" || stored === null) return DEFAULT_SOURCES;
    const { off, overpassUrl } = stored as Record<string, unknown>;
    return {
      off: Array.isArray(off) ? off.filter((id): id is string => typeof id === "string") : [],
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

/**
 * Every data source package the assistant knows, with the person's own Overpass
 * server. When the DomusVox server keeps Overpass answers (#209), the assistant
 * asks it instead of the public servers: the server asks them, keeps the answer
 * and still has it when they are busy. An own Overpass server is asked directly.
 */
export function buildSources(settings: SourceSettings, serverCache = false): SiteSource[] {
  const own = settings.overpassUrl?.trim();
  const osm =
    own && isServerUrl(own)
      ? { overpassUrl: own }
      : serverCache
        ? // The server tries the public servers in turn, so give it time and do not hedge.
          { overpassUrl: SERVER_OVERPASS, timeoutMs: 70_000, hedgeMs: 70_000, gapMs: 0 }
        : {};
  return [createOsmSource(osm), createSachsenSource()];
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
