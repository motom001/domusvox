/**
 * IFCX layers, versions and branches in one SQLite file (D57, #344, #52).
 * Uses Node's built-in SQLite (`node:sqlite`), so the container needs no
 * native module. One file per house; a backup is a copy of that file.
 */
import { DatabaseSync } from "node:sqlite";
import {
  LayerStoreError,
  MAIN_BRANCH,
  isBranchName,
  layerHash,
  type Branch,
  type IfcxFile,
  type LayerStore,
  type LayerVersion,
  type NewVersion,
} from "@domusvox/core";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS layer (hash TEXT PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS version (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT UNIQUE NOT NULL,
    branch TEXT NOT NULL,
    parent TEXT,
    at TEXT NOT NULL,
    origin TEXT NOT NULL,
    message TEXT,
    layers TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS branch (name TEXT PRIMARY KEY, head TEXT NOT NULL, origin TEXT);
  PRAGMA user_version = 1;
`;

interface VersionRow {
  id: string;
  branch: string;
  parent: string | null;
  at: string;
  origin: string;
  message: string | null;
  layers: string;
}

interface BranchRow {
  name: string;
  head: string;
  origin: string | null;
}

const toVersion = (row: VersionRow): LayerVersion => ({
  id: row.id,
  branch: row.branch,
  ...(row.parent !== null && { parent: row.parent }),
  at: row.at,
  origin: row.origin,
  ...(row.message !== null && { message: row.message }),
  layers: JSON.parse(row.layers) as LayerVersion["layers"],
});

const toBranch = (row: BranchRow): Branch => ({
  name: row.name,
  head: row.head,
  ...(row.origin !== null && { from: row.origin }),
});

export class SqliteLayerStore implements LayerStore {
  readonly #db: DatabaseSync;

  /** `path` is a file in the data folder, or ":memory:" for tests. */
  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec("PRAGMA journal_mode = WAL;");
    this.#db.exec(SCHEMA);
  }

  close(): void {
    this.#db.close();
  }

  #branch(name: string): Branch | undefined {
    const row = this.#db.prepare("SELECT * FROM branch WHERE name = ?").get(name) as
      BranchRow | undefined;
    return row && toBranch(row);
  }

  branches(): Promise<readonly Branch[]> {
    const rows = this.#db.prepare("SELECT * FROM branch ORDER BY rowid").all() as unknown;
    return Promise.resolve((rows as BranchRow[]).map(toBranch));
  }

  commit(branch: string, next: NewVersion): Promise<LayerVersion> {
    const head = this.#branch(branch);
    const count = this.#db.prepare("SELECT count(*) AS n FROM branch").get() as { n: number };
    if (!head && (branch !== MAIN_BRANCH || count.n > 0)) {
      return Promise.reject(new LayerStoreError(`No branch "${branch}"`));
    }
    const layers = next.layers.map(({ name, file }) => ({ name, hash: layerHash(file), file }));
    const insertLayer = this.#db.prepare("INSERT OR IGNORE INTO layer (hash, json) VALUES (?, ?)");
    this.#db.exec("BEGIN");
    try {
      for (const layer of layers) insertLayer.run(layer.hash, JSON.stringify(layer.file));
      const seq = this.#db.prepare("SELECT coalesce(max(seq), 0) + 1 AS n FROM version").get() as {
        n: number;
      };
      const version: LayerVersion = {
        id: `v${String(seq.n)}`,
        branch,
        ...(head && { parent: head.head }),
        at: next.at ?? new Date().toISOString(),
        origin: next.origin,
        ...(next.message !== undefined && { message: next.message }),
        layers: layers.map(({ name, hash }) => ({ name, hash })),
      };
      this.#db
        .prepare(
          "INSERT INTO version (id, branch, parent, at, origin, message, layers) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          version.id,
          branch,
          version.parent ?? null,
          version.at,
          version.origin,
          version.message ?? null,
          JSON.stringify(version.layers),
        );
      this.#db
        .prepare(
          "INSERT INTO branch (name, head) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET head = excluded.head",
        )
        .run(branch, version.id);
      this.#db.exec("COMMIT");
      return Promise.resolve(version);
    } catch (error) {
      this.#db.exec("ROLLBACK");
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  createBranch(name: string, from: string): Promise<Branch> {
    if (!isBranchName(name)) return Promise.reject(new LayerStoreError(`Bad name "${name}"`));
    if (this.#branch(name)) return Promise.reject(new LayerStoreError(`"${name}" exists`));
    if (!this.#db.prepare("SELECT 1 FROM version WHERE id = ?").get(from)) {
      return Promise.reject(new LayerStoreError(`No version ${from}`));
    }
    this.#db
      .prepare("INSERT INTO branch (name, head, origin) VALUES (?, ?, ?)")
      .run(name, from, from);
    return Promise.resolve({ name, head: from, from });
  }

  deleteBranch(name: string): Promise<void> {
    if (name === MAIN_BRANCH) return Promise.reject(new LayerStoreError("main stays"));
    this.#db.prepare("DELETE FROM branch WHERE name = ?").run(name);
    return Promise.resolve();
  }

  history(branch: string): Promise<readonly LayerVersion[]> {
    const select = this.#db.prepare("SELECT * FROM version WHERE id = ?");
    const out: LayerVersion[] = [];
    let id: string | undefined = this.#branch(branch)?.head;
    while (id) {
      const row = select.get(id) as VersionRow | undefined;
      if (!row) break;
      const version = toVersion(row);
      out.push(version);
      id = version.parent;
    }
    return Promise.resolve(out);
  }

  version(id: string): Promise<LayerVersion | undefined> {
    const row = this.#db.prepare("SELECT * FROM version WHERE id = ?").get(id) as
      VersionRow | undefined;
    return Promise.resolve(row && toVersion(row));
  }

  async layers(id: string): Promise<readonly { readonly name: string; readonly file: IfcxFile }[]> {
    const version = await this.version(id);
    if (!version) throw new LayerStoreError(`No version ${id}`);
    const select = this.#db.prepare("SELECT json FROM layer WHERE hash = ?");
    return version.layers.map(({ name, hash }) => {
      const row = select.get(hash) as { json: string } | undefined;
      if (!row) throw new LayerStoreError(`Missing layer ${hash}`);
      return { name, file: JSON.parse(row.json) as IfcxFile };
    });
  }
}
