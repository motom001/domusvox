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

/** Every data source package the assistant knows, with the person's own Overpass server. */
export function buildSources(settings: SourceSettings): SiteSource[] {
  const own = settings.overpassUrl?.trim();
  return [
    createOsmSource(own && isServerUrl(own) ? { overpassUrl: own } : {}),
    createSachsenSource(),
  ];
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
