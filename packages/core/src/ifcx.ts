/**
 * IFCX in the core (decision D57, #344). The house is a stack of IFCX
 * layers; this module is the one place that knows the IFCX file format,
 * so a change in the alpha standard only touches this file.
 *
 * Semantics follow the official reference implementation
 * (buildingSMART/IFC5-development, src/ifcx-core, MIT):
 * - Federation: all layers are merged in order; a later layer wins.
 * - Flattening: one node per path; children, inherits and attributes are
 *   merged key by key, later wins; `null` removes the key.
 * - Composition: a node takes the children and attributes of what it
 *   inherits, then its own; a child entry points to another node's path.
 *
 * Deviation: an attribute set to `null` is removed here. The reference
 * keeps the null value; its own diff writes null for "removed", so this
 * reading keeps diff and federation inverse to each other.
 */

/** The IFCX version DomusVox reads and writes. Pinned on purpose (D57). */
export const IFCX_VERSION = "ifcx_alpha";

/** Standard schema files the official examples import. */
export const IFCX_STANDARD_IMPORTS: readonly string[] = [
  "https://ifcx.dev/@standards.buildingsmart.org/ifc/core/ifc@v5a.ifcx", // pii-check: ignore
  "https://ifcx.dev/@standards.buildingsmart.org/ifc/core/prop@v5a.ifcx", // pii-check: ignore
  "https://ifcx.dev/@openusd.org/usd@v1.ifcx", // pii-check: ignore
];

export interface IfcxHeader {
  readonly id: string;
  readonly ifcxVersion: string;
  readonly dataVersion: string;
  readonly author: string;
  readonly timestamp: string;
}

export type IfcxDataType =
  | "Boolean"
  | "String"
  | "DateTime"
  | "Enum"
  | "Integer"
  | "Real"
  | "Reference"
  | "Object"
  | "Array";

export interface IfcxValueDescription {
  readonly dataType: IfcxDataType;
  readonly optional?: boolean;
  readonly inherits?: readonly string[];
  readonly enumRestrictions?: { readonly options: readonly string[] };
  readonly objectRestrictions?: {
    readonly values: Readonly<Record<string, IfcxValueDescription>>;
  };
  readonly arrayRestrictions?: { readonly value: IfcxValueDescription };
  readonly quantityKind?: string;
}

export interface IfcxSchema {
  readonly uri?: string;
  readonly value: IfcxValueDescription;
}

export type IfcxSchemas = Readonly<Record<string, IfcxSchema>>;

export interface IfcxNode {
  readonly path: string;
  readonly children?: Readonly<Record<string, string | null>>;
  readonly inherits?: Readonly<Record<string, string | null>>;
  readonly attributes?: Readonly<Record<string, unknown>>;
}

export interface IfcxFile {
  readonly header: IfcxHeader;
  readonly imports: readonly { readonly uri: string }[];
  readonly schemas: IfcxSchemas;
  readonly data: readonly IfcxNode[];
}

/** One node per path after federation and flattening. */
export interface FlatNode {
  readonly path: string;
  readonly children: Readonly<Record<string, string>>;
  readonly inherits: Readonly<Record<string, string>>;
  readonly attributes: Readonly<Record<string, unknown>>;
}

/** A node after composition: inherits and children resolved into a tree. */
export interface ComposedNode {
  /** Path of the node this was composed from. */
  readonly path: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly children: ReadonlyMap<string, ComposedNode>;
}

export class IfcxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IfcxError";
  }
}

/** A new IFCX layer with DomusVox defaults for the header. */
export function ifcxLayer(
  id: string,
  data: readonly IfcxNode[],
  options: {
    readonly author?: string;
    readonly timestamp?: string;
    readonly schemas?: IfcxSchemas;
    readonly imports?: readonly string[];
  } = {},
): IfcxFile {
  return {
    header: {
      id,
      ifcxVersion: IFCX_VERSION,
      dataVersion: "1.0.0",
      author: options.author ?? "DomusVox",
      timestamp: options.timestamp ?? new Date().toISOString(),
    },
    imports: (options.imports ?? IFCX_STANDARD_IMPORTS).map((uri) => ({ uri })),
    schemas: options.schemas ?? {},
    data,
  };
}

