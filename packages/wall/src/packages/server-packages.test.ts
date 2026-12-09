import { beforeEach, describe, expect, it, vi } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { parseCatalog, planInstall, type InstallStep } from "@domusvox/core";
import { FileDocStore } from "@domusvox/hub/docs";
import basisElements from "../../../core/src/fixtures/basis/elements.json" with { type: "json" };
import basisManifest from "../../../core/src/fixtures/basis/manifest.json" with { type: "json" };
import { sha256, type PackageRecord } from "./archive.ts";

/** IndexedDB of one device, as the store keeps it. */
const installed = new Map<string, PackageRecord>();
vi.mock("./store.ts", async (original) => {
  const real = await original<typeof import("./store.ts")>();
  return {
    ...real,
    listInstalled: () => Promise.resolve([...installed.values()]),
    storeRecords: (records: readonly PackageRecord[]) => {
      for (const r of records) installed.set(r.id, r);
      return Promise.resolve();
    },
    removePackage: (id: string) => {
      installed.delete(id);
      return Promise.resolve();
    },
  };
});

const SITE = "https://registry.example";
const bytes = zipSync({
  "basis/manifest.json": strToU8(JSON.stringify(basisManifest)),
  "basis/elements.json": strToU8(JSON.stringify(basisElements)),
  "basis/README.md": strToU8("# Basics"),
  "basis/LICENSE": strToU8("CC0"),
});

async function basisStep(): Promise<InstallStep> {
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

function storage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => {
      items.clear();
    },
    getItem: (key) => items.get(key) ?? null,
    key: (i) => [...items.keys()][i] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

const docs = new FileDocStore();
vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
  const place = { name: "packages" as const };
  if (!init?.method) {
    const doc = await docs.get(place);
    return doc ? Response.json(doc) : Response.json({ rev: 0 }, { status: 404 });
  }
  const body = JSON.parse(init.body as string) as { value: unknown; base: number };
  const saved = await docs.put(place, body.value, body.base, "2026-12-09T19:00:00Z");
  return saved.ok ? Response.json(saved.doc) : Response.json({ kept: saved.kept }, { status: 409 });
});

const sources = {
  catalog: () => Promise.resolve(bytes),
  bundle: () => Promise.reject(new Error("none")),
};

describe("the same packages on every device (#685)", () => {
  beforeEach(() => {
    vi.resetModules();
    installed.clear();
  });

  async function device(store = storage()) {
    vi.stubGlobal("localStorage", store);
    vi.resetModules();
    return { store, ...(await import("./server-packages.ts")) };
  }

  it("installs on a second device what the first one installed before", async () => {
    const step = await basisStep();
    const { readArchive } = await import("./archive.ts");
    const record = await readArchive(step, bytes);
    installed.set("basis", { ...record, step: { package: step.package, version: step.version } });

    const laptop = await device();
    await laptop.syncPackages(sources);
    expect((await docs.get({ name: "packages" }))?.value).toHaveLength(1);

    installed.clear();
    const phone = await device();
    expect(await phone.syncPackages(sources)).toEqual({ installed: ["basis"], removed: [] });
    expect(installed.has("basis")).toBe(true);
  });

  it("removes here what another device removed", async () => {
    const phone = await device();
    await phone.syncPackages(sources);
    expect(installed.has("basis")).toBe(true);
    // Another device takes it off the list.
    const kept = await docs.get({ name: "packages" });
    await docs.put({ name: "packages" }, [], kept?.rev ?? 0, "2026-12-09T19:05:00Z");
    const again = await device(phone.store);
    expect(await again.syncPackages(sources)).toEqual({ installed: [], removed: ["basis"] });
    expect(installed.size).toBe(0);
  });
});
