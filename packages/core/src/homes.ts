/**
 * Several homes and their versions (#214, #215, decision D51).
 *
 * A person can keep more than one home: their own, a house they manage
 * ("Haus 48"), an office building, or a quick trial with another address.
 * Each home has a name and its own saved versions, so an earlier state can be
 * brought back. This module only holds the rules; where homes and versions
 * are kept is up to an adapter behind {@link VersionStore} and the index
 * functions below (decision D36: everything goes through storage interfaces).
 */

/** One home in the list. */
export interface HomeEntry {
  /** Stable, short and safe in keys and file names: [a-z0-9-], at most 40 characters. */
  readonly id: string;
  /** What the person calls it: "Home", "Haus 48", "Office building". */
  readonly name: string;
  /** ISO 8601. */
  readonly createdAt: string;
  /** ISO 8601, the last time something of this home was saved. */
  readonly changedAt: string;
}

/** A home that was deleted a moment ago and can still come back (undo instead of a dialog). */
export interface RemovedHome extends HomeEntry {
  readonly removedAt: string;
}

/** The list of homes and which one is open. */
export interface HomeIndex {
  readonly homes: readonly HomeEntry[];
  /** The open home; none when there is no home yet. */
  readonly active?: string | undefined;
  /** Deleted homes whose data is still kept until the deletion is final. */
  readonly removed?: readonly RemovedHome[] | undefined;
}

export const EMPTY_INDEX: HomeIndex = { homes: [] };

/** Longest name kept; longer names are cut. */
export const MAX_NAME = 60;

const ID_PATTERN = /^[a-z0-9-]{1,40}$/;

export function isHomeId(id: unknown): id is string {
  return typeof id === "string" && ID_PATTERN.test(id);
}

/** A tidy name: single spaces, no control characters, at most {@link MAX_NAME} characters. */
export function cleanName(name: string): string {
  return (
    name
      // eslint-disable-next-line no-control-regex -- control characters are exactly what goes
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_NAME)
      .trim()
  );
}

