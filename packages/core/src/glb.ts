/**
 * Writes the floor plan of a house as a glTF 2.0 binary (GLB, #157): walls,
 * doors, windows, passages and room floors as simple blocks, named the way
 * room scans name them ("Wall_0_grp" / "Wall0", "Door1", "Window2",
 * "Floor_Kitchen"), so the DomusVox scan import reads it again and other 3D
 * tools open it. Metres, y up; plan x is x, plan y is z. No materials.
 */
import type { House, Opening, Point, Room, RoomUse, Wall } from "./model.ts";
import { roomOutline } from "./model.ts";

/** Height of a wall whose height is not known, in metres. */
export const DEFAULT_WALL_HEIGHT = 2.5;
const DOOR_HEIGHT = 2.0;
const WINDOW_SILL = 0.9;
const WINDOW_HEIGHT = 1.2;
const FLOOR_SLAB = 0.02;

/** Room uses as scan apps name floors (Polycam "Floor_Living_Room"). */
const FLOOR_NAME: Record<RoomUse, string> = {
  living: "Living_Room",
  dining: "Dining_Room",
  kitchen: "Kitchen",
  bedroom: "Bedroom",
  children: "Bedroom",
  office: "Office",
  bathroom: "Bathroom",
  toilet: "Toilet",
  hallway: "Hallway",
  laundry: "Laundry",
  storage: "Storage",
  other: "Other",
  garden: "Garden",
  terrace: "Terrace",
  path: "Path",
  driveway: "Driveway",
  carport: "Carport",
  planting: "Planting",
};

interface Mesh {
  readonly positions: number[];
  readonly indices: number[];
}

/** A block standing on the plan line a→b, `width` across, from `bottom` to `top`. */
function block(a: Point, b: Point, width: number, bottom: number, top: number): Mesh {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const n = { x: (-(b.y - a.y) / length) * (width / 2), y: ((b.x - a.x) / length) * (width / 2) };
  const corners = [
    { x: a.x + n.x, y: a.y + n.y },
    { x: b.x + n.x, y: b.y + n.y },
    { x: b.x - n.x, y: b.y - n.y },
    { x: a.x - n.x, y: a.y - n.y },
  ];
  return prism(corners, bottom, top);
}

/** A polygon on the plan raised from `bottom` to `top` (fan triangles: convex or near). */
function prism(points: readonly Point[], bottom: number, top: number): Mesh {
  const positions: number[] = [];
  for (const y of [bottom, top]) for (const p of points) positions.push(p.x, y, p.y);
  const k = points.length;
  const indices: number[] = [];
  for (let i = 1; i < k - 1; i++) {
    indices.push(0, i + 1, i); // bottom, facing down
    indices.push(k, k + i, k + i + 1); // top, facing up
  }
  for (let i = 0; i < k; i++) {
    const j = (i + 1) % k;
    indices.push(i, j, k + j, i, k + j, k + i);
  }
  return { positions, indices };
}

interface Node {
  readonly name: string;
  readonly mesh?: Mesh;
  readonly children?: readonly Node[];
}

function openingNode(opening: Opening, wall: Wall, n: number): Node {
  const width = Math.max(wall.thickness ?? 0, 0.1) + 0.02;
  const name = { door: "Door", window: "Window", opening: "Opening" }[opening.kind];
  const [bottom, top] =
    opening.kind === "window"
      ? [
          opening.sillHeight ?? WINDOW_SILL,
          (opening.sillHeight ?? WINDOW_SILL) + (opening.height ?? WINDOW_HEIGHT),
        ]
      : [0, opening.height ?? DOOR_HEIGHT];
  return { name: `${name}${n}`, mesh: block(opening.start, opening.end, width, bottom, top) };
}

function floorNode(room: Room, used: Map<string, number>): Node {
  const base = `Floor_${room.use ? FLOOR_NAME[room.use] : "Other"}`;
  const count = used.get(base) ?? 0;
  used.set(base, count + 1);
  return {
    name: count === 0 ? base : `${base}_${count + 1}`,
    mesh: prism(roomOutline(room), -FLOOR_SLAB, 0),
  };
}

