import { describe, expect, it } from "vitest";
import { parseCatalog, type InstalledPackage } from "@domusvox/core";
import { strToU8, unzipSync, zipSync } from "fflate";
import {
  BundleError,
  bundlePlan,
  fromBundle,
  makeBundle,
  readBundleFile,
} from "./offline-bundle.ts";

const SITE = "https://registry.domusvox.de";

const version = (id: string, v: string, sha: string, dependencies = {}) => ({
  version: v,
  domusvox: ">=0.3.0",
  dependencies,
  network: [],
  regions: ["*"],
  elements: 2,
  size: { download: 10, unpacked: 20 },
  sha256: sha.repeat(64),
  url: `${SITE}/packages/${id}/${id}-${v}.zip`,
});
const pkg = (id: string, versions: ReturnType<typeof version>[]) => ({
  id,
  publisher: "domusvox",
  kind: "furniture",
  name: { en: id, de: id },
  description: { en: id, de: id },
  licence: "CC0-1.0",
  authors: [],
  latest: versions[0]?.version,
  versions,
});

const catalog = parseCatalog({
  format: 1,
  created: "2026-12-02T00:00:00Z",
  site: SITE,
  packages: [
    pkg("basis", [version("basis", "1.1.0", "b"), version("basis", "1.0.0", "a")]),
    pkg("garden", [version("garden", "2.0.0", "c", { basis: ">=1.0.0" })]),
    pkg("other", [version("other", "1.0.0", "d")]),
  ],
});

const installed = (id: string, v: string): InstalledPackage => ({
  id,
  version: v,
  publisher: "domusvox",
  dependencies: {},
});

const fake = (url: string) => Promise.resolve(strToU8(`archive of ${url}`));

describe("Packages for a home without internet (#173)", () => {
  it("bundles the chosen packages with what they need, newest fitting versions", async () => {
    const steps = bundlePlan(catalog, ["garden"], "0.4.0");
    expect(steps.map((s) => `${s.package.id} ${s.version.version}`)).toEqual([
      "basis 1.1.0",
      "garden 2.0.0",
    ]);
    const files = unzipSync(await makeBundle(catalog, steps, fake));
    expect(Object.keys(files).sort()).toEqual([
      "basis-1.1.0.zip",
      "catalog.json",
      "garden-2.0.0.zip",
    ]);
    const inside = parseCatalog(JSON.parse(new TextDecoder().decode(files["catalog.json"])));
    expect(inside.packages.map((p) => p.id)).toEqual(["basis", "garden"]);
    expect(inside.packages[0]?.versions.map((v) => v.version)).toEqual(["1.1.0"]);
  });

  it("reads a bundle back and installs only what is missing or another version", async () => {
    const bytes = await makeBundle(catalog, bundlePlan(catalog, ["garden"], "0.4.0"), fake);
    const bundle = readBundleFile(bytes);
    const plan = fromBundle(bundle.catalog, [installed("basis", "1.1.0")], "0.4.0");
    expect(plan.problems).toEqual([]);
    expect(plan.steps.map((s) => s.package.id)).toEqual(["garden"]);
    const archive = await bundle.get(`${SITE}/packages/garden/garden-2.0.0.zip`);
    expect(new TextDecoder().decode(archive)).toContain("garden-2.0.0.zip");
    await expect(bundle.get(`${SITE}/packages/other/other-1.0.0.zip`)).rejects.toThrow();
  });

  it("refuses files that are no bundle, carry other files or come from another catalogue", () => {
    const reason = (bytes: Uint8Array) => {
      try {
        readBundleFile(bytes);
        return "read";
      } catch (error) {
        return error instanceof BundleError ? error.reason : "other";
      }
    };
    expect(reason(strToU8("not a zip"))).toBe("format");
    expect(reason(zipSync({ "basis-1.0.0.zip": strToU8("x") }))).toBe("format");
    expect(reason(zipSync({ "catalog.json": strToU8("{}"), "../evil.zip": strToU8("x") }))).toBe(
      "format",
    );
    expect(reason(zipSync({ "catalog.json": strToU8("not json") }))).toBe("catalog");
    const foreign = JSON.stringify({ ...catalog, site: "https://other.example", packages: [] });
    expect(reason(zipSync({ "catalog.json": strToU8(foreign) }))).toBe("source");
  });
});