/** The name itself if free, otherwise "Name 2", "Name 3" …, ignoring case. */
export function uniqueName(index: HomeIndex, wanted: string, exceptId?: string): string {
  const base = cleanName(wanted);
  const taken = new Set(
    index.homes.filter((h) => h.id !== exceptId).map((h) => h.name.toLocaleLowerCase()),
  );
  if (!taken.has(base.toLocaleLowerCase())) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, MAX_NAME - String(n).length - 1)} ${String(n)}`;
    if (!taken.has(candidate.toLocaleLowerCase())) return candidate;
  }
}

/** A new id that is not used yet, from the name where possible ("haus-48"). */
export function newHomeId(index: HomeIndex, name: string, random: () => number = Math.random) {
  const used = new Set([...index.homes, ...(index.removed ?? [])].map((h) => h.id));
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 33);
  // After the line above, dashes never come twice in a row: trim one at either end.
  const trimmed = slug.startsWith("-") ? slug.slice(1) : slug;
  const cut = trimmed.slice(0, 32);
  const id = cut.endsWith("-") ? cut.slice(0, -1) : cut;
  if (id && !used.has(id)) return id;
  for (;;) {
    const suffix = Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, "0");
    const candidate = id ? `${id}-${suffix}` : `home-${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** Adds a home with the given name (made unique) and opens it. */
export function addHome(
  index: HomeIndex,
  name: string,
  now: string,
  random?: () => number,
): { index: HomeIndex; home: HomeEntry } {
  const unique = uniqueName(index, name);
  const home: HomeEntry = {
    id: newHomeId(index, unique, random),
    name: unique,
    createdAt: now,
    changedAt: now,
  };
  return { index: { ...index, homes: [...index.homes, home], active: home.id }, home };
}

/**
 * Takes over a home another device set up, under the same id, so both save into
 * the same versions on the DomusVox server (#52). It opens. A home with that id
 * that was just deleted here is replaced, not deleted later.
 */
export function adoptHome(
  index: HomeIndex,
  home: { readonly id: string; readonly name: string },
  now: string,
): HomeIndex {
  if (!isHomeId(home.id)) return index;
  if (index.homes.some((h) => h.id === home.id)) return openHome(index, home.id);
  const entry: HomeEntry = {
    id: home.id,
    name: uniqueName(index, cleanName(home.name) || home.id),
    createdAt: now,
    changedAt: now,
  };
  const removed = index.removed?.filter((h) => h.id !== home.id);
  return {
    homes: [...index.homes, entry],
    active: home.id,
    ...(removed && removed.length > 0 && { removed }),
  };
}

export function renameHome(index: HomeIndex, id: string, name: string): HomeIndex {
  const clean = cleanName(name);
  if (!clean) return index;
  const unique = uniqueName(index, clean, id);
  return { ...index, homes: index.homes.map((h) => (h.id === id ? { ...h, name: unique } : h)) };
}

export function openHome(index: HomeIndex, id: string): HomeIndex {
  return index.homes.some((h) => h.id === id) ? { ...index, active: id } : index;
}

/** Notes that something of the home was saved. */
export function touchHome(index: HomeIndex, id: string, now: string): HomeIndex {
  return { ...index, homes: index.homes.map((h) => (h.id === id ? { ...h, changedAt: now } : h)) };
}

/**
 * Takes a home off the list but keeps its data, so the deletion can be undone.
 * If it was open, the most recently changed other home opens.
 */
export function removeHome(index: HomeIndex, id: string, now: string): HomeIndex {
  const home = index.homes.find((h) => h.id === id);
  if (!home) return index;
  const homes = index.homes.filter((h) => h.id !== id);
  const active =
    index.active === id
      ? [...homes].sort((a, b) => b.changedAt.localeCompare(a.changedAt))[0]?.id
      : index.active;
  return {
    homes,
    active,
    removed: [...(index.removed ?? []), { ...home, removedAt: now }],
  };
}

/** Brings a deleted home back, open, as long as its deletion is not final yet. */
export function undoRemove(index: HomeIndex, id: string): HomeIndex {
  const home = index.removed?.find((h) => h.id === id);
  if (!home) return index;
  const entry: HomeEntry = {
    id: home.id,
    name: home.name,
    createdAt: home.createdAt,
    changedAt: home.changedAt,
  };
  return {
    homes: [...index.homes, entry],
    active: id,
    removed: index.removed?.filter((h) => h.id !== id),
  };
}

/** Makes all deletions final. Returns the ids whose data must now be deleted. */
export function finishRemovals(index: HomeIndex): { index: HomeIndex; gone: readonly string[] } {
  const gone = (index.removed ?? []).map((h) => h.id);
  if (gone.length === 0) return { index, gone };
  return { index: { homes: index.homes, active: index.active }, gone };
}

/** The open home, or the first one if the open one is missing. */
export function activeHome(index: HomeIndex): HomeEntry | undefined {
  return index.homes.find((h) => h.id === index.active) ?? index.homes[0];
}

/** Reads a stored index; anything unreadable becomes an empty list instead of an error. */
export function parseHomeIndex(raw: unknown): HomeIndex {
  if (typeof raw !== "object" || raw === null) return EMPTY_INDEX;
  const value = raw as { homes?: unknown; active?: unknown; removed?: unknown };
  const entry = (h: unknown): HomeEntry | undefined => {
    if (typeof h !== "object" || h === null) return undefined;
    const e = h as Record<string, unknown>;
    if (!isHomeId(e.id) || typeof e.name !== "string") return undefined;
    const createdAt = typeof e.createdAt === "string" ? e.createdAt : "";
    const changedAt = typeof e.changedAt === "string" ? e.changedAt : createdAt;
    return { id: e.id, name: cleanName(e.name) || e.id, createdAt, changedAt };
  };
  const list = (v: unknown): readonly unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);
  const seen = new Set<string>();
  const homes = list(value.homes)
    .map(entry)
    .filter((h): h is HomeEntry => h !== undefined && !seen.has(h.id) && !!seen.add(h.id));
  const removed = list(value.removed)
    .map((h) => {
      const e = entry(h);
      const removedAt = (h as { removedAt?: unknown }).removedAt;
      return e && typeof removedAt === "string" && !seen.has(e.id)
        ? { ...e, removedAt }
        : undefined;
    })
    .filter((h): h is RemovedHome => h !== undefined);
  const active = isHomeId(value.active) && seen.has(value.active) ? value.active : homes[0]?.id;
  return removed.length > 0 ? { homes, active, removed } : { homes, active };
}

/** Where a version came from, shown next to its time. */
export type VersionSource =
  | "setup"
  | "editor"
  | "walk"
  | "openplan3d"
  | "laserlog"
  | "restore"
  | "import"
  | "devices"
  | "memory"
  | "electrical"
  | "network"
  | "zones"
  | "pipes"
  | "heating"
  | "topics"
  | "ai"
  /** Changed on this device while the server did not see it, sent later (#685). */
  | "device"
  /** Kept from this device because another one saved first (#685). */
  | "kept";

