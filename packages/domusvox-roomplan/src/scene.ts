/**
 * Reads a USD scene (USDZ, USDA or USDC) with the USD parser of three.js, which is
 * plain JavaScript and runs in the browser and in Node.js without native code.
 * From the scene it takes the parts that Apple RoomPlan names: walls, doors,
 * windows, openings, floors and furniture, each as a box in world coordinates.
 */
import { Box3, Matrix4, Vector3, type Object3D } from "three";
import { USDLoader } from "three/examples/jsm/loaders/USDLoader.js";
import type { Point } from "./geometry.ts";

export type ElementKind = "wall" | "door" | "window" | "opening" | "floor" | "object";

/** One RoomPlan part, projected onto the floor plan (x = world x, y = world z). */
export interface RawElement {
  readonly kind: ElementKind;
  /** The prim name, e.g. "Wall3", "Door0", "Sofa1". */
  readonly name: string;
  /** For furniture: the RoomPlan category, e.g. "Sofa". */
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

const ARCH = /^(Wall|Door|Window|Opening|Floor)_?(\d+)$/;
const OBJECT = /^([A-Z][A-Za-z]*?)_?(\d+)$/;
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

function classify(node: Object3D): { kind: ElementKind; category?: string } | undefined {
  const arch = ARCH.exec(node.name);
  if (arch?.[1]) return { kind: arch[1].toLowerCase() as ElementKind };
  const inObjects = ancestors(node).some((a) => a.name === "Object_grp");
  const object = OBJECT.exec(node.name);
  if (inObjects && object?.[1]) return { kind: "object", category: object[1] };
  return undefined;
}

/** Box of all meshes below `node`, in the node's own frame. */
function localBox(node: Object3D): Box3 | undefined {
  const toLocal = new Matrix4().copy(node.matrixWorld).invert();
  const box = new Box3();
  node.traverse((child) => {
    if (!("isMesh" in child) || !("geometry" in child)) return;
    const geometry = (
      child as { geometry: { boundingBox: Box3 | null; computeBoundingBox(): void } }
    ).geometry;
    geometry.computeBoundingBox();
    if (!geometry.boundingBox) return;
    const toNode = new Matrix4().multiplyMatrices(toLocal, child.matrixWorld);
    box.union(geometry.boundingBox.clone().applyMatrix4(toNode));
  });
  return box.isEmpty() ? undefined : box;
}

function toElement(node: Object3D, kind: ElementKind, category?: string): RawElement | undefined {
  const box = localBox(node);
  if (!box) return undefined;
  const centre = box.getCenter(new Vector3());
  const size = box.getSize(new Vector3());
  const world = (x: number, y: number, z: number) =>
    new Vector3(x, y, z).applyMatrix4(node.matrixWorld);
  // The longer horizontal side is the length; RoomPlan uses local x for walls.
  const alongX = size.x >= size.z;
  const half = (alongX ? size.x : size.z) / 2;
  const a = alongX
    ? world(centre.x - half, centre.y, centre.z)
    : world(centre.x, centre.y, centre.z - half);
  const b = alongX
    ? world(centre.x + half, centre.y, centre.z)
    : world(centre.x, centre.y, centre.z + half);
  const thickness = alongX
    ? world(centre.x, centre.y, centre.z - size.z / 2).distanceTo(
        world(centre.x, centre.y, centre.z + size.z / 2),
      )
    : world(centre.x - size.x / 2, centre.y, centre.z).distanceTo(
        world(centre.x + size.x / 2, centre.y, centre.z),
      );
  const bottom = world(centre.x, centre.y - size.y / 2, centre.z).y;
  const top = world(centre.x, centre.y + size.y / 2, centre.z).y;
  const group = ancestors(node).find(
    (p) => p.name.endsWith("_grp") && p.name.startsWith("Wall"),
  )?.name;
  const room = ancestors(node).find((p) => ROOM.test(p.name))?.name;
  return {
    kind,
    name: node.name,
    ...(category ? { category } : {}),
    ...(group ? { group } : {}),
    ...(room ? { room } : {}),
    start: { x: a.x, y: a.z },
    end: { x: b.x, y: b.z },
    thickness,
    bottom: Math.min(bottom, top),
    top: Math.max(bottom, top),
  };
}

/** All RoomPlan parts in the scene. Nested parts with the same role count once. */
export function collectElements(scene: Object3D): RawElement[] {
  const found: RawElement[] = [];
  const visit = (node: Object3D) => {
    const role = classify(node);
    if (role) {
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
