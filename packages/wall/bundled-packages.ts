import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

/**
 * The official packages that ship inside DomusVox (#280). bundled-packages.json
 * pins one version of each; the build fetches those archives from the published
 * catalogue, checks their checksums against the pin and writes them, with a
 * catalogue of just these versions, to bundled/ next to the pages. The app
 * installs them from there on first start, so nothing needs the registry.
 */

export interface BundleLock {
  /** Where the catalogue is read from when building. */
  readonly catalog: string;
  readonly packages: readonly {
    readonly id: string;
    readonly version: string;
    readonly sha256: string;
  }[];
}

interface RawVersion {
  readonly version: string;
  readonly sha256: string;
  readonly url: string;
  readonly [key: string]: unknown;
}
interface RawPackage {
  readonly id: string;
  readonly versions: readonly RawVersion[];
  readonly [key: string]: unknown;
}
interface RawCatalog {
  readonly site: string;
  readonly packages: readonly RawPackage[];
  readonly [key: string]: unknown;
}

/** The file of a bundled archive inside bundled/. */
export const bundledArchiveName = (id: string, version: string) => `${id}-${version}.zip`;

/**
 * The catalogue of the bundled versions: every pinned package with only its
 * pinned version, and the archive address put below the catalogue's site so
 * the app reads it like any catalogue. Throws when a pin is missing or its
 * checksum differs from the published one.
 */
export function bundleCatalog(
  catalog: RawCatalog,
  lock: BundleLock,
): { catalog: RawCatalog; archives: { id: string; version: string; sha256: string }[] } {
  const site = catalog.site.replace(/\/+$/, "");
  const archives: { id: string; version: string; sha256: string }[] = [];
  const packages = lock.packages.map((pin) => {
    const pkg = catalog.packages.find((p) => p.id === pin.id);
    const version = pkg?.versions.find((v) => v.version === pin.version);
    if (!pkg || !version)
      throw new Error(`Bundled package ${pin.id} ${pin.version} is not in the catalogue`);
    if (version.sha256 !== pin.sha256) {
      throw new Error(
        `Bundled package ${pin.id} ${pin.version}: published checksum differs from the pin`,
      );
    }
    archives.push({ id: pin.id, version: pin.version, sha256: pin.sha256 });
    const file = bundledArchiveName(pin.id, pin.version);
    return {
      ...pkg,
      latest: pin.version,
      versions: [{ ...version, url: `${site}/packages/${pin.id}/${file}` }],
    };
  });
  return { catalog: { ...catalog, site, packages }, archives };
}

async function read(source: string): Promise<Uint8Array> {
  if (!source.startsWith("https://")) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a local mirror for offline builds
    return new Uint8Array(readFileSync(source));
  }
  const response = await fetch(source);
  if (!response.ok) throw new Error(`${source}: HTTP ${String(response.status)}`);
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * Vite plugin: writes bundled/catalog.json and the pinned archives into the build.
 * DOMUSVOX_BUNDLE_MIRROR names a local copy of the registry site (catalog.json and
 * packages/<id>/<file>) for builds without internet; DOMUSVOX_BUNDLE_PACKAGES=off
 * leaves the packages out, as in a quick local build.
 */
export function bundledPackages(lockFile: URL): Plugin {
  return {
    name: "domusvox-bundled-packages",
    apply: "build",
    async generateBundle() {
      if (process.env.DOMUSVOX_BUNDLE_PACKAGES === "off") return;
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed file in the repository
      const lock = JSON.parse(readFileSync(lockFile, "utf8")) as BundleLock;
      const mirror = process.env.DOMUSVOX_BUNDLE_MIRROR;
      const catalogBytes = await read(mirror ? join(mirror, "catalog.json") : lock.catalog);
      const raw = JSON.parse(new TextDecoder().decode(catalogBytes)) as RawCatalog;
      const { catalog, archives } = bundleCatalog(raw, lock);
      for (const archive of archives) {
        const file = bundledArchiveName(archive.id, archive.version);
        // Archives are read from where the catalogue was read, whatever site it names.
        const bytes = await read(
          mirror
            ? join(mirror, "packages", archive.id, file)
            : new URL(`packages/${archive.id}/${file}`, lock.catalog).href,
        );
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        if (sha256 !== archive.sha256) {
          throw new Error(`Bundled package ${archive.id} ${archive.version}: checksum mismatch`);
        }
        this.emitFile({ type: "asset", fileName: `bundled/${file}`, source: bytes });
      }
      this.emitFile({
        type: "asset",
        fileName: "bundled/catalog.json",
        source: `${JSON.stringify(catalog, null, 2)}\n`,
      });
    },
  };
}