/** Throws unless the file is an IFCX file of the pinned version. */
export function assertIfcxFile(value: unknown): asserts value is IfcxFile {
  const file = value as Partial<IfcxFile> | null;
  if (typeof file !== "object" || file === null) throw new IfcxError("Not an IFCX file");
  if (file.header?.ifcxVersion !== IFCX_VERSION) {
    throw new IfcxError(
      `Unsupported IFCX version "${String(file.header?.ifcxVersion)}", expected "${IFCX_VERSION}"`,
    );
  }
  if (!Array.isArray(file.data)) throw new IfcxError("IFCX file without data");
  for (const node of file.data as unknown[]) {
    const path = (node as { path?: unknown } | null)?.path;
    if (typeof path !== "string" || path === "") {
      throw new IfcxError("IFCX node without path");
    }
  }
}

function mergeInto<T>(
  target: Map<string, T>,
  source: Readonly<Record<string, T | null>> | undefined,
): void {
  if (!source) return;
  for (const [key, value] of Object.entries(source)) {
    if (value === null) target.delete(key);
    else target.set(key, value);
  }
}

/** Merges layers in order (later wins) into one node per path. */
export function flatten(layers: readonly IfcxFile[]): Map<string, FlatNode> {
  const merged = new Map<
    string,
    {
      children: Map<string, string>;
      inherits: Map<string, string>;
      attributes: Map<string, unknown>;
    }
  >();
  for (const layer of layers) {
    for (const node of layer.data) {
      let flat = merged.get(node.path);
      if (!flat) {
        flat = { children: new Map(), inherits: new Map(), attributes: new Map() };
        merged.set(node.path, flat);
      }
      mergeInto(flat.children, node.children);
      mergeInto(flat.inherits, node.inherits);
      mergeInto(flat.attributes, node.attributes);
    }
  }
  const nodes = new Map<string, FlatNode>();
  for (const [path, flat] of merged) {
    nodes.set(path, {
      path,
      children: Object.fromEntries(flat.children),
      inherits: Object.fromEntries(flat.inherits),
      attributes: Object.fromEntries(flat.attributes),
    });
  }
  return nodes;
}

/** Schemas of all layers, later wins. */
export function federatedSchemas(layers: readonly IfcxFile[]): IfcxSchemas {
  return Object.assign({}, ...layers.map((layer) => layer.schemas)) as IfcxSchemas;
}

/** Paths that are no node's child and inherited by nobody: the tops of the tree. */
export function roots(nodes: ReadonlyMap<string, FlatNode>): string[] {
  const referenced = new Set<string>();
  for (const node of nodes.values()) {
    for (const target of Object.values(node.children)) referenced.add(target);
    for (const target of Object.values(node.inherits)) referenced.add(target);
  }
  return [...nodes.keys()].filter((path) => !referenced.has(path)).sort();
}

/** Composes the tree below a path; throws on cycles or missing targets. */
export function composeNode(
  nodes: ReadonlyMap<string, FlatNode>,
  path: string,
  visiting: ReadonlySet<string> = new Set(),
): ComposedNode {
  if (visiting.has(path)) throw new IfcxError(`Cycle at "${path}"`);
  const next = new Set(visiting).add(path);
  const flat = nodes.get(path);
  if (!flat) throw new IfcxError(`Unknown node "${path}"`);
  const attributes: Record<string, unknown> = {};
  const children = new Map<string, ComposedNode>();
  for (const target of Object.values(flat.inherits)) {
    const base = composeNode(nodes, target, next);
    for (const [name, child] of base.children) children.set(name, child);
    Object.assign(attributes, base.attributes);
  }
  for (const [name, target] of Object.entries(flat.children)) {
    children.set(name, composeNode(nodes, target, next));
  }
  Object.assign(attributes, flat.attributes);
  return { path, attributes, children };
}

/** Federates and composes layers into their root trees. */
export function compose(layers: readonly IfcxFile[]): ComposedNode[] {
  const nodes = flatten(layers);
  return roots(nodes).map((path) => composeNode(nodes, path));
}