/** The nodes of one floor: each wall in its group with its openings, then the floors. */
function floorNodes(house: House, floorId: string): Node[] {
  const walls = (house.apartment.walls ?? []).filter((w) => w.floorId === floorId);
  const openings = (house.apartment.openings ?? []).filter((o) => o.floorId === floorId);
  const counts = { door: 0, window: 0, opening: 0 };
  const groups: Node[] = walls.map((wall, i) => ({
    name: `Wall_${i}_grp`,
    children: [
      {
        name: `Wall${i}`,
        mesh: block(
          wall.start,
          wall.end,
          Math.max(wall.thickness ?? 0, 0.1),
          0,
          wall.height ?? DEFAULT_WALL_HEIGHT,
        ),
      },
      ...openings
        .filter((o) => o.wallId === wall.id)
        .map((o) => openingNode(o, wall, counts[o.kind]++)),
    ],
  }));
  const used = new Map<string, number>();
  const floors = house.apartment.rooms
    .filter((r) => r.floorId === floorId)
    .map((r) => floorNode(r, used));
  return [
    { name: "Walls", children: groups },
    { name: "Floors", children: floors },
  ];
}

/** UTF-8 bytes of a string (the core runs without DOM or Node types). */
function utf8(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const char of text) {
    const c = char.codePointAt(0) ?? 0;
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else
      bytes.push(
        0xf0 | (c >> 18),
        0x80 | ((c >> 12) & 63),
        0x80 | ((c >> 6) & 63),
        0x80 | (c & 63),
      );
  }
  return new Uint8Array(bytes);
}

/** The floor plan of one floor as a GLB file. */
export function houseToGlb(house: House, floorId: string): Uint8Array {
  const nodes: { name: string; mesh?: number; children?: number[] }[] = [];
  const meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[] = [];
  const accessors: object[] = [];
  const views: object[] = [];
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const pushView = (bytes: Uint8Array, target: number) => {
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, target });
    chunks.push(bytes);
    offset += bytes.byteLength;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) {
      chunks.push(new Uint8Array(pad));
      offset += pad;
    }
    return views.length - 1;
  };
  const addMesh = (mesh: Mesh) => {
    const positions = new Float32Array(mesh.positions);
    const indices = new Uint16Array(mesh.indices);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i++) {
      const axis = i % 3;
      const v = positions[i] ?? 0;
      min[axis] = Math.min(min[axis] ?? v, v);
      max[axis] = Math.max(max[axis] ?? v, v);
    }
    const position = accessors.length;
    accessors.push({
      bufferView: pushView(new Uint8Array(positions.buffer), 34962),
      componentType: 5126,
      count: positions.length / 3,
      type: "VEC3",
      min,
      max,
    });
    const index = accessors.length;
    accessors.push({
      bufferView: pushView(new Uint8Array(indices.buffer), 34963),
      componentType: 5123,
      count: indices.length,
      type: "SCALAR",
    });
    meshes.push({ primitives: [{ attributes: { POSITION: position }, indices: index }] });
    return meshes.length - 1;
  };
  const addNode = (node: Node): number => {
    const index = nodes.length;
    const entry: { name: string; mesh?: number; children?: number[] } = { name: node.name };
    nodes.push(entry);
    if (node.mesh) entry.mesh = addMesh(node.mesh);
    if (node.children && node.children.length > 0) entry.children = node.children.map(addNode);
    return index;
  };
  const roots = floorNodes(house, floorId).map(addNode);

  const json = {
    asset: { version: "2.0", generator: "DomusVox" },
    scene: 0,
    scenes: [{ nodes: roots }],
    nodes,
    meshes,
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: offset }],
  };
  const text = utf8(JSON.stringify(json));
  const jsonLength = Math.ceil(text.byteLength / 4) * 4;
  const total = 12 + 8 + jsonLength + 8 + offset;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.set(text, 20);
  out.fill(0x20, 20 + text.byteLength, 20 + jsonLength);
  let at = 20 + jsonLength;
  view.setUint32(at, offset, true);
  view.setUint32(at + 4, 0x004e4942, true); // "BIN"
  at += 8;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}
