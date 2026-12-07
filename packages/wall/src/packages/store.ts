import {
  parseCatalog,
  type Catalog,
  type InstallStep,
  type InstalledPackage,
} from "@domusvox/core";
import { ArchiveError, readArchive, type PackageRecord } from "./archive.ts";

/**
 * Installed packages on this device (D50): until the core server keeps them,
 * they live in the browser's IndexedDB, so the demo and the setup on one tablet
 * work. Installing is all or nothing: every archive is fetched and checked
 * first, then all are written in one transaction.
 */

const DB = "domusvox-packages";
const STORE = "packages";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("IndexedDB could not be opened"));
    };
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => {
      resolve();
    };
    tx.onabort = tx.onerror = () => {
      reject(tx.error ?? new Error("The packages could not be stored"));
    };
  });
}

/** Every installed package, sorted by id. */
export async function listInstalled(): Promise<PackageRecord[]> {
  const db = await open();
  try {
    const request = db.transaction(STORE).objectStore(STORE).getAll();
    const records = await new Promise<PackageRecord[]>((resolve, reject) => {
      request.onsuccess = () => {
        resolve(request.result as PackageRecord[]);
      };
      request.onerror = () => {
        reject(request.error ?? new Error("The packages could not be read"));
      };
    });
    return records.sort((a, b) => a.id.localeCompare(b.id));
  } finally {
    db.close();
  }
}

/** What planning needs to know about the installed packages. */
export function asInstalled(records: readonly PackageRecord[]): InstalledPackage[] {
  return records.map((r) => ({
    id: r.id,
    version: r.version,
    publisher: r.publisher,
    dependencies: r.manifest.dependencies,
  }));
}

export type FetchBytes = (url: string) => Promise<Uint8Array>;

const fetchBytes: FetchBytes = async (url) => {
  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  return new Uint8Array(await response.arrayBuffer());
};

/** Fetches the catalogue; only ever called when someone asks for it. */
export async function fetchCatalog(url: string): Promise<Catalog> {
  const response = await fetch(url, { credentials: "omit", cache: "no-cache" });
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  return parseCatalog(await response.json());
}

/**
 * Fetches and checks every package of the plan, then stores them together.
 * If one fails, nothing is stored and the error names the package.
 */
export async function installAll(
  steps: readonly InstallStep[],
  onProgress: (done: number, total: number) => void,
  get: FetchBytes = fetchBytes,
): Promise<PackageRecord[]> {
  const records: PackageRecord[] = [];
  for (const [i, step] of steps.entries()) {
    onProgress(i, steps.length);
    let bytes: Uint8Array;
    try {
      bytes = await get(step.version.url);
    } catch (error) {
      throw new InstallError(step.package.id, "download", error);
    }
    try {
      records.push(await readArchive(step, bytes));
    } catch (error) {
      throw new InstallError(step.package.id, "check", error);
    }
  }
  const db = await open();
  try {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    for (const record of records) store.put(record);
    await done(tx);
  } finally {
    db.close();
  }
  onProgress(steps.length, steps.length);
  return records;
}

/** Removes a package; elements of it in the house are then shown as plain blocks. */
export async function removePackage(id: string): Promise<void> {
  const db = await open();
  try {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    await done(tx);
  } finally {
    db.close();
  }
}

export class InstallError extends Error {
  constructor(
    readonly packageId: string,
    readonly stage: "download" | "check",
    override readonly cause: unknown,
  ) {
    super(`${packageId}: ${stage} failed`);
    this.name = "InstallError";
  }
}

/**
 * Which message an install failure gets: only a real check failure says the
 * package is not safe; a package this DomusVox cannot read yet is a version
 * mismatch, and anything after the check is a storage problem.
 */
export function installFailure(
  failure: unknown,
):
  | "packages.storageFailed"
  | "packages.downloadFailed"
  | "packages.incompatible"
  | "packages.checkFailed" {
  if (!(failure instanceof InstallError)) return "packages.storageFailed";
  if (failure.stage === "download") return "packages.downloadFailed";
  if (failure.cause instanceof ArchiveError && failure.cause.reason === "incompatible") {
    return "packages.incompatible";
  }
  return "packages.checkFailed";
}
