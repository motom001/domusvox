import {
  compareVersions,
  parseCatalog,
  planInstall,
  type Catalog,
  type InstalledPackage,
} from "@domusvox/core";
import type { PackageRecord } from "./archive.ts";
import { asInstalled, installAll, listInstalled, type FetchBytes } from "./store.ts";

/**
 * The official packages that ship inside DomusVox (#280): the build puts them,
 * pinned and checked, into bundled/ next to the pages. On start they are
 * installed from there, without the registry and without internet. A package
 * someone removed stays removed; a newer version from the registry is kept.
 */

export const BUNDLED_FOLDER = "bundled/";

/** The DomusVox version of this build, to pick package versions that fit. */
export const DOMUSVOX_VERSION: string =
  (import.meta.env.DOMUSVOX_VERSION as string | undefined) ?? "0.0.0";
const DECLINED_KEY = "domusvox.packages.declined";

/** Bundled packages someone removed on purpose; they do not come back by themselves. */
export function declinedBundled(): Set<string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(DECLINED_KEY) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((v) => typeof v === "string") : []);
  } catch {
    return new Set();
  }
}

function saveDeclined(ids: Set<string>): void {
  try {
    localStorage.setItem(DECLINED_KEY, JSON.stringify([...ids].sort()));
  } catch {
    // Without storage a removed package may come back on the next start; nothing breaks.
  }
}

/** Remember that a package was removed, so the bundle does not bring it back. */
export function declineBundled(id: string): void {
  const ids = declinedBundled();
  ids.add(id);
  saveDeclined(ids);
}

/** Installed again on purpose: the bundle may look after it again. */
export function acceptBundled(ids: readonly string[]): void {
  const declined = declinedBundled();
  if (ids.some((id) => declined.delete(id))) saveDeclined(declined);
}

/** The bundled packages to install now: missing ones and older installed versions. */
export function bundledToInstall(
  bundle: Catalog,
  installed: readonly InstalledPackage[],
  declined: ReadonlySet<string>,
): string[] {
  return bundle.packages
    .filter((pkg) => {
      if (declined.has(pkg.id)) return false;
      const current = installed.find((p) => p.id === pkg.id);
      if (!current) return true;
      const bundled = pkg.versions[0];
      return (
        current.publisher === pkg.publisher &&
        bundled !== undefined &&
        compareVersions(bundled.version, current.version) > 0
      );
    })
    .map((pkg) => pkg.id);
}

/** The bundle's catalogue, or undefined when this build has none (a quick local build). */
export async function readBundle(folder = BUNDLED_FOLDER): Promise<Catalog | undefined> {
  try {
    const response = await fetch(`${folder}catalog.json`, { cache: "no-cache" });
    if (!response.ok) return undefined;
    return parseCatalog(await response.json());
  } catch {
    return undefined;
  }
}

const fromFolder =
  (folder: string): FetchBytes =>
  async (url) => {
    // The catalogue names the registry; the archive itself lies in the bundle folder.
    const file = url.slice(url.lastIndexOf("/") + 1);
    const response = await fetch(`${folder}${file}`);
    if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
    return new Uint8Array(await response.arrayBuffer());
  };

let running: Promise<PackageRecord[]> | undefined;

/**
 * Installs what the bundle brings and is not installed yet, once per page.
 * Never throws: without a bundle, or if storing fails, the app works as before.
 */
export function installBundled(folder = BUNDLED_FOLDER): Promise<PackageRecord[]> {
  running ??= (async () => {
    try {
      const bundle = await readBundle(folder);
      if (!bundle) return [];
      const installed = asInstalled(await listInstalled());
      const wanted = bundledToInstall(bundle, installed, declinedBundled());
      if (wanted.length === 0) return [];
      const plan = planInstall(bundle, wanted, installed, DOMUSVOX_VERSION);
      if (plan.steps.length === 0) return [];
      return await installAll(plan.steps, () => undefined, fromFolder(folder));
    } catch {
      return [];
    }
  })();
  return running;
}
