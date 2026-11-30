/**
 * Reads a USD scene (USDZ, USDA or USDC) with the USD parser of three.js, which is
 * plain JavaScript and runs in the browser and in Node.js without native code.
 * From the scene it takes the parts that Apple RoomPlan names: walls, doors,
 * windows, openings, floors and furniture, each as a box in world coordinates.
 */
import { Vector3, type Mesh, type Object3D } from "three";
import { USDLoader } from "three/examples/jsm/loaders/USDLoader.js";
import { convexHull, type Point } from "./geometry.ts";

export type ElementKind =
  | "wall"
  | "door"
  | "window"
  | "opening"
  | "floor"
  | "object"
  /** A room label from RoomPlan (e.g. "kitchen") at the room's centre. */
  | "section";

/** One RoomPlan part, projected onto the floor plan (x = world x, y = world z). */
export interface RawElement {
  readonly kind: ElementKind;
  /** The prim name, e.g. "Wall3", "Door0", "Sofa1". */
  readonly name: string;
  /** For furniture the RoomPlan category (e.g. "Sofa"), for sections the room label (e.g. "kitchen"). */
  readonly category?: string;
  /** Name of the wall group around it (e.g. "Wall_3_grp"), which ties doors to their wall. */
  readonly group?: string;
  /** Name of the room the part belongs to, when a file holds several rooms. */
  readonly room?: string;
  /** Centre line along the longer horizontal side. */
  readonly start: Point;
  readonly end: Point;
  /** The shorter horizontal side (wall thickness, furniture depth). */
  readonly thickness: number;
  /** Height of the lower and upper edge (world y). */
  readonly bottom: number;
  readonly top: number;
  /** For floors: the floor area as triangles on the plan, to tell inside from outside. */
  readonly triangles?: readonly (readonly [Point, Point, Point])[];
}

export type ImportErrorCode = "not-usd" | "no-room";

/** A file that cannot be imported, with a code that the user interface translates. */
export class RoomPlanImportError extends Error {
  constructor(
    readonly code: ImportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RoomPlanImportError";
  }
}

/**
 * RoomPlan names parts "Wall0", "Door1", "Storage3". Groups are called "Wall_0_grp",
 * "Storage_grp" or "Floor_grp"; a group with a single part can arrive as one mesh
 * with the group's name (seen in mesh exports), so the group counts as the part.
 */
const ARCH = new Set(["Wall", "Door", "Window", "Opening", "Floor"]);

/** "Wall_0_grp" → "Wall", "Storage3" → "Storage", "Floor_grp" → "Floor". */
function baseName(name: string): string | undefined {
  const word = /^[A-Z][A-Za-z]*/.exec(name)?.[0];
  if (!word) return undefined;
  let rest = name.slice(word.length);
  if (rest.endsWith("_grp")) rest = rest.slice(0, -4);
  if (rest.startsWith("_")) rest = rest.slice(1);
  return /^\d*$/.test(rest) ? word : undefined;
}
const CONTAINERS = new Set(["Arch_grp", "Object_grp", "Mesh_grp", "Parametric_grp", "Section_grp"]);
const ROOM = /^(Room|Section)_?\d*$/i;

/** Parses USDZ, USDA or USDC bytes into a three.js scene graph. */
export function loadUsd(bytes: Uint8Array): Object3D {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  if (!(buffer instanceof ArrayBuffer) || !looksLikeUsd(bytes)) {
    throw new RoomPlanImportError("not-usd", "The file is not a USD or USDZ file.");
  }
  try {
    const scene = new USDLoader().parse(buffer);
    scene.updateMatrixWorld(true);
    return scene;
  } catch (error) {
    throw new RoomPlanImportError("not-usd", `The USD file could not be read: ${String(error)}`);
  }
}

function looksLikeUsd(bytes: Uint8Array): boolean {
  const head = new TextDecoder().decode(bytes.subarray(0, 8));
  return head.startsWith("PK") || head.startsWith("PXR-USDC") || head.startsWith("#usda");
}

function ancestors(node: Object3D): Object3D[] {
  const list: Object3D[] = [];
  for (let p = node.parent; p; p = p.parent) list.push(p);
  return list;
}

const SECTION = /^([a-z][A-Za-z]*?)\d+$/;

function classify(node: Object3D): { kind: ElementKind; category?: string } | undefined {
  if (CONTAINERS.has(node.name)) return undefined;
  const section = SECTION.exec(node.name);
  if (section?.[1] && node.parent?.name === "Section_grp") {
    return { kind: "section", category: section[1] };
  }
  const base = baseName(node.name);
  if (!base) return undefined;
  if (ARCH.has(base)) return { kind: base.toLowerCase() as ElementKind };
  const inObjects = ancestors(node).some((a) => a.name === "Object_grp");
  if (inObjects) return { kind: "object", category: base };
  return undefined;
}

/** True if a part with its own role lies below this node (then the node is only a group). */
function hasPartBelow(node: Object3D): boolean {
  return node.children.some((child) => classify(child) !== undefined || hasPartBelow(child));
}

/** All mesh vertices below `node`, in world coordinates. */
function worldVertices(node: Object3D): Vector3[] {
  const points: Vector3[] = [];
  node.traverse((child) => {
    const mesh = child as Partial<Mesh>;
    const position = mesh.isMesh ? mesh.geometry?.getAttribute("position") : undefined;
    if (!position) return;
    for (let i = 0; i < position.count; i++) {
      points.push(
        new Vector3(position.getX(i), position.getY(i), position.getZ(i)).applyMatrix4(
          child.matrixWorld,
        ),
      );
    }
  });
  return points;
}

