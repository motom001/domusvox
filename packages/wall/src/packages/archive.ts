import {
  parseElementPackage,
  parsePackageManifest,
  symbolProblems,
  type ElementType,
  type InstallStep,
  type PackageManifest,
} from "@domusvox/core";
import { unzipSync } from "fflate";

/**
 * Checks a package archive from the catalogue before anything is kept (D50,
 * #170): the checksum must match, every file must lie in the package's own
 * folder and be one of the allowed kinds, plan symbols must be plain shapes,
 * and the manifest must name the same package and version as the catalogue.
 * Content packages hold no code, so nothing in them ever runs.
 */

/** Limits against oversized archives and ZIP bombs, as in the registry. */
export const ARCHIVE_LIMITS = { download: 64 * 1024 * 1024, unpacked: 128 * 1024 * 1024 };

/** Kinds that hold only data; code packages need signing and a sandbox first (#175, #176). */
const CONTENT_KINDS = new Set([
  "foundation",
  "elements",
  "furniture",
  "materials",
  "look",
  "language",
]);
const ALLOWED = /\.(json|md|svg|glb|png|jpe?g)$/i;
const PLAIN_FILES = new Set(["LICENSE"]);

/** An installed package: what the catalogue said, its manifest, elements and files. */
export interface PackageRecord {
  readonly id: string;
  readonly version: string;
  readonly publisher: string;
  readonly manifest: PackageManifest;
  readonly elements: readonly ElementType[];
  /** Files by their path inside the package ("models/sofa.glb"). */
  readonly files: Readonly<Record<string, Uint8Array>>;
  /** SHA-256 of the archive it came from. */
  readonly sha256: string;
  readonly installed: string;
  /** Where it came from, so other devices can install the same (#685); missing on older records. */
  readonly step?: WantedPackage | undefined;
}

/** A package every device should have: its catalogue entry, and whether the bundle brings it. */
export interface WantedPackage {
  readonly package: InstallStep["package"];
  readonly version: InstallStep["version"];
  readonly bundled?: boolean;
}

/** Why an archive was refused; `reason` names the kind, `detail` the file or value. */
export class ArchiveError extends Error {
  constructor(
    readonly packageId: string,
    readonly reason:
      "checksum" | "size" | "path" | "file-type" | "symbol" | "manifest" | "code" | "incompatible",
    readonly detail = "",
  ) {
    super(`${packageId}: ${reason}${detail ? ` (${detail})` : ""}`);
    this.name = "ArchiveError";
  }
}

const hex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function sha256(bytes: Uint8Array): Promise<string> {
  // A copy, so a view into a larger buffer is hashed exactly.
  return hex(await crypto.subtle.digest("SHA-256", bytes.slice()));
}

const decoder = new TextDecoder("utf-8", { fatal: true });

function json(id: string, files: Record<string, Uint8Array>, path: string): unknown {
  const bytes = files[path];
  if (!bytes) throw new ArchiveError(id, "manifest", `${path} is missing`);
  try {
    return JSON.parse(decoder.decode(bytes)) as unknown;
  } catch {
    throw new ArchiveError(id, "manifest", `${path} is not valid JSON`);
  }
}

/** Checks one archive against its catalogue entry and reads it; throws ArchiveError if anything is wrong. */
export async function readArchive(
  step: InstallStep,
  bytes: Uint8Array,
  now = new Date(),
): Promise<PackageRecord> {
  const { id, publisher } = step.package;
  const { version } = step.version;
  if (bytes.length > ARCHIVE_LIMITS.download) throw new ArchiveError(id, "size");
  const hash = await sha256(bytes);
  // eslint-disable-next-line security/detect-possible-timing-attacks -- a public checksum, no secret
  if (hash !== step.version.sha256) throw new ArchiveError(id, "checksum");

  let unpacked = 0;
  const prefix = `${id}/`;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (file) => {
        unpacked += file.originalSize;
        if (unpacked > ARCHIVE_LIMITS.unpacked) throw new ArchiveError(id, "size");
        return !file.name.endsWith("/");
      },
    });
  } catch (error) {
    if (error instanceof ArchiveError) throw error;
    throw new ArchiveError(id, "manifest", "not a ZIP archive");
  }

  const files: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(entries)) {
    const rel = name.slice(prefix.length);
    if (
      !name.startsWith(prefix) ||
      rel === "" ||
      rel.split("/").some((part) => part === "" || part === "." || part === "..") ||
      rel.includes("\\")
    ) {
      throw new ArchiveError(id, "path", name);
    }
    const base = rel.split("/").pop() ?? rel;
    if (!ALLOWED.test(base) && !(PLAIN_FILES.has(base) && !rel.includes("/"))) {
      throw new ArchiveError(id, "file-type", rel);
    }
    if (rel.toLowerCase().endsWith(".svg")) {
      let text: string;
      try {
        text = decoder.decode(data);
      } catch {
        throw new ArchiveError(id, "symbol", rel);
      }
      if (symbolProblems(text).length > 0) throw new ArchiveError(id, "symbol", rel);
    }
    files[rel] = data;
  }

  let manifest: PackageManifest;
  let elements: readonly ElementType[];
  try {
    const manifestJson = json(id, files, "manifest.json");
    manifest = parsePackageManifest(manifestJson);
    const elementsPath = manifest.content.elements;
    const parsed = parseElementPackage(
      manifestJson,
      elementsPath === undefined ? undefined : json(id, files, elementsPath),
    );
    elements = parsed.elements;
  } catch (error) {
    if (error instanceof ArchiveError) throw error;
    // Well-formed files this DomusVox cannot read, e.g. from a newer package
    // format: a version mismatch, not a sign that the package is unsafe.
    throw new ArchiveError(id, "incompatible", error instanceof Error ? error.message : "");
  }
  if (manifest.id !== id || manifest.version !== version || manifest.publisher !== publisher) {
    throw new ArchiveError(id, "manifest", "differs from the catalogue");
  }
  if (!CONTENT_KINDS.has(manifest.kind) || manifest.network.length > 0) {
    throw new ArchiveError(id, "code", manifest.kind);
  }
  return {
    id,
    version,
    publisher,
    manifest,
    elements,
    files,
    sha256: hash,
    installed: now.toISOString(),
  };
}
