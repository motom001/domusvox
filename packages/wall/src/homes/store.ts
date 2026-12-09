import {
  activeHome,
  addHome,
  EMPTY_INDEX,
  finishRemovals,
  MemoryVersionStore,
  parseHomeIndex,
  planSave,
  touchHome,
  type HomeEntry,
  type HomeIndex,
  type SaveOptions,
  type StoredVersion,
  type VersionInfo,
  type VersionStore,
} from "@domusvox/core";
import { createTranslator } from "../i18n/index.ts";
import { chosenLanguage } from "../settings.ts";

/**
 * The homes of this browser (#214) and their versions (#215), decision D51.
 *
 * The list of homes and the working state of each home are small and read on
 * every page, so they stay in localStorage: the list under `domusvox.homes`,
 * each home's setup progress under `domusvox.setup.<id>`. Versions can grow,
 * so they go to IndexedDB. Both sit behind the core's interfaces, so a Core
 * in the home network can take them over later without the pages noticing.
 */
const INDEX_KEY = "domusvox.homes";
/** Where the setup progress lived before there were several homes. */
const LEGACY_SETUP_KEY = "domusvox.setup";

export function setupKey(homeId: string): string {
  return `${LEGACY_SETUP_KEY}.${homeId}`;
}

function now(): string {
  return new Date().toISOString();
}

function readIndex(): HomeIndex {
  try {
    return parseHomeIndex(JSON.parse(localStorage.getItem(INDEX_KEY) ?? "null"));
  } catch {
    return EMPTY_INDEX;
  }
}

function writeIndex(index: HomeIndex): void {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(index));
  } catch {
    // Storage blocked: the list lasts for this visit only.
  }
}

/** Homes deleted here that the server still lists (#685), until it took them off. */
const FORGOTTEN_KEY = "domusvox.homes.forgotten";

export function forgottenHomes(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(FORGOTTEN_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function setForgottenHomes(ids: readonly string[]): void {
  try {
    if (ids.length === 0) localStorage.removeItem(FORGOTTEN_KEY);
    else localStorage.setItem(FORGOTTEN_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // Storage blocked.
  }
}

function forgetLater(ids: readonly string[]): void {
  setForgottenHomes([...forgottenHomes(), ...ids]);
}

let started = false;

/**
 * The list of homes. On the first call of a page it also takes over the setup
 * progress from before there were several homes, as a home called "Home"
 * ("Mein Zuhause"), and makes deletions from an earlier visit final.
 */
export function loadHomes(): HomeIndex {
  let index = readIndex();
  if (started) return index;
  started = true;
  try {
    const legacy = localStorage.getItem(LEGACY_SETUP_KEY);
    if (legacy !== null) {
      let target = activeHome(index);
      if (!target) {
        const name = createTranslator(chosenLanguage())("homes.defaultName");
        const added = addHome(index, name, now());
        index = added.index;
        target = added.home;
      }
      if (localStorage.getItem(setupKey(target.id)) === null) {
        localStorage.setItem(setupKey(target.id), legacy);
        // The house as it was becomes the first version, so there is always a way back.
        const state: unknown = JSON.parse(legacy);
        if (typeof state === "object" && state !== null && "house" in state) {
          void versionStore()
            .save(target.id, state as HomeSnapshot, { source: "setup" })
            .catch(() => undefined);
        }
      }
      localStorage.removeItem(LEGACY_SETUP_KEY);
      writeIndex(index);
    }
  } catch {
    // Storage blocked: nothing to take over.
  }
  const done = finishRemovals(index);
  if (done.gone.length > 0) {
    writeIndex(done.index);
    // The server forgets them too, with the next page that reaches it (#685).
    forgetLater(done.gone);
    for (const id of done.gone) {
      try {
        localStorage.removeItem(setupKey(id));
        // openPlan3D's project of that home (plan-editor/OpenPlan3D.tsx).
        localStorage.removeItem(`domusvox.openplan3d.project.${id}`);
        localStorage.removeItem(`domusvox.openplan3d.project.${id}.sync`);
      } catch {
        // Already gone.
      }
      void versionStore()
        .removeHome(id)
        .catch(() => undefined);
    }
    index = done.index;
  }
  return index;
}

/** Saves the list of homes, e.g. after renaming or deleting one. */
export function saveHomes(index: HomeIndex): void {
  writeIndex(index);
}

/** The open home, if there is one. */
export function currentHome(): HomeEntry | undefined {
  return activeHome(loadHomes());
}

/**
 * The open home, created as "Home" when there is none yet, so the setup
 * assistant always has a home to save into.
 */
export function ensureHome(): HomeEntry {
  const index = loadHomes();
  const home = activeHome(index);
  if (home) {
    if (index.active !== home.id) writeIndex({ ...index, active: home.id });
    return home;
  }
  const name = createTranslator(chosenLanguage())("homes.defaultName");
  const added = addHome(index, name, now());
  writeIndex(added.index);
  return added.home;
}

/**
 * Sets the browser tab title: the open home first, so the tab says which home
 * it is (#214), then the page, then DomusVox.
 */
export function setPageTitle(page: string, homeName: string | null = currentHome()?.name ?? null) {
  document.title = [homeName, page, "DomusVox"].filter(Boolean).join(" · ");
}

/** Notes that the home changed just now. */
export function touch(homeId: string): void {
  writeIndex(touchHome(readIndex(), homeId, now()));
}

/** What a version holds: everything the setup assistant knows about the home, house included. */
export type HomeSnapshot = Readonly<Record<string, unknown>>;

const DB_NAME = "domusvox";
const DB_STORE = "versions";

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new Error("IndexedDB request failed"));
    };
  });
}

