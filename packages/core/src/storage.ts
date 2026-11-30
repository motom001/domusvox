/**
 * Storage interfaces (decision D36: files per level plus SQLite, no database
 * server). The core only knows these interfaces; adapters for files, SQLite
 * or later a database server implement them. Nothing else in DomusVox may
 * read or write storage directly, so swapping the adapter changes nothing else.
 */
import type { DeviceState } from "./integration.ts";
import type { House } from "./model.ts";

/** Stores the house model (building, apartment and household levels). */
export interface ModelStore {
  /** The current model, or undefined if none was saved yet (onboarding starts). */
  load(): Promise<House | undefined>;
  /** Saves a new version of the model. Returns the version number. */
  save(house: House): Promise<number>;
  /** Version numbers, oldest first (house chronicle, feature F7). */
  versions(): Promise<readonly number[]>;
  /** A specific earlier version. */
  loadVersion(version: number): Promise<House | undefined>;
}

/** Something that happened in the house, e.g. a light was switched on. */
export interface HouseEvent {
  /** ISO 8601 time. */
  readonly at: string;
  readonly deviceId: string;
  readonly state: DeviceState;
}

export interface EventQuery {
  readonly deviceId?: string;
  /** ISO 8601, inclusive. */
  readonly from?: string;
  /** ISO 8601, exclusive. */
  readonly to?: string;
  readonly limit?: number;
}

/** Stores state history (device profile and history, feature F21). */
export interface EventStore {
  append(events: readonly HouseEvent[]): Promise<void>;
  /** Matching events, oldest first. */
  query(query?: EventQuery): Promise<readonly HouseEvent[]>;
  /** Removes events older than the given time (household data is kept short). */
  prune(before: string): Promise<number>;
}

/** Keeps everything in memory. For tests, the demo house and the browser demo. */
export class MemoryModelStore implements ModelStore {
  readonly #versions: House[] = [];

  load(): Promise<House | undefined> {
    return Promise.resolve(this.#versions.at(-1));
  }

  save(house: House): Promise<number> {
    this.#versions.push(structuredCopy(house));
    return Promise.resolve(this.#versions.length);
  }

  versions(): Promise<readonly number[]> {
    return Promise.resolve(this.#versions.map((_, index) => index + 1));
  }

  loadVersion(version: number): Promise<House | undefined> {
    return Promise.resolve(this.#versions[version - 1]);
  }
}

export class MemoryEventStore implements EventStore {
  #events: HouseEvent[] = [];

  append(events: readonly HouseEvent[]): Promise<void> {
    this.#events.push(...events);
    this.#events.sort((a, b) => a.at.localeCompare(b.at));
    return Promise.resolve();
  }

  query(query: EventQuery = {}): Promise<readonly HouseEvent[]> {
    const matches = this.#events.filter(
      (e) =>
        (query.deviceId === undefined || e.deviceId === query.deviceId) &&
        (query.from === undefined || e.at >= query.from) &&
        (query.to === undefined || e.at < query.to),
    );
    return Promise.resolve(query.limit === undefined ? matches : matches.slice(-query.limit));
  }

  prune(before: string): Promise<number> {
    const count = this.#events.length;
    this.#events = this.#events.filter((e) => e.at >= before);
    return Promise.resolve(count - this.#events.length);
  }
}

/** A deep copy, so a saved version cannot change afterwards. */
function structuredCopy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