/** One saved version of a home, without its content. */
export interface VersionInfo {
  /** Counts up per home and is never reused. */
  readonly version: number;
  /** ISO 8601. */
  readonly savedAt: string;
  readonly source: VersionSource;
  /** Size of the stored content in characters, to show where space goes. */
  readonly size: number;
}

export interface SaveOptions {
  readonly source: VersionSource;
  /** ISO 8601; now if missing. */
  readonly at?: string;
}

/**
 * Keeps the versions of every home (house chronicle, feature F7). Content is
 * opaque to the store: the house model, or everything the setup knows about it.
 */
export interface VersionStore<T> {
  /** Saves a version; returns its number, or the number of the last one if nothing changed. */
  save(homeId: string, content: T, options: SaveOptions): Promise<number>;
  /** All versions of a home, newest first. */
  list(homeId: string): Promise<readonly VersionInfo[]>;
  load(homeId: string, version: number): Promise<T | undefined>;
  /** Deletes all versions of a home. */
  removeHome(homeId: string): Promise<void>;
}

/** How many versions a home keeps. */
export interface VersionPolicy {
  /** The newest this many are always kept. */
  readonly keep: number;
  /**
   * A save this soon after the last one from the same source replaces it, so
   * a burst of saves (every stroke in a drawing program) leaves one version.
   */
  readonly mergeWithinMs: number;
}

export const DEFAULT_VERSION_POLICY: VersionPolicy = { keep: 50, mergeWithinMs: 60_000 };

export interface StoredVersion<T> extends VersionInfo {
  readonly content: T;
}

/**
 * What a save does to a home's versions, newest last: appended, merged into
 * the last one, or nothing at all because the content is the same. Adapters
 * call this so every store keeps versions the same way.
 */
export function planSave<T>(
  existing: readonly StoredVersion<T>[],
  content: T,
  options: SaveOptions,
  policy: VersionPolicy = DEFAULT_VERSION_POLICY,
): { readonly keep: readonly StoredVersion<T>[]; readonly version: number; changed: boolean } {
  const at = options.at ?? new Date().toISOString();
  const text = JSON.stringify(content);
  const last = existing.at(-1);
  if (last && JSON.stringify(last.content) === text) {
    return { keep: existing, version: last.version, changed: false };
  }
  const merge =
    last?.source === options.source &&
    options.source !== "restore" &&
    Date.parse(at) - Date.parse(last.savedAt) < policy.mergeWithinMs &&
    Date.parse(at) >= Date.parse(last.savedAt);
  const next = Math.max(0, ...existing.map((v) => v.version)) + 1;
  const stored: StoredVersion<T> = {
    version: merge ? last.version : next,
    savedAt: at,
    source: options.source,
    size: text.length,
    content: copy(content),
  };
  const all = merge ? [...existing.slice(0, -1), stored] : [...existing, stored];
  return { keep: all.slice(-policy.keep), version: stored.version, changed: true };
}

/** Keeps versions in memory. For tests and pages without storage. */
export class MemoryVersionStore<T> implements VersionStore<T> {
  readonly #homes = new Map<string, readonly StoredVersion<T>[]>();
  readonly #policy: VersionPolicy;

  constructor(policy: VersionPolicy = DEFAULT_VERSION_POLICY) {
    this.#policy = policy;
  }

  save(homeId: string, content: T, options: SaveOptions): Promise<number> {
    const plan = planSave(this.#homes.get(homeId) ?? [], content, options, this.#policy);
    this.#homes.set(homeId, plan.keep);
    return Promise.resolve(plan.version);
  }

  list(homeId: string): Promise<readonly VersionInfo[]> {
    const versions = this.#homes.get(homeId) ?? [];
    return Promise.resolve(
      versions
        .map(({ version, savedAt, source, size }) => ({ version, savedAt, source, size }))
        .reverse(),
    );
  }

  load(homeId: string, version: number): Promise<T | undefined> {
    const found = this.#homes.get(homeId)?.find((v) => v.version === version);
    return Promise.resolve(found ? copy(found.content) : undefined);
  }

  removeHome(homeId: string): Promise<void> {
    this.#homes.delete(homeId);
    return Promise.resolve();
  }
}

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
