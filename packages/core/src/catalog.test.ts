import { describe, expect, it } from "vitest";
import {
  CatalogError,
  neededBy,
  parseCatalog,
  pickVersion,
  planInstall,
  updatesFor,
  type InstalledPackage,
} from "./index.ts";

const SITE = "https://registry.example";
const texts = (en: string) => ({ en, de: en });
const version = (v: string, extra: Record<string, unknown> = {}) => ({
  version: v,
  domusvox: ">=0.3.0",
  dependencies: {},
  network: [],
  regions: ["*"],
  elements: 3,
  size: { download: 1000, unpacked: 4000 },
  sha256: "a".repeat(64),
  url: `${SITE}/packages/x/${v}.zip`,
  ...extra,
});
const pkg = (id: string, versions: unknown[]) => ({
  id,
  publisher: "domusvox",
  kind: "furniture",
  name: texts(id),
  description: texts(`About ${id}`),
  licence: "CC0-1.0",
  authors: [{ name: "DomusVox" }],
  versions,
});

const raw = {
  format: 1,
  created: "2026-12-01T00:00:00Z",
  site: SITE,
  packages: [
    pkg("basis", [version("1.0.0")]),
    pkg("furniture_home", [
      version("2.1.0", { dependencies: { basis: ">=1.0.0" } }),
      version("3.0.0", { domusvox: ">=9.0.0", dependencies: { basis: ">=1.0.0" } }),
      version("1.0.0"),
    ]),
    pkg("electrical", [version("2.0.0", { domusvox: ">=0.4.0" })]),
    pkg("broken", [version("1.0.0", { url: "https://elsewhere.example/x.zip" })]),
    { id: "Not valid" },
  ],
};

describe("the package catalogue (#170)", () => {
  const catalog = parseCatalog(raw);

  it("reads the packages, newest version first, and leaves out what it cannot use", () => {
    expect(catalog.packages.map((p) => p.id)).toEqual(["basis", "furniture_home", "electrical"]);
    expect(catalog.packages[1]?.versions.map((v) => v.version)).toEqual([
      "3.0.0",
      "2.1.0",
      "1.0.0",
    ]);
    expect(() => parseCatalog({ format: 2 })).toThrow(CatalogError);
    expect(() => parseCatalog({ ...raw, site: "http://plain.example" })).toThrow(CatalogError);
  });

  it("drops trailing slashes from the site, quickly even for long runs", () => {
    expect(parseCatalog({ ...raw, site: `${SITE}///` }).site).toBe(SITE);
    const long = `${SITE}${"/".repeat(100_000)}x`;
    expect(parseCatalog({ ...raw, site: long }).site).toBe(long);
  });

  it("picks the newest version that fits this DomusVox", () => {
    const home = catalog.packages[1];
    if (!home) throw new Error("missing");
    expect(pickVersion(home, "0.3.0")?.version).toBe("2.1.0");
    expect(pickVersion(home, "0.3.0", "<2.0.0")?.version).toBe("1.0.0");
  });

  it("brings needed packages along, before the ones that need them", () => {
    const plan = planInstall(catalog, ["furniture_home"], [], "0.3.0");
    expect(plan.problems).toEqual([]);
    expect(plan.steps.map((s) => [s.package.id, s.version.version, s.neededBy])).toEqual([
      ["basis", "1.0.0", ["furniture_home"]],
      ["furniture_home", "2.1.0", []],
    ]);
  });

  it("does not install a needed package again when it fits", () => {
    const installed: InstalledPackage[] = [
      { id: "basis", version: "1.0.0", publisher: "domusvox", dependencies: {} },
    ];
    const plan = planInstall(catalog, ["furniture_home"], installed, "0.3.0");
    expect(plan.steps.map((s) => s.package.id)).toEqual(["furniture_home"]);
  });

  it("says why a package cannot be installed", () => {
    expect(planInstall(catalog, ["electrical"], [], "0.3.0").problems).toEqual([
      { kind: "too-new", id: "electrical", needs: ">=0.4.0" },
    ]);
    expect(planInstall(catalog, ["nothing"], [], "0.3.0").problems).toEqual([
      { kind: "unknown", id: "nothing" },
    ]);
    const foreign: InstalledPackage[] = [
      { id: "basis", version: "0.1.0", publisher: "org.example", dependencies: {} },
    ];
    expect(planInstall(catalog, ["basis"], foreign, "0.3.0").problems).toEqual([
      { kind: "other-publisher", id: "basis", publisher: "org.example" },
    ]);
  });

  it("finds updates and what still needs a package", () => {
    const installed: InstalledPackage[] = [
      { id: "basis", version: "1.0.0", publisher: "domusvox", dependencies: {} },
      {
        id: "furniture_home",
        version: "1.0.0",
        publisher: "domusvox",
        dependencies: { basis: ">=1.0.0" },
      },
    ];
    expect(updatesFor(catalog, installed, "0.3.0")).toEqual([
      { id: "furniture_home", from: "1.0.0", to: "2.1.0" },
    ]);
    const update = planInstall(catalog, ["furniture_home"], installed, "0.3.0");
    expect(update.steps[0]?.replaces).toBe("1.0.0");
    expect(neededBy("basis", installed)).toEqual(["furniture_home"]);
    expect(neededBy("furniture_home", installed)).toEqual([]);
  });
});
