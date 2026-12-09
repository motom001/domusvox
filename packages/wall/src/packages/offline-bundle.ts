import {
  OFFICIAL_CATALOG,
  parseCatalog,
  planInstall,
  type Catalog,
  type InstalledPackage,
  type InstallStep,
} from "@domusvox/core";
import { strToU8, unzipSync, zipSync } from "fflate";
import type { FetchBytes } from "./store.ts";

/**
 * Packages for a DomusVox without internet (#173). On a device with internet the
 * Workbench puts the installed packages, at their newest fitting versions and with
 * what they need, into one ZIP file: a copy of their catalogue entries as
 * catalog.json and each archive under the last part of its address. The DomusVox
 * without internet reads that file and installs from it as from the catalogue:
 * every archive must match the checksum its entry names, all or nothing.
 *
 * Only bundles of the DomusVox catalogue are read. Further catalogues come with
 * the signed catalogue (#176), which will also be checked here.
 */

/** Limits for a whole bundle, against oversized files and ZIP bombs. */
export const BUNDLE_LIMITS = { file: 256 * 1024 * 1024, unpacked: 256 * 1024 * 1024 };

const CATALOG_FILE = "catalog.json";
const ARCHIVE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.zip$/;

/** Why a bundle was refused. */
export class BundleError extends Error {
  constructor(readonly reason: "size" | "format" | "catalog" | "source") {
    super(`The package bundle cannot be used: ${reason}`);
    this.name = "BundleError";
  }
}

const fileOf = (url: string) => url.slice(url.lastIndexOf("/") + 1);

/** The site of the DomusVox catalogue, the only one a bundle may come from for now. */
const OFFICIAL_SITE = OFFICIAL_CATALOG.slice(0, OFFICIAL_CATALOG.lastIndexOf("/"));

/** What goes into a bundle: the given packages and what they need, newest fitting versions. */
export function bundlePlan(
  catalog: Catalog,
  ids: readonly string[],
  domusvoxVersion: string,
): readonly InstallStep[] {
  return planInstall(catalog, ids, [], domusvoxVersion).steps;
}

/** The catalogue entries of a bundle: only its packages, each with only the version it carries. */
export function bundleCatalog(catalog: Catalog, steps: readonly InstallStep[]): Catalog {
  return {
    format: 1,
    created: catalog.created,
    site: catalog.site,
    packages: steps.map((step) => ({
      ...step.package,
      latest: step.version.version,
      versions: [step.version],
    })),
  };
}

/** Fetches the archives of the plan and puts them with their catalogue entries into one ZIP. */
export async function makeBundle(
  catalog: Catalog,
  steps: readonly InstallStep[],
  get: FetchBytes,
  onProgress: (done: number, total: number) => void = () => undefined,
): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {
    [CATALOG_FILE]: strToU8(JSON.stringify(bundleCatalog(catalog, steps), null, 2)),
  };
  for (const [i, step] of steps.entries()) {
    onProgress(i, steps.length);
    // Archives are already compressed; storing them again saves time.
    files[fileOf(step.version.url)] = await get(step.version.url);
  }
  onProgress(steps.length, steps.length);
  return zipSync(Object.fromEntries(Object.entries(files).map(([n, b]) => [n, [b, { level: 0 }]])));
}

/** A bundle that was read: its catalogue and a way to take the archives out of it. */
export interface Bundle {
  readonly catalog: Catalog;
  readonly get: FetchBytes;
}

/** Reads a bundle file; throws BundleError if it is not one or comes from elsewhere. */
export function readBundleFile(bytes: Uint8Array): Bundle {
  if (bytes.length > BUNDLE_LIMITS.file) throw new BundleError("size");
  let unpacked = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (file) => {
        unpacked += file.originalSize;
        if (unpacked > BUNDLE_LIMITS.unpacked) throw new BundleError("size");
        return !file.name.endsWith("/");
      },
    });
  } catch (error) {
    if (error instanceof BundleError) throw error;
    throw new BundleError("format");
  }
  const names = Object.keys(entries);
  if (names.some((name) => name !== CATALOG_FILE && !ARCHIVE_NAME.test(name))) {
    throw new BundleError("format");
  }
  const raw = entries[CATALOG_FILE];
  if (!raw) throw new BundleError("format");
  let catalog: Catalog;
  try {
    catalog = parseCatalog(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)));
  } catch {
    throw new BundleError("catalog");
  }
  if (catalog.site !== OFFICIAL_SITE) throw new BundleError("source");
  return {
    catalog,
    get: (url) => {
      const archive = entries[fileOf(url)];
      return archive ? Promise.resolve(archive) : Promise.reject(new Error(`${url} is missing`));
    },
  };
}

/** The packages of a bundle to install here: missing ones and newer versions from the same publisher. */
export function fromBundle(
  catalog: Catalog,
  installed: readonly InstalledPackage[],
  domusvoxVersion: string,
): ReturnType<typeof planInstall> {
  const wanted = catalog.packages
    .filter((pkg) => {
      const current = installed.find((p) => p.id === pkg.id);
      const carried = pkg.versions[0];
      return !current || (carried !== undefined && current.version !== carried.version);
    })
    .map((pkg) => pkg.id);
  return planInstall(catalog, wanted, installed, domusvoxVersion);
}
