/**
 * A small glTF 2.0 reader (GLB, .gltf with embedded data, or a zip with both)
 * that builds a three.js scene graph of node names, transforms and vertex
 * positions. Apps such as Polycam export room scans as glTF. Materials,
 * textures and photos in the file are never read, so nothing of the room's
 * look is kept. Compressed meshes (Draco, meshopt) are not supported.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type Object3D,
} from "three";
import { unzipSync } from "three/examples/jsm/libs/fflate.module.js";
import { RoomPlanImportError } from "./errors.ts";

interface GltfNode {
  name?: string;
  children?: number[];
  mesh?: number;
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}
interface GltfPrimitive {
  attributes: Record<string, number | undefined>;
  indices?: number;
  mode?: number;
}
interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
}
interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}
interface GltfJson {
  asset?: { version?: string };
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: GltfNode[];
  meshes?: { name?: string; primitives: GltfPrimitive[] }[];
  accessors?: GltfAccessor[];
  bufferViews?: GltfBufferView[];
  buffers?: { uri?: string; byteLength: number }[];
  extensionsRequired?: string[];
}

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const COMPRESSION = ["KHR_draco_mesh_compression", "EXT_meshopt_compression"];

const notGltf = (why: string) => new RoomPlanImportError("not-usd", `Not a glTF scan: ${why}`);

/** True if the bytes look like GLB, glTF JSON, or a zip holding a glTF file. */
export function looksLikeGltf(bytes: Uint8Array): boolean {
  if (
    bytes.length >= 4 &&
    new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true) === GLB_MAGIC
  ) {
    return true;
  }
  const head = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart();
  if (head.startsWith("{") && head.includes('"asset"')) return true;
  return zipEntries(bytes)?.some((name) => /\.(gltf|glb)$/i.test(name)) ?? false;
}

function zipEntries(bytes: Uint8Array): string[] | undefined {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return undefined;
  try {
    // The filter sees every entry name; nothing is unpacked.
    const names: string[] = [];
    unzipSync(bytes, {
      filter: (file) => {
        names.push(file.name);
        return false;
      },
    });
    return names;
  } catch {
    return undefined;
  }
}

/** Splits a GLB file into its JSON and binary chunk. */
function readGlb(bytes: Uint8Array): { json: GltfJson; bin?: Uint8Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let json: GltfJson | undefined;
  let bin: Uint8Array | undefined;
  while (offset + 8 <= bytes.byteLength) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const chunk = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === CHUNK_JSON) json = JSON.parse(new TextDecoder().decode(chunk)) as GltfJson;
    if (type === CHUNK_BIN) bin = chunk;
    offset += 8 + length;
  }
  if (!json) throw notGltf("the GLB file has no JSON chunk");
  return bin ? { json, bin } : { json };
}

