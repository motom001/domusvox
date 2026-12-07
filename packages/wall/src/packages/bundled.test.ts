import { describe, expect, it } from "vitest";
import { parseCatalog, type InstalledPackage } from "@domusvox/core";
import { zipSync, strToU8 } from "fflate";
import {
  bundleCatalog,
  bundledArchiveName,
  elementIndex,
  type BundleLock,
} from "../../bundled-packages.ts";
import { bundledToInstall } from "./bundled.ts";

const SITE = "https://registry.example";
const OLD_SITE = "https://old.example/registry";

const version = (v: string, sha: string, url: string) => ({
  version: v,
  domusvox: ">=0.3.0",
  dependencies: {},
  network: [],
  regions: ["*"],
  elements: 2,
  size: { download: 10, unpacked: 20 },
  sha256: sha.repeat(64),
  url,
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

const published = {
  format: 1,
  created: "2026-12-02T00:00:00Z",
  site: SITE,
  packages: [
    // Published before the registry moved: the archive still names the old address.
    pkg("garden", [
      version("1.5.0", "b", `${SITE}/packages/garden/garden-1.5.0.zip`),
      version("1.4.1", "a", `${OLD_SITE}/packages/garden/garden-1.4.1.zip`),
    ]),
    pkg("basis", [version("1.0.1", "c", `${OLD_SITE}/packages/basis/basis-1.0.1.zip`)]),
    pkg("other", [version("2.0.0", "d", `${SITE}/packages/other/other-2.0.0.zip`)]),
  ],
};

const lock: BundleLock = {
  catalog: `${SITE}/catalog.json`,
  packages: [
    { id: "basis", version: "1.0.1", sha256: "c".repeat(64) },
    { id: "garden", version: "1.4.1", sha256: "a".repeat(64) },
  ],
};

describe("bundling the official packages (build)", () => {
  it("keeps only the pinned versions, with addresses the app accepts", () => {
    const { catalog, archives } = bundleCatalog(published, lock);
    expect(archives.map((a) => `${a.id} ${a.version}`)).toEqual(["basis 1.0.1", "garden 1.4.1"]);
    const parsed = parseCatalog(catalog);
    expect(parsed.packages.map((p) => [p.id, p.latest, p.versions.length])).toEqual([
      ["basis", "1.0.1", 1],
      ["garden", "1.4.1", 1],
    ]);
    expect(parsed.packages[1]?.versions[0]?.url).toBe(
      `${SITE}/packages/garden/${bundledArchiveName("garden", "1.4.1")}`,
    );
  });

  it("refuses a pin that is missing or whose checksum changed", () => {
    expect(() =>
      bundleCatalog(published, {
        ...lock,
        packages: [{ id: "garden", version: "9.9.9", sha256: "a".repeat(64) }],
      }),
    ).toThrow(/not in the catalogue/);
    expect(() =>
      bundleCatalog(published, {
        ...lock,
        packages: [{ id: "garden", version: "1.4.1", sha256: "f".repeat(64) }],
      }),
    ).toThrow(/checksum/);
  });
});

describe("the element list for the AI tools (#497)", () => {
  it("lists every element with its package and leaves models and colours out", () => {
    const archive = zipSync({
      "heat/manifest.json": strToU8(JSON.stringify({ content: { elements: "elements.json" } })),
      "heat/elements.json": strToU8(
        JSON.stringify({
          elements: [
            {
              key: "panel_radiator",
              category: "heating",
              names: { en: "Panel radiator", de: "Flachheizkörper" },
              size: { width: 1, depth: 0.12, height: 0.6 },
              model: "models/radiator.glb",
            },
          ],
        }),
      ),
    });
    const empty = zipSync({ "look/manifest.json": strToU8(JSON.stringify({ content: {} })) });
    expect(
      elementIndex([
        { id: "heat", bytes: archive },
        { id: "look", bytes: empty },
      ]),
    ).toEqual([
      {
        packageId: "heat",
        key: "panel_radiator",
        category: "heating",
        names: { en: "Panel radiator", de: "Flachheizkörper" },
        size: { width: 1, depth: 0.12, height: 0.6 },
      },
    ]);
  });
});

describe("installing the bundled packages (app)", () => {
  const bundle = parseCatalog(bundleCatalog(published, lock).catalog);
  const installed = (id: string, v: string, publisher = "domusvox"): InstalledPackage => ({
    id,
    version: v,
    publisher,
    dependencies: {},
  });

  it("installs what is missing on the first start", () => {
    expect(bundledToInstall(bundle, [], new Set())).toEqual(["basis", "garden"]);
  });

  it("updates older versions and keeps newer ones from the registry", () => {
    expect(
      bundledToInstall(
        bundle,
        [installed("basis", "1.0.0"), installed("garden", "1.5.0")],
        new Set(),
      ),
    ).toEqual(["basis"]);
  });

  it("leaves removed packages and packages of another publisher alone", () => {
    expect(
      bundledToInstall(bundle, [installed("basis", "0.9.0", "someone")], new Set(["garden"])),
    ).toEqual([]);
  });
});
