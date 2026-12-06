/**
 * Versions and branches of a house kept as IFCX layers (D57, #344).
 *
 * A version is an ordered list of named layers ("built", "furnishing", …),
 * weakest first. Layer contents are stored once by their hash, so a new
 * version that changes one layer stores only that layer. A branch is a name
 * pointing at its newest version ("main", "barrier-free conversion");
 * versions point at their parent, so the history of a branch is a chain.
 *
 * The core only knows the `LayerStore` interface; the memory store below is
 * for tests and the browser demo, the SQLite store lives in the hub (#52).
 */
import { flatten, ifcxLayer, type IfcxFile, type IfcxSchemas } from "./ifcx.ts";
import { hash128 } from "./ifcx-house.ts";

/** The first branch of every house. */
export const MAIN_BRANCH = "main";

export interface LayerRef {
  readonly name: string;
  /** Hash of the layer's JSON. */
  readonly hash: string;
}

export interface LayerVersion {
  readonly id: string;
  readonly branch: string;
  /** The version this one was made from; missing for the first. */
  readonly parent?: string;
  /** ISO 8601. */
  readonly at: string;
  /** Who or what made it: "setup", "openPlan3D", "laserlog", "import: architect" … */
  readonly origin: string;
  readonly message?: string;
  readonly layers: readonly LayerRef[];
}

export interface Branch {
  readonly name: string;
  readonly head: string;
  /** The version the branch was started from; missing for main. */
  readonly from?: string;
}

export interface NewVersion {
  readonly origin: string;
  readonly message?: string;
  /** ISO 8601; now if missing. */
  readonly at?: string;
  /** All layers of the new version in order. */
  readonly layers: readonly { readonly name: string; readonly file: IfcxFile }[];
}

export interface LayerStore {
  branches(): Promise<readonly Branch[]>;
  /** Adds a version on top of a branch; creates main with the first version. */
  commit(branch: string, version: NewVersion): Promise<LayerVersion>;
  /** Starts a branch at an existing version. */
  createBranch(name: string, from: string): Promise<Branch>;
  deleteBranch(name: string): Promise<void>;
  /** Versions of a branch, newest first, following parents back to the first. */
  history(branch: string): Promise<readonly LayerVersion[]>;
  version(id: string): Promise<LayerVersion | undefined>;
  /** The layers of a version in order. */
  layers(id: string): Promise<readonly { readonly name: string; readonly file: IfcxFile }[]>;
}

export class LayerStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LayerStoreError";
  }
}

/** The hash a layer is stored under. */
export const layerHash = (file: IfcxFile): string => hash128(JSON.stringify(file));

/** A valid branch name: words, digits, spaces, dashes; not empty. */
export function isBranchName(name: string): boolean {
  return /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,63}$/u.test(name);
}

/**
 * One plain .ifcx file for a version: the layers merged into one, later
 * layers winning, as any IFCX viewer would show the stack.
 */
export function exportIfcx(
  layers: readonly IfcxFile[],
  id: string,
  options: { readonly author?: string; readonly timestamp?: string } = {},
): IfcxFile {
  const schemas: Record<string, IfcxSchemas[string]> = {};
  const imports = new Set<string>();
  for (const layer of layers) {
    Object.assign(schemas, layer.schemas);
    for (const entry of layer.imports) imports.add(entry.uri);
  }
  const data = [...flatten(layers).values()].map((node) => ({
    path: node.path,
    ...(Object.keys(node.children).length > 0 && { children: node.children }),
    ...(Object.keys(node.inherits).length > 0 && { inherits: node.inherits }),
    ...(Object.keys(node.attributes).length > 0 && { attributes: node.attributes }),
  }));
  return ifcxLayer(id, data, { ...options, schemas, imports: [...imports] });
}

/** Keeps everything in memory: tests, the browser demo. */
export class MemoryLayerStore implements LayerStore {
  readonly #blobs = new Map<string, IfcxFile>();
  readonly #versions = new Map<string, LayerVersion>();
  readonly #branches = new Map<string, Branch>();
  #count = 0;

  branches(): Promise<readonly Branch[]> {
    return Promise.resolve([...this.#branches.values()]);
  }

  commit(branch: string, next: NewVersion): Promise<LayerVersion> {
    const head = this.#branches.get(branch);
    if (!head && (branch !== MAIN_BRANCH || this.#branches.size > 0)) {
      return Promise.reject(new LayerStoreError(`No branch "${branch}"`));
    }
    const layers = next.layers.map(({ name, file }) => {
      const hash = layerHash(file);
      this.#blobs.set(hash, file);
      return { name, hash };
    });
    const version: LayerVersion = {
      id: `v${String(++this.#count)}`,
      branch,
      ...(head && { parent: head.head }),
      at: next.at ?? new Date().toISOString(),
      origin: next.origin,
      ...(next.message !== undefined && { message: next.message }),
      layers,
    };
    this.#versions.set(version.id, version);
    this.#branches.set(branch, { ...(head ?? { name: branch }), head: version.id });
    return Promise.resolve(version);
  }

  createBranch(name: string, from: string): Promise<Branch> {
    if (!isBranchName(name)) return Promise.reject(new LayerStoreError(`Bad name "${name}"`));
    if (this.#branches.has(name)) return Promise.reject(new LayerStoreError(`"${name}" exists`));
    if (!this.#versions.has(from)) return Promise.reject(new LayerStoreError(`No version ${from}`));
    const branch = { name, head: from, from };
    this.#branches.set(name, branch);
    return Promise.resolve(branch);
  }

  deleteBranch(name: string): Promise<void> {
    if (name === MAIN_BRANCH) return Promise.reject(new LayerStoreError("main stays"));
    this.#branches.delete(name);
    return Promise.resolve();
  }

  history(branch: string): Promise<readonly LayerVersion[]> {
    const out: LayerVersion[] = [];
    let id: string | undefined = this.#branches.get(branch)?.head;
    while (id) {
      const version = this.#versions.get(id);
      if (!version) break;
      out.push(version);
      id = version.parent;
    }
    return Promise.resolve(out);
  }

  version(id: string): Promise<LayerVersion | undefined> {
    return Promise.resolve(this.#versions.get(id));
  }

  layers(id: string): Promise<readonly { readonly name: string; readonly file: IfcxFile }[]> {
    const version = this.#versions.get(id);
    if (!version) return Promise.reject(new LayerStoreError(`No version ${id}`));
    return Promise.resolve(
      version.layers.map(({ name, hash }) => {
        const file = this.#blobs.get(hash);
        if (!file) throw new LayerStoreError(`Missing layer ${hash}`);
        return { name, file };
      }),
    );
  }
}