/**
 * Versions in IndexedDB, one record per home holding its versions, oldest
 * first. A home keeps at most as many versions as the core's default policy keeps.
 */
class IndexedDbVersionStore implements VersionStore<HomeSnapshot> {
  #db: Promise<IDBDatabase> | undefined;
  /** Saves run one after the other, so two quick saves never overwrite each other. */
  #queue: Promise<unknown> = Promise.resolve();

  #open(): Promise<IDBDatabase> {
    this.#db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(DB_STORE);
      };
      req.onsuccess = () => {
        resolve(req.result);
      };
      req.onerror = () => {
        reject(req.error ?? new Error("IndexedDB not available"));
      };
    });
    return this.#db;
  }

  async #read(homeId: string): Promise<StoredVersion<HomeSnapshot>[]> {
    const db = await this.#open();
    const value: unknown = await request(
      db.transaction(DB_STORE, "readonly").objectStore(DB_STORE).get(homeId),
    );
    return Array.isArray(value) ? (value as StoredVersion<HomeSnapshot>[]) : [];
  }

  async #write(homeId: string, versions: readonly StoredVersion<HomeSnapshot>[]): Promise<void> {
    const db = await this.#open();
    const tx = db.transaction(DB_STORE, "readwrite");
    tx.objectStore(DB_STORE).put(versions, homeId);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error("IndexedDB write failed"));
      };
    });
  }

  save(homeId: string, content: HomeSnapshot, options: SaveOptions): Promise<number> {
    const run = this.#queue.then(async () => {
      const plan = planSave(await this.#read(homeId), content, options);
      if (plan.changed) await this.#write(homeId, plan.keep);
      return plan.version;
    });
    this.#queue = run.catch(() => undefined);
    return run;
  }

  async list(homeId: string): Promise<readonly VersionInfo[]> {
    await this.#queue;
    return (await this.#read(homeId))
      .map(({ version, savedAt, source, size }) => ({ version, savedAt, source, size }))
      .reverse();
  }

  async load(homeId: string, version: number): Promise<HomeSnapshot | undefined> {
    await this.#queue;
    return (await this.#read(homeId)).find((v) => v.version === version)?.content;
  }

  async removeHome(homeId: string): Promise<void> {
    await this.#queue;
    const db = await this.#open();
    const tx = db.transaction(DB_STORE, "readwrite");
    tx.objectStore(DB_STORE).delete(homeId);
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        resolve();
      };
    });
  }
}

let store: VersionStore<HomeSnapshot> | undefined;

/** The versions of all homes in this browser; in memory where IndexedDB is missing (tests). */
export function versionStore(): VersionStore<HomeSnapshot> {
  store ??=
    typeof indexedDB === "undefined"
      ? new MemoryVersionStore<HomeSnapshot>()
      : new IndexedDbVersionStore();
  return store;
}
