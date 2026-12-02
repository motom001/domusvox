/**
 * The package catalogue of the domusvox-registry (D50, #169/#170): what can be
 * installed, in which versions, and what a choice brings along. Only data:
 * fetching, checking archives and storing packages happen where they are
 * installed (the browser today, the core server later).
 */

import {
  compareVersions,
  isPackageId,
  isSemVer,
  satisfiesVersion,
  type PackageAuthor,
  type PackageKind,
  type Texts,
} from "./package.ts";

/** Where the official catalogue lives; fetched only when someone asks for it. */
export const OFFICIAL_CATALOG = "https://motom001.github.io/domusvox-registry/catalog.json";

export interface CatalogVersion {
  readonly version: string;
  /** Range of DomusVox versions this version needs. */
  readonly domusvox: string;
  readonly dependencies: Readonly<Record<string, string>>;
  readonly extends: string | null;
  /** Hosts the package talks to; empty for content packages. */
  readonly network: readonly string[];
  readonly regions: readonly string[];
  /** How many elements it brings. */
  readonly elements: number;
  /** Bytes to download and bytes unpacked. */
  readonly size: { readonly download: number; readonly unpacked: number };
  /** SHA-256 of the archive, hex. */
  readonly sha256: string;
  readonly url: string;
  readonly published?: string;
}

export interface CatalogPackage {
  readonly id: string;
  readonly publisher: string;
  readonly kind: PackageKind;
  readonly name: Texts;
  readonly description: Texts;
  readonly licence: string;
  readonly attribution?: string;
  readonly authors: readonly PackageAuthor[];
  readonly latest: string;
  /** Newest first. */
  readonly versions: readonly CatalogVersion[];
}

export interface Catalog {
  readonly format: 1;
  readonly created: string;
  readonly site: string;
  readonly packages: readonly CatalogPackage[];
}

export class CatalogError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`The package catalogue is not valid: ${problems.join("; ")}`);
    this.name = "CatalogError";
  }
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isTexts = (value: unknown): value is Texts =>
  isObject(value) &&
  typeof value.en === "string" &&
  typeof value.de === "string" &&
  Object.values(value).every((v) => typeof v === "string");
const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string");
const isRangeMap = (value: unknown): value is Record<string, string> =>
  isObject(value) &&
  Object.entries(value).every(([id, range]) => isPackageId(id) && typeof range === "string");

/** Drops trailing slashes in linear time (a regular expression would be quadratic on long runs). */
function trimTrailingSlashes(text: string): string {
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 47) end--;
  return text.slice(0, end);
}

/**
 * Reads catalog.json. Packages or versions that do not fit the format are left
 * out (a newer catalogue may hold things this DomusVox does not know yet); a
 * catalogue that is not one at all is refused. Archive addresses must use HTTPS
 * on the catalogue's own site.
 */
export function parseCatalog(input: unknown): Catalog {
  if (!isObject(input)) throw new CatalogError(["must be a JSON object"]);
  if (input.format !== 1) throw new CatalogError(["format must be 1"]);
  if (typeof input.site !== "string" || !input.site.startsWith("https://")) {
    throw new CatalogError(["site must be an https:// address"]);
  }
  if (!Array.isArray(input.packages)) throw new CatalogError(["packages must be a list"]);
  const site = trimTrailingSlashes(input.site);
  const packages: CatalogPackage[] = [];
  for (const p of input.packages) {
    if (
      !isObject(p) ||
      !isPackageId(p.id) ||
      typeof p.publisher !== "string" ||
      typeof p.kind !== "string" ||
      !isTexts(p.name) ||
      !isTexts(p.description) ||
      typeof p.licence !== "string" ||
      !Array.isArray(p.versions)
    ) {
      continue;
    }
    const versions: CatalogVersion[] = [];
    for (const v of p.versions) {
      if (
        !isObject(v) ||
        !isSemVer(v.version) ||
        typeof v.domusvox !== "string" ||
        typeof v.sha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(v.sha256) ||
        typeof v.url !== "string" ||
        !v.url.startsWith(`${site}/`) ||
        !isObject(v.size) ||
        typeof v.size.download !== "number" ||
        typeof v.size.unpacked !== "number"
      ) {
        continue;
      }
      versions.push({
        version: v.version,
        domusvox: v.domusvox,
        dependencies: isRangeMap(v.dependencies) ? v.dependencies : {},
        extends: typeof v.extends === "string" ? v.extends : null,
        network: isStringList(v.network) ? v.network : [],
        regions: isStringList(v.regions) ? v.regions : ["*"],
        elements: typeof v.elements === "number" ? v.elements : 0,
        size: { download: v.size.download, unpacked: v.size.unpacked },
        sha256: v.sha256,
        url: v.url,
        ...(typeof v.published === "string" ? { published: v.published } : {}),
      });
    }
    if (versions.length === 0) continue;
    versions.sort((a, b) => compareVersions(b.version, a.version));
    packages.push({
      id: p.id,
      publisher: p.publisher,
      kind: p.kind as PackageKind,
      name: p.name,
      description: p.description,
      licence: p.licence,
      ...(typeof p.attribution === "string" ? { attribution: p.attribution } : {}),
      authors: Array.isArray(p.authors)
        ? p.authors.flatMap((a) =>
            isObject(a) && typeof a.name === "string"
              ? [{ name: a.name, ...(typeof a.url === "string" ? { url: a.url } : {}) }]
              : [],
          )
        : [],
      latest: typeof p.latest === "string" ? p.latest : (versions[0]?.version ?? ""),
      versions,
    });
  }
  return {
    format: 1,
    created: typeof input.created === "string" ? input.created : "",
    site,
    packages,
  };
}