function decodeDataUri(uri: string): Uint8Array | undefined {
  const comma = uri.indexOf(",");
  if (!uri.startsWith("data:") || comma < 0 || !uri.slice(0, comma).endsWith(";base64")) {
    return undefined;
  }
  const text = atob(uri.slice(comma + 1));
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

/** The glTF document and its binary buffers, from any of the supported containers. */
function readContainer(bytes: Uint8Array): { json: GltfJson; buffers: (Uint8Array | undefined)[] } {
  let files: Record<string, Uint8Array> = {};
  let main = bytes;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    // Only the glTF files and their .bin buffers are unpacked; images stay packed.
    files = unzipSync(bytes, { filter: (file) => /\.(gltf|glb|bin)$/i.test(file.name) });
    const name = Object.keys(files).find((n) => /\.(gltf|glb)$/i.test(n));
    const found = name ? files[name] : undefined;
    if (!found) throw notGltf("the zip holds no .gltf or .glb file");
    main = found;
  }
  const isGlb =
    main.length >= 12 &&
    new DataView(main.buffer, main.byteOffset).getUint32(0, true) === GLB_MAGIC;
  const { json, bin } = isGlb
    ? readGlb(main)
    : { json: JSON.parse(new TextDecoder().decode(main)) as GltfJson, bin: undefined };
  const byName = (uri: string) =>
    Object.entries(files).find(([n]) => n === uri || n.endsWith(`/${uri}`))?.[1];
  const buffers = (json.buffers ?? []).map((buffer, i) => {
    if (buffer.uri === undefined) return i === 0 ? bin : undefined;
    return decodeDataUri(buffer.uri) ?? byName(decodeURIComponent(buffer.uri));
  });
  return { json, buffers };
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function readAccessor(
  json: GltfJson,
  buffers: readonly (Uint8Array | undefined)[],
  index: number,
): Float32Array | Uint32Array | undefined {
  const accessor = json.accessors?.[index];
  if (accessor?.bufferView === undefined) return undefined;
  const bufferView = json.bufferViews?.[accessor.bufferView];
  const buffer = bufferView ? buffers[bufferView.buffer] : undefined;
  if (!bufferView || !buffer) return undefined;
  const components = COMPONENTS[accessor.type] ?? 1;
  const size = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType];
  if (!size) return undefined;
  const stride = bufferView.byteStride ?? size * components;
  const start = buffer.byteOffset + (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const view = new DataView(buffer.buffer);
  const out =
    accessor.componentType === 5126
      ? new Float32Array(accessor.count * components)
      : new Uint32Array(accessor.count * components);
  for (let i = 0; i < accessor.count; i++) {
    for (let c = 0; c < components; c++) {
      const at = start + i * stride + c * size;
      out[i * components + c] =
        accessor.componentType === 5126
          ? view.getFloat32(at, true)
          : size === 4
            ? view.getUint32(at, true)
            : size === 2
              ? view.getUint16(at, true)
              : view.getUint8(at);
    }
  }
  return out;
}

function nodeMatrix(node: GltfNode): Matrix4 {
  if (node.matrix?.length === 16) return new Matrix4().fromArray(node.matrix);
  const [tx = 0, ty = 0, tz = 0] = node.translation ?? [];
  const [qx = 0, qy = 0, qz = 0, qw = 1] = node.rotation ?? [];
  const [sx = 1, sy = 1, sz = 1] = node.scale ?? [];
  return new Matrix4().compose(
    new Vector3(tx, ty, tz),
    new Quaternion(qx, qy, qz, qw),
    new Vector3(sx, sy, sz),
  );
}

/** Parses glTF bytes into a three.js scene graph (Y up, metres, as glTF defines). */
export function loadGltf(bytes: Uint8Array): Object3D {
  let document: { json: GltfJson; buffers: (Uint8Array | undefined)[] };
  try {
    document = readContainer(bytes);
  } catch (error) {
    if (error instanceof RoomPlanImportError) throw error;
    throw notGltf(String(error));
  }
  const { json, buffers } = document;
  if (json.extensionsRequired?.some((e) => COMPRESSION.includes(e))) {
    throw new RoomPlanImportError(
      "compressed",
      `The glTF file uses mesh compression (${json.extensionsRequired.join(", ")}).`,
    );
  }
  const nodes = json.nodes ?? [];
  const geometries = new Map<number, BufferGeometry[]>();
  const meshGeometries = (meshIndex: number): BufferGeometry[] => {
    const known = geometries.get(meshIndex);
    if (known) return known;
    const list: BufferGeometry[] = [];
    for (const primitive of json.meshes?.[meshIndex]?.primitives ?? []) {
      const positionIndex = primitive.attributes.POSITION;
      const positions =
        positionIndex === undefined ? undefined : readAccessor(json, buffers, positionIndex);
      if (!(positions instanceof Float32Array)) continue;
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(positions, 3));
      const triangles = (primitive.mode ?? 4) === 4;
      const indices =
        triangles && primitive.indices !== undefined
          ? readAccessor(json, buffers, primitive.indices)
          : undefined;
      if (indices instanceof Uint32Array) geometry.setIndex(new BufferAttribute(indices, 1));
      list.push(geometry);
    }
    geometries.set(meshIndex, list);
    return list;
  };

  const build = (index: number, seen: Set<number>): Object3D => {
    const node = nodes[index] ?? {};
    const object = new Group();
    object.name =
      node.name ?? (node.mesh === undefined ? "" : (json.meshes?.[node.mesh]?.name ?? ""));
    object.matrixAutoUpdate = false;
    object.matrix.copy(nodeMatrix(node));
    if (node.mesh !== undefined) {
      for (const geometry of meshGeometries(node.mesh)) object.add(new Mesh(geometry));
    }
    for (const child of node.children ?? []) {
      // A broken file could loop; each node is used once per path.
      if (!seen.has(child)) object.add(build(child, new Set([...seen, child])));
    }
    return object;
  };

  const childIds = new Set(nodes.flatMap((n) => n.children ?? []));
  const roots =
    json.scenes?.[json.scene ?? 0]?.nodes ?? nodes.map((_, i) => i).filter((i) => !childIds.has(i));
  const scene = new Group();
  for (const root of roots) scene.add(build(root, new Set([root])));
  scene.updateMatrixWorld(true);
  return scene;
}