/** Depth-first walk over a composed tree, with the names leading to each node. */
export function* walk(
  node: ComposedNode,
  names: readonly string[] = [],
): Generator<{ readonly node: ComposedNode; readonly names: readonly string[] }> {
  yield { node, names };
  for (const [name, child] of node.children) yield* walk(child, [...names, name]);
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function diffRecord(
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(before)) if (!(key in after)) out[key] = null;
  for (const [key, value] of Object.entries(after)) {
    if (!same(before[key], value)) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * The layer that turns `base` into `next`: `flatten([...base, diff])`
 * equals `flatten(next)`. Used when an editor or an import returns a whole
 * model and the core keeps only what changed (D58).
 */
export function diff(
  base: readonly IfcxFile[],
  next: readonly IfcxFile[],
  id: string,
  options: { readonly author?: string; readonly timestamp?: string } = {},
): IfcxFile {
  const before = flatten(base);
  const after = flatten(next);
  const empty: FlatNode = { path: "", children: {}, inherits: {}, attributes: {} };
  const data: IfcxNode[] = [];
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(path) ?? empty;
    const b = after.get(path) ?? empty;
    const children = diffRecord(a.children, b.children) as IfcxNode["children"];
    const inherits = diffRecord(a.inherits, b.inherits) as IfcxNode["inherits"];
    const attributes = diffRecord(a.attributes, b.attributes);
    if (!children && !inherits && !attributes) continue;
    data.push({
      path,
      ...(children && { children }),
      ...(inherits && { inherits }),
      ...(attributes && { attributes }),
    });
  }
  data.sort((x, y) => x.path.localeCompare(y.path));
  const schemas = federatedSchemas(next);
  const used: Record<string, IfcxSchema> = {};
  for (const node of data) {
    for (const key of Object.keys(node.attributes ?? {})) {
      if (schemas[key]) used[key] = schemas[key];
    }
  }
  return ifcxLayer(id, data, { ...options, schemas: used });
}

/** Problems of one value against its description; empty when it fits. */
export function valueProblems(
  description: IfcxValueDescription,
  value: unknown,
  schemas: IfcxSchemas,
  where = "",
): string[] {
  if (value === undefined) return description.optional ? [] : [`${where} is missing`];
  const problems: string[] = [];
  for (const id of description.inherits ?? []) {
    const inherited = schemas[id];
    if (!inherited) problems.push(`${where} inherits unknown schema "${id}"`);
    else problems.push(...valueProblems(inherited.value, value, schemas, where));
  }
  const wrong = (kind: string) => [...problems, `${where} should be ${kind}`];
  switch (description.dataType) {
    case "Boolean":
      return typeof value === "boolean" ? problems : wrong("true or false");
    case "String":
    case "DateTime":
    case "Reference":
      return typeof value === "string" ? problems : wrong("text");
    case "Enum":
      return typeof value === "string" &&
        (description.enumRestrictions?.options ?? []).includes(value)
        ? problems
        : wrong(`one of ${(description.enumRestrictions?.options ?? []).join(", ")}`);
    case "Integer":
      return Number.isInteger(value) ? problems : wrong("a whole number");
    case "Real":
      return typeof value === "number" && Number.isFinite(value) ? problems : wrong("a number");
    case "Object": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return wrong("an object");
      }
      const record = value as Record<string, unknown>;
      for (const [key, inner] of Object.entries(description.objectRestrictions?.values ?? {})) {
        problems.push(...valueProblems(inner, record[key], schemas, `${where}.${key}`));
      }
      return problems;
    }
    case "Array": {
      if (!Array.isArray(value)) return wrong("a list");
      const inner = description.arrayRestrictions?.value;
      if (!inner) return [...problems, `${where} has a list schema without element type`];
      value.forEach((entry, index) =>
        problems.push(...valueProblems(inner, entry, schemas, `${where}[${index}]`)),
      );
      return problems;
    }
    default:
      return [...problems, `${where} has unknown data type "${String(description.dataType)}"`];
  }
}

/**
 * Checks every attribute of the flattened layers against its schema, as the
 * official viewer does before it shows a file. Returns problems instead of
 * throwing, so a check can list all of them (#346).
 */
export function schemaProblems(layers: readonly IfcxFile[], extra: IfcxSchemas = {}): string[] {
  const schemas = { ...extra, ...federatedSchemas(layers) };
  const problems: string[] = [];
  for (const node of flatten(layers).values()) {
    for (const [id, value] of Object.entries(node.attributes)) {
      const schema = schemas[id];
      const where = `${node.path} ${id}`;
      if (!schema) problems.push(`${where}: no schema`);
      else problems.push(...valueProblems(schema.value, value, schemas, where));
    }
  }
  return problems;
}