/**
 * The newest version that fits this DomusVox and, when given, a range a
 * package that needs it asks for. Pre-releases only when nothing else fits.
 */
export function pickVersion(
  pkg: CatalogPackage,
  domusvoxVersion: string,
  range?: string,
): CatalogVersion | undefined {
  const fitting = pkg.versions.filter(
    (v) =>
      satisfiesVersion(domusvoxVersion, v.domusvox) &&
      (range === undefined || satisfiesVersion(v.version, range)),
  );
  return fitting.find((v) => !v.version.includes("-")) ?? fitting[0];
}

/** An installed package as far as planning needs it. */
export interface InstalledPackage {
  readonly id: string;
  readonly version: string;
  readonly publisher: string;
  readonly dependencies: Readonly<Record<string, string>>;
}

/** One package to install, and why. */
export interface InstallStep {
  readonly package: CatalogPackage;
  readonly version: CatalogVersion;
  /** Empty when chosen; otherwise the packages that need it ("comes along, needed by …"). */
  readonly neededBy: readonly string[];
  /** The version installed now, if this is an update. */
  readonly replaces?: string;
}

export interface InstallPlan {
  /** In the order to install: needed packages before the ones that need them. */
  readonly steps: readonly InstallStep[];
  /** Why a chosen package cannot be installed, in plain words (English; the UI says its own). */
  readonly problems: readonly InstallProblem[];
}

export type InstallProblem =
  | { readonly kind: "unknown"; readonly id: string }
  | { readonly kind: "too-new"; readonly id: string; readonly needs: string }
  | { readonly kind: "no-fitting-version"; readonly id: string; readonly range: string }
  | { readonly kind: "other-publisher"; readonly id: string; readonly publisher: string };

/**
 * What installing the chosen packages means: the chosen ones in their newest
 * fitting version, plus every package they need that is not installed in a
 * fitting version yet. Nothing is installed when the plan has problems.
 */
export function planInstall(
  catalog: Catalog,
  chosen: readonly string[],
  installed: readonly InstalledPackage[],
  domusvoxVersion: string,
): InstallPlan {
  const steps = new Map<string, InstallStep>();
  const problems: InstallProblem[] = [];
  const order: string[] = [];
  const visiting = new Set<string>();

  const add = (id: string, range: string | undefined, by: string | undefined) => {
    const existing = steps.get(id);
    if (existing) {
      if (by && !existing.neededBy.includes(by)) {
        steps.set(id, { ...existing, neededBy: [...existing.neededBy, by] });
      }
      if (range !== undefined && !satisfiesVersion(existing.version.version, range)) {
        problems.push({ kind: "no-fitting-version", id, range });
      }
      return;
    }
    const current = installed.find((p) => p.id === id);
    // A needed package that is installed in a fitting version stays as it is.
    if (by && current && (range === undefined || satisfiesVersion(current.version, range))) return;
    const pkg = catalog.packages.find((p) => p.id === id);
    if (!pkg) {
      problems.push({ kind: "unknown", id });
      return;
    }
    if (current && current.publisher !== pkg.publisher) {
      problems.push({ kind: "other-publisher", id, publisher: current.publisher });
      return;
    }
    const version = pickVersion(pkg, domusvoxVersion, range);
    if (!version) {
      const newest = pkg.versions[0];
      problems.push(
        range !== undefined && newest && satisfiesVersion(domusvoxVersion, newest.domusvox)
          ? { kind: "no-fitting-version", id, range }
          : { kind: "too-new", id, needs: newest?.domusvox ?? "" },
      );
      return;
    }
    if (visiting.has(id)) return;
    visiting.add(id);
    steps.set(id, {
      package: pkg,
      version,
      neededBy: by ? [by] : [],
      ...(current ? { replaces: current.version } : {}),
    });
    for (const [dep, depRange] of Object.entries(version.dependencies)) add(dep, depRange, id);
    order.push(id);
  };

  for (const id of chosen) add(id, undefined, undefined);
  return {
    steps: order.flatMap((id) => {
      const step = steps.get(id);
      return step ? [step] : [];
    }),
    problems,
  };
}

/** Installed packages for which the catalogue has a newer fitting version. */
export function updatesFor(
  catalog: Catalog,
  installed: readonly InstalledPackage[],
  domusvoxVersion: string,
): { readonly id: string; readonly from: string; readonly to: string }[] {
  return installed.flatMap((p) => {
    const pkg = catalog.packages.find((c) => c.id === p.id && c.publisher === p.publisher);
    const newest = pkg ? pickVersion(pkg, domusvoxVersion) : undefined;
    return newest && compareVersions(newest.version, p.version) > 0
      ? [{ id: p.id, from: p.version, to: newest.version }]
      : [];
  });
}

/** Installed packages that need the given one; it cannot be removed while they stay. */
export function neededBy(id: string, installed: readonly InstalledPackage[]): string[] {
  return installed.filter((p) => p.id !== id && id in p.dependencies).map((p) => p.id);
}
