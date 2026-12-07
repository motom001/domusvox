import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { parseCatalog, planInstall, type InstallStep } from "@domusvox/core";
import basisElements from "../../../core/src/fixtures/basis/elements.json" with { type: "json" };
import basisManifest from "../../../core/src/fixtures/basis/manifest.json" with { type: "json" };
import { ArchiveError, readArchive, sha256 } from "./archive.ts";
import { InstallError, installFailure } from "./store.ts";

const SITE = "https://registry.example";
const SQUARE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="20"/></svg>';

function archive(extra: Record<string, Uint8Array> = {}, manifest: unknown = basisManifest) {
  return zipSync({
    "basis/manifest.json": strToU8(JSON.stringify(manifest)),
    "basis/elements.json": strToU8(JSON.stringify(basisElements)),
    "basis/README.md": strToU8("# Basics"),
    "basis/LICENSE": strToU8("CC0"),
    "basis/symbols/door.svg": strToU8(SQUARE),
    ...extra,
  });
}

async function stepFor(bytes: Uint8Array): Promise<InstallStep> {
  const catalog = parseCatalog({
    format: 1,
    site: SITE,
    packages: [
      {
        id: "basis",
        publisher: "domusvox",
        kind: "foundation",
        name: basisManifest.name,
        description: basisManifest.description,
        licence: "CC0-1.0",
        versions: [
          {
            version: basisManifest.version,
            domusvox: basisManifest.domusvox,
            size: { download: bytes.length, unpacked: bytes.length },
            sha256: await sha256(bytes),
            url: `${SITE}/packages/basis/basis-1.0.0.zip`,
          },
        ],
      },
    ],
  });
  const [step] = planInstall(catalog, ["basis"], [], "1.0.0").steps;
  if (!step) throw new Error("no step");
  return step;
}

const refused = async (bytes: Uint8Array, step?: InstallStep) => {
  try {
    await readArchive(step ?? (await stepFor(bytes)), bytes);
  } catch (error) {
    return error instanceof ArchiveError ? error.reason : String(error);
  }
  return "accepted";
};

describe("package archives (#170)", () => {
  it("reads a package whose archive matches the catalogue", async () => {
    const bytes = archive();
    const record = await readArchive(await stepFor(bytes), bytes, new Date("2026-12-02T00:00:00Z"));
    expect(record.id).toBe("basis");
    expect(record.elements.length).toBeGreaterThan(10);
    expect(Object.keys(record.files).sort()).toEqual([
      "LICENSE",
      "README.md",
      "elements.json",
      "manifest.json",
      "symbols/door.svg",
    ]);
    expect(record.installed).toBe("2026-12-02T00:00:00.000Z");
  });

  it("refuses an archive that does not match its checksum", async () => {
    const step = await stepFor(archive());
    expect(await refused(archive({ "basis/extra.md": strToU8("x") }), step)).toBe("checksum");
  });

  it("refuses files outside the package, other file types and symbols with scripts", async () => {
    expect(await refused(archive({ "other/x.json": strToU8("{}") }))).toBe("path");
    expect(await refused(archive({ "basis/../x.json": strToU8("{}") }))).toBe("path");
    expect(await refused(archive({ "basis/run.js": strToU8("alert(1)") }))).toBe("file-type");
    expect(
      await refused(
        archive({
          "basis/symbols/bad.svg": strToU8(
            '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
          ),
        }),
      ),
    ).toBe("symbol");
  });

  it("refuses a manifest that names another package or version", async () => {
    expect(await refused(archive({}, { ...basisManifest, version: "9.9.9" }))).toBe("manifest");
    expect(await refused(strToU8("not a zip"))).toBe("manifest");
  });

  it("calls a package this DomusVox cannot read yet incompatible, not unsafe", async () => {
    expect(await refused(archive({}, { ...basisManifest, schema: 2 }))).toBe("incompatible");
  });

  it("says unsafe only for real check failures", () => {
    const check = (reason: ArchiveError["reason"]) =>
      installFailure(new InstallError("basis", "check", new ArchiveError("basis", reason)));
    expect(check("incompatible")).toBe("packages.incompatible");
    expect(check("checksum")).toBe("packages.checkFailed");
    expect(check("symbol")).toBe("packages.checkFailed");
    expect(installFailure(new InstallError("basis", "download", new Error("404")))).toBe(
      "packages.downloadFailed",
    );
    expect(installFailure(new Error("QuotaExceededError"))).toBe("packages.storageFailed");
  });
});
