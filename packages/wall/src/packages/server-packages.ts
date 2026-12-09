/**
 * Every device installs the same packages (#685). The DomusVox server keeps
 * which packages are installed (their catalogue entries, packagesDoc); each
 * device fetches and checks the archives itself, from the catalogue or from the
 * bundle, as when installing by hand, and keeps them in its IndexedDB.
 *
 * - A package the server lists and this device lacks (or has in another
 *   version) is installed here.
 * - A package this device installed from a catalogue and the server no longer
 *   lists was removed on another device: it goes here too. Before this browser
 *   ever had the list from the server, its packages are added to it instead,
 *   so what a browser installed before is not lost.
 * - Packages installed before #685 carry no catalogue entry; they stay here.
 *
 * Without a server, or if a download fails, the device keeps what it has.
 */
import { packagesDoc } from "../shared-docs.ts";
import type { PackageRecord, WantedPackage } from "./archive.ts";
import { readArchive } from "./archive.ts";
import { BUNDLED_FOLDER, fromFolder } from "./bundled.ts";
import {
  listInstalled,
  removePackage,
  shareInstalled,
  storeRecords,
  type FetchBytes,
} from "./store.ts";

const fromCatalog: FetchBytes = async (url) => {
  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  return new Uint8Array(await response.arrayBuffer());
};

export interface PackageSources {
  readonly catalog: FetchBytes;
  readonly bundle: FetchBytes;
}

const SOURCES: PackageSources = { catalog: fromCatalog, bundle: fromFolder(BUNDLED_FOLDER) };

/** What changed here: ids installed and removed. */
export interface PackageSync {
  readonly installed: readonly string[];
  readonly removed: readonly string[];
}

export async function syncPackages(sources: PackageSources = SOURCES): Promise<PackageSync> {
  const knewList = packagesDoc.fromServer;
  await packagesDoc.sync();
  if (!packagesDoc.serverSeen) return { installed: [], removed: [] };
  const local = await listInstalled();
  let wanted = packagesDoc.load();

  if (!knewList) {
    // The first time: what this browser installed before goes onto the list.
    const own = local.filter((r) => r.step && !wanted.some((w) => w.package.id === r.id));
    if (own.length > 0) {
      await shareInstalled(own, []);
      wanted = packagesDoc.load();
    }
  }

  const missing = wanted.filter(
    (w) => !local.some((r) => r.id === w.package.id && r.sha256 === w.version.sha256),
  );
  const fetched: PackageRecord[] = [];
  for (const w of missing) {
    const record = await fetchOne(w, sources);
    if (record) fetched.push(record);
  }
  await storeRecords(fetched);

  const removed = knewList
    ? local.filter((r) => r.step && !wanted.some((w) => w.package.id === r.id)).map((r) => r.id)
    : [];
  for (const id of removed) await removePackage(id, false);
  return { installed: fetched.map((r) => r.id), removed };
}

/** Fetches and checks one archive; undefined if it cannot be had right now. */
async function fetchOne(
  w: WantedPackage,
  sources: PackageSources,
): Promise<PackageRecord | undefined> {
  const tries = w.bundled ? [sources.bundle, sources.catalog] : [sources.catalog, sources.bundle];
  for (const get of tries) {
    try {
      const bytes = await get(w.version.url);
      const record = await readArchive(
        { package: w.package, version: w.version, neededBy: [] },
        bytes,
      );
      return { ...record, step: w };
    } catch {
      // The other place, or next time.
    }
  }
  return undefined;
}