/** The triangles of all meshes below `node`, projected onto the floor plan. */
function planTriangles(node: Object3D): [Point, Point, Point][] {
  const triangles: [Point, Point, Point][] = [];
  node.traverse((child) => {
    const mesh = child as Partial<Mesh>;
    const geometry = mesh.isMesh ? mesh.geometry : undefined;
    const position = geometry?.getAttribute("position");
    if (!geometry || !position) return;
    const at = (i: number): Point => {
      const v = new Vector3(position.getX(i), position.getY(i), position.getZ(i)).applyMatrix4(
        child.matrixWorld,
      );
      return { x: v.x, y: v.z };
    };
    const index = geometry.getIndex();
    const count = index ? index.count : position.count;
    const vertex = (i: number) => (index ? index.getX(i) : i);
    for (let i = 0; i + 2 < count; i += 3) {
      triangles.push([at(vertex(i)), at(vertex(i + 1)), at(vertex(i + 2))]);
    }
  });
  return triangles;
}

/**
 * The smallest rectangle around the footprint (rotating calipers over the convex hull).
 * Works whether a part is a box with a transform (parametric export) or a mesh
 * already in world coordinates (mesh export).
 */
function footprint(points: readonly Point[]): {
  centre: Point;
  along: Point;
  length: number;
  width: number;
} {
  const hull = convexHull(points);
  let best = { area: Infinity, centre: { x: 0, y: 0 }, along: { x: 1, y: 0 }, length: 0, width: 0 };
  const edges = hull.length > 1 ? hull.length : 0;
  for (let i = 0; i < Math.max(edges, 1); i++) {
    const a = hull[i] ?? { x: 0, y: 0 };
    const b = hull[(i + 1) % Math.max(hull.length, 1)] ?? { x: 1, y: 0 };
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const u = len > 1e-9 ? { x: (b.x - a.x) / len, y: (b.y - a.y) / len } : { x: 1, y: 0 };
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of points) {
      const pu = p.x * u.x + p.y * u.y;
      const pv = -p.x * u.y + p.y * u.x;
      minU = Math.min(minU, pu);
      maxU = Math.max(maxU, pu);
      minV = Math.min(minV, pv);
      maxV = Math.max(maxV, pv);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < best.area - 1e-9) {
      const cu = (minU + maxU) / 2;
      const cv = (minV + maxV) / 2;
      const centre = { x: cu * u.x - cv * u.y, y: cu * u.y + cv * u.x };
      // The longer side is the length (walls, doors, windows run along it).
      best =
        maxU - minU >= maxV - minV
          ? { area, centre, along: u, length: maxU - minU, width: maxV - minV }
          : { area, centre, along: { x: -u.y, y: u.x }, length: maxV - minV, width: maxU - minU };
    }
  }
  return best;
}

function toSection(node: Object3D, label: string): RawElement {
  // The label sits at the room centre, given by the node or its "<label>_centerTop" child.
  const marker = node.children.find((c) => c.name.endsWith("_centerTop")) ?? node;
  const at = new Vector3().setFromMatrixPosition(marker.matrixWorld);
  const point = { x: at.x, y: at.z };
  return {
    kind: "section",
    name: node.name,
    category: label,
    start: point,
    end: point,
    thickness: 0,
    bottom: at.y,
    top: at.y,
  };
}

function toElement(node: Object3D, kind: ElementKind, category?: string): RawElement | undefined {
  if (kind === "section") return toSection(node, category ?? "room");
  const vertices = worldVertices(node);
  if (vertices.length === 0) return undefined;
  const { centre, along, length, width } = footprint(vertices.map((v) => ({ x: v.x, y: v.z })));
  const ys = vertices.map((v) => v.y);
  const half = length / 2;
  const wallGroup = (n: Object3D) => n.name.startsWith("Wall") && n.name.endsWith("_grp");
  const group = (wallGroup(node) ? node : ancestors(node).find(wallGroup))?.name;
  const room = ancestors(node).find((p) => ROOM.test(p.name))?.name;
  return {
    kind,
    name: node.name,
    ...(category ? { category } : {}),
    ...(group ? { group } : {}),
    ...(room ? { room } : {}),
    start: { x: centre.x - along.x * half, y: centre.y - along.y * half },
    end: { x: centre.x + along.x * half, y: centre.y + along.y * half },
    thickness: width,
    bottom: Math.min(...ys),
    top: Math.max(...ys),
    ...(kind === "floor" ? { triangles: planTriangles(node) } : {}),
  };
}

/** All RoomPlan parts in the scene. Nested parts with the same role count once. */
export function collectElements(scene: Object3D): RawElement[] {
  const found: RawElement[] = [];
  const visit = (node: Object3D) => {
    const role = classify(node);
    if (role && !hasPartBelow(node)) {
      const element = toElement(node, role.kind, role.category);
      if (element) found.push(element);
      return;
    }
    node.children.forEach(visit);
  };
  visit(scene);
  return found;
}

/**
 * The structure of a scene without any measurement: prim type and name per line,
 * indented. Safe to share when asking for help with a real scan.
 */
export function describeStructure(scene: Object3D, maxLines = 400): string[] {
  const lines: string[] = [];
  const visit = (node: Object3D, depth: number) => {
    if (lines.length >= maxLines) return;
    if (depth > 0) lines.push(`${"  ".repeat(depth - 1)}${node.type} ${node.name || "(no name)"}`);
    node.children.forEach((child) => {
      visit(child, depth + 1);
    });
  };
  visit(scene, 0);
  return lines;
}
