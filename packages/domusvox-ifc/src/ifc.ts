/**
 * Reads a building model in IFC (#41) as a floor plan, so a plan from the
 * architect, or from a measuring app such as magicplan (#745), comes over
 * without drawing it again.
 *
 * IFC is the open standard for building models (ISO 16739). Only the part a
 * floor plan needs is read: storeys, spaces (rooms), walls, doors and windows,
 * with their placements and the simple shapes measuring apps and most
 * planning programs write (extruded outlines and wall axes). Lengths become
 * metres, the plan is turned so that y points down as everywhere in DomusVox.
 *
 * Nothing is guessed silently: what DomusVox takes over is counted per storey,
 * what it leaves out is listed with the reason, for the check before the import.
 */
import {
  detectPlanFile,
  floorId,
  HOUSE_SCHEMA,
  parseHouse,
  pointInPolygon,
  polygonArea,
  type Floor,
  type Opening,
  type PlanFloorSummary,
  type PlanLeftOut,
  type Point,
  type Provenance,
  type Room,
  type Wall,
} from "@domusvox/core";
import { useOfName } from "@domusvox/homey";
import { parseStep, StepError, type StepEntity, type StepValue } from "./step.ts";

/** Why the file cannot be read at all. */
export type IfcError =
  /** No IFC file (no STEP text). */
  | "not-ifc"
  /** STEP text this reader cannot follow. */
  | "broken"
  /** Neither walls nor spaces with a shape. */
  | "empty";

/** Things DomusVox does not take over, each with how many and which. */
export type IfcLeftOutKind = "room" | "wall" | "opening" | "furniture";

export type IfcResult =
  | { readonly ok: false; readonly error: IfcError }
  | {
      readonly ok: true;
      readonly house: ReturnType<typeof parseHouse>;
      readonly floors: readonly PlanFloorSummary[];
      readonly leftOut: readonly (PlanLeftOut & { readonly kind: IfcLeftOutKind })[];
    };

const WALL_TYPES = new Set(["IFCWALL", "IFCWALLSTANDARDCASE", "IFCWALLELEMENTEDCASE"]);
const FURNITURE_TYPES = new Set(["IFCFURNISHINGELEMENT", "IFCFURNITURE"]);

/** A wall height when the model gives none, in metres. */
const DEFAULT_WALL_HEIGHT = 2.5;

const round = (n: number) => Math.round(n * 1000) / 1000;

type Vec3 = readonly [number, number, number];
/** A placement: the axes x, y, z as columns, then the origin. */
interface Frame {
  readonly x: Vec3;
  readonly y: Vec3;
  readonly z: Vec3;
  readonly o: Vec3;
}
const IDENTITY: Frame = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], o: [0, 0, 0] };

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec3): Vec3 | undefined => {
  const l = Math.hypot(...a);
  return l > 1e-9 ? scale(a, 1 / l) : undefined;
};
/** A point given in the frame, in the frame's parent. */
const apply = (f: Frame, p: Vec3): Vec3 =>
  add(f.o, add(scale(f.x, p[0]), add(scale(f.y, p[1]), scale(f.z, p[2]))));
/** The direction given in the frame, in the frame's parent. */
const turn = (f: Frame, d: Vec3): Vec3 =>
  add(scale(f.x, d[0]), add(scale(f.y, d[1]), scale(f.z, d[2])));
/** The child frame seen from the parent's parent. */
const compose = (parent: Frame, child: Frame): Frame => ({
  x: turn(parent, child.x),
  y: turn(parent, child.y),
  z: turn(parent, child.z),
  o: apply(parent, child.o),
});

function slug(name: string): string {
  const s = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/gu, "")
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
  return s || "room";
}

/** Reads values out of the entities, following references. */
class Model {
  constructor(readonly entities: Map<number, StepEntity>) {}

  /** The entity a value refers to. */
  get(v: StepValue | undefined): StepEntity | undefined {
    return v !== null && typeof v === "object" && "ref" in v ? this.entities.get(v.ref) : undefined;
  }
  /** The entity a value refers to, if it has one of the types. */
  getOf(v: StepValue | undefined, ...types: string[]): StepEntity | undefined {
    const e = this.get(v);
    return e && types.includes(e.type) ? e : undefined;
  }
  /** The referenced entities in a list. */
  all(v: StepValue | undefined): StepEntity[] {
    return Array.isArray(v) ? v.flatMap((x: StepValue) => this.get(x) ?? []) : [];
  }
  ofType(...types: string[]): StepEntity[] {
    return [...this.entities.values()].filter((e) => types.includes(e.type));
  }
}

/** A number, also from a typed value such as IFCLENGTHMEASURE(2.5). */
function num(v: StepValue | undefined): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (v !== null && typeof v === "object" && "type" in v) return num(v.value);
  return undefined;
}
/** A text, also from a typed value such as IFCLABEL('Kitchen'). */
function str(v: StepValue | undefined): string | undefined {
  if (typeof v === "string") return v.trim() || undefined;
  if (v !== null && typeof v === "object" && "type" in v) return str(v.value);
  return undefined;
}
const enumOf = (v: StepValue | undefined) =>
  v !== null && typeof v === "object" && "enum" in v ? v.enum : undefined;

/** Metres per model length unit, from the project's units (millimetres by default in practice). */
function lengthUnit(m: Model): number {
  const project = m.ofType("IFCPROJECT")[0];
  const assignment = m.getOf(project?.args[8], "IFCUNITASSIGNMENT");
  const units = assignment ? m.all(assignment.args[0]) : m.ofType("IFCSIUNIT");
  for (const u of units) {
    if (u.type === "IFCSIUNIT" && enumOf(u.args[1]) === "LENGTHUNIT") {
      const prefix = enumOf(u.args[2]);
      return prefix === "MILLI" ? 0.001 : prefix === "CENTI" ? 0.01 : prefix === "DECI" ? 0.1 : 1;
    }
    if (u.type === "IFCCONVERSIONBASEDUNIT" && enumOf(u.args[1]) === "LENGTHUNIT") {
      const name = (str(u.args[2]) ?? "").toUpperCase();
      if (name.includes("INCH")) return 0.0254;
      if (name.includes("FOOT") || name.includes("FEET")) return 0.3048;
    }
  }
  return 1;
}

/** The reader of one model; every length it returns is in metres. */
class Reader {
  private readonly frames = new Map<number, Frame>();

  constructor(
    readonly m: Model,
    readonly unit: number,
  ) {}

  point(e: StepEntity | undefined): Vec3 | undefined {
    if (e?.type !== "IFCCARTESIANPOINT") return undefined;
    const c = Array.isArray(e.args[0]) ? (e.args[0] as StepValue[]) : [];
    const [x, y, z] = c.map(num);
    if (x === undefined || y === undefined) return undefined;
    return [x * this.unit, y * this.unit, (z ?? 0) * this.unit];
  }

  direction(e: StepEntity | undefined): Vec3 | undefined {
    if (e?.type !== "IFCDIRECTION") return undefined;
    const c = Array.isArray(e.args[0]) ? (e.args[0] as StepValue[]) : [];
    const [x, y, z] = c.map(num);
    return unit([x ?? 0, y ?? 0, z ?? 0]);
  }

  /** IfcAxis2Placement3D or IfcAxis2Placement2D as a frame. */
  axisPlacement(e: StepEntity | undefined): Frame {
    if (!e) return IDENTITY;
    const o = this.point(this.m.get(e.args[0])) ?? [0, 0, 0];
    if (e.type === "IFCAXIS2PLACEMENT2D") {
      const x = this.direction(this.m.get(e.args[1])) ?? [1, 0, 0];
      const x2 = unit([x[0], x[1], 0]) ?? [1, 0, 0];
      return { x: x2, y: [-x2[1], x2[0], 0], z: [0, 0, 1], o };
    }
    if (e.type !== "IFCAXIS2PLACEMENT3D") return IDENTITY;
    const z = this.direction(this.m.get(e.args[1])) ?? [0, 0, 1];
    const ref = this.direction(this.m.get(e.args[2])) ?? [1, 0, 0];
    const x =
      unit(add(ref, scale(z, -dot(ref, z)))) ??
      unit(cross([0, 1, 0], z)) ??
      ([1, 0, 0] satisfies Vec3);
    return { x, y: cross(z, x), z, o };
  }

  /** Where a product is: its IfcLocalPlacement chain, composed. */
  placement(e: StepEntity | undefined, depth = 0): Frame {
    if (e?.type !== "IFCLOCALPLACEMENT" || depth > 64) return IDENTITY;
    const known = this.frames.get(e.id);
    if (known) return known;
    const parent = this.placement(this.m.get(e.args[0]), depth + 1);
    const frame = compose(parent, this.axisPlacement(this.m.get(e.args[1])));
    this.frames.set(e.id, frame);
    return frame;
  }

  productFrame(product: StepEntity): Frame {
    return this.placement(this.m.get(product.args[5]));
  }

  /** The 2D points of a curve, in its own coordinates. */
  curve(e: StepEntity | undefined): Vec3[] {
    if (!e) return [];
    if (e.type === "IFCPOLYLINE")
      return this.m.all(e.args[0]).flatMap((p) => {
        const v = this.point(p);
        return v ? [v] : [];
      });
    if (e.type === "IFCINDEXEDPOLYCURVE") {
      const list = this.m.getOf(e.args[0], "IFCCARTESIANPOINTLIST2D", "IFCCARTESIANPOINTLIST3D");
      const coords = Array.isArray(list?.args[0]) ? (list.args[0] as StepValue[]) : [];
      return coords.flatMap((c) => {
        if (!Array.isArray(c)) return [];
        const [x, y, z] = (c as StepValue[]).map(num);
        return x === undefined || y === undefined
          ? []
          : [[x * this.unit, y * this.unit, (z ?? 0) * this.unit] satisfies Vec3];
      });
    }
    return [];
  }

  /** The outline of a profile, in its own coordinates (corners only, no closing repeat). */
  profile(e: StepEntity | undefined): Vec3[] {
    if (!e) return [];
    if (e.type === "IFCARBITRARYCLOSEDPROFILEDEF" || e.type === "IFCARBITRARYPROFILEDEFWITHVOIDS")
      return withoutRepeat(this.curve(this.m.get(e.args[2])));
    if (e.type === "IFCRECTANGLEPROFILEDEF") {
      const w = (num(e.args[3]) ?? 0) * this.unit;
      const d = (num(e.args[4]) ?? 0) * this.unit;
      if (w <= 0 || d <= 0) return [];
      const f = this.axisPlacement(this.m.get(e.args[2]));
      return [
        [-w / 2, -d / 2, 0],
        [w / 2, -d / 2, 0],
        [w / 2, d / 2, 0],
        [-w / 2, d / 2, 0],
      ].map((p) => apply(f, p as unknown as Vec3));
    }
    return [];
  }

  /** The representations of a product by their identifier (Body, Axis, FootPrint …). */
  representations(product: StepEntity): Map<string, StepEntity[]> {
    const out = new Map<string, StepEntity[]>();
    const shape = this.m.get(product.args[6]);
    for (const rep of this.m.all(shape?.args[2])) {
      const id = (str(rep.args[1]) ?? "").toLowerCase();
      out.set(id, [...(out.get(id) ?? []), ...this.m.all(rep.args[3])]);
    }
    return out;
  }

  /**
   * The footprint of a body in the product's coordinates and how high it rises:
   * the first extruded outline among the items, through clippings.
   */
  footprint(items: readonly StepEntity[]): { outline: Vec3[]; height?: number } | undefined {
    for (let item of items) {
      for (let i = 0; i < 16 && item.type === "IFCBOOLEANCLIPPINGRESULT"; i++) {
        const first = this.m.get(item.args[1]);
        if (!first) break;
        item = first;
      }
      if (item.type === "IFCEXTRUDEDAREASOLID") {
        const position = this.axisPlacement(this.m.get(item.args[1]));
        const outline = this.profile(this.m.get(item.args[0])).map((p) => apply(position, p));
        if (outline.length < 3) continue;
        const dir = this.direction(this.m.get(item.args[2])) ?? [0, 0, 1];
        const depth = (num(item.args[3]) ?? 0) * this.unit;
        const rise = Math.abs(turn(position, dir)[2] * depth);
        return { outline, ...(rise > 0 ? { height: rise } : {}) };
      }
      if (item.type === "IFCPOLYLINE" || item.type === "IFCINDEXEDPOLYCURVE") {
        const outline = withoutRepeat(this.curve(item));
        if (outline.length >= 3) return { outline };
      }
    }
    return undefined;
  }
}

function withoutRepeat(points: Vec3[]): Vec3[] {
  const first = points[0];
  const last = points.at(-1);
  if (
    first &&
    last &&
    points.length > 1 &&
    Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-6
  )
    return points.slice(0, -1);
  return points;
}

/** A wall as an axis and a thickness, from its footprint: along its longest side. */
function axisOf(outline: readonly Vec3[]): { a: Vec3; b: Vec3; thickness: number } | undefined {
  let best: Vec3 | undefined;
  let bestLength = 0;
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length] ?? p;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l > bestLength) {
      bestLength = l;
      best = [(q[0] - p[0]) / l, (q[1] - p[1]) / l, 0];
    }
  });
  if (!best || bestLength < 0.01) return undefined;
  const d = best;
  const n: Vec3 = [-d[1], d[0], 0];
  const along = outline.map((p) => p[0] * d[0] + p[1] * d[1]);
  const across = outline.map((p) => p[0] * n[0] + p[1] * n[1]);
  const lo = Math.min(...along);
  const hi = Math.max(...along);
  const mid = (Math.min(...across) + Math.max(...across)) / 2;
  const thickness = Math.max(...across) - Math.min(...across);
  const at = (s: number): Vec3 => [d[0] * s + n[0] * mid, d[1] * s + n[1] * mid, 0];
  return { a: at(lo), b: at(hi), thickness };
}

/**
 * Reads an IFC file in STEP form (IFC2X3 or IFC4). The file's header names the
 * program that wrote it; a model from magicplan is marked as a scan.
 */
export function readIfc(bytes: Uint8Array, fileName?: string): IfcResult {
  const detected = detectPlanFile(bytes, fileName);
  if (detected?.format !== "ifc") return { ok: false, error: "not-ifc" };
  let entities: Map<number, StepEntity>;
  try {
    entities = parseStep(new TextDecoder().decode(bytes).replace(/^\uFEFF/u, ""));
  } catch (error) {
    if (error instanceof StepError) return { ok: false, error: "broken" };
    throw error;
  }
  const provenance: Provenance =
    detected.source === "magicplan" ? { origin: "scan" } : { origin: "plan" };
  return readModel(entities, { ...(fileName ? { fileName } : {}), provenance });
}

/** The part of the reader that works on the parsed entities; exported for tests. */
export function readModel(
  entities: Map<number, StepEntity>,
  options: { readonly fileName?: string; readonly provenance?: Provenance } = {},
): IfcResult {
  const m = new Model(entities);
  const r = new Reader(m, lengthUnit(m));
  const provenance = options.provenance ?? { origin: "plan" };

  const leftOut = new Map<IfcLeftOutKind, string[]>();
  const count = (kind: IfcLeftOutKind, name: string) => {
    leftOut.set(kind, [...(leftOut.get(kind) ?? []), name]);
  };

  // Which storey holds what: contained elements, and spaces aggregated below it.
  const parentOf = new Map<number, number>();
  for (const rel of m.ofType("IFCRELCONTAINEDINSPATIALSTRUCTURE")) {
    const container = m.get(rel.args[5]);
    if (container) for (const e of m.all(rel.args[4])) parentOf.set(e.id, container.id);
  }
  for (const rel of m.ofType("IFCRELAGGREGATES")) {
    const whole = m.get(rel.args[4]);
    if (whole) for (const e of m.all(rel.args[5])) parentOf.set(e.id, whole.id);
  }
  const storeyEntities = m.ofType("IFCBUILDINGSTOREY");
  const storeyIds = new Set(storeyEntities.map((s) => s.id));
  const storeyOf = (e: StepEntity): number | undefined => {
    let id: number | undefined = e.id;
    for (let i = 0; i < 16 && id !== undefined; i++) {
      id = parentOf.get(id);
      if (id !== undefined && storeyIds.has(id)) return id;
    }
    return undefined;
  };

  // Storeys from the lowest up; the ground floor is the first at or above zero.
  const storeys = storeyEntities
    .map((s, order) => {
      const z = r.productFrame(s).o[2];
      const elevation = num(s.args[9]);
      return { s, order, z: elevation === undefined ? z : elevation * r.unit };
    })
    .sort((a, b) => a.z - b.z || a.order - b.order);
  const groundIndex = Math.max(
    0,
    storeys.findIndex((s) => s.z >= -0.1),
  );
  const floorIdOf = new Map<number | undefined, string>();
  const floors: Floor[] = [];
  const floorZ = new Map<string, number>();
  storeys.forEach(({ s, z }, i) => {
    const level = i - groundIndex;
    const id = floorId(level);
    floorIdOf.set(s.id, id);
    floorZ.set(id, z);
    floors.push({
      id,
      name:
        str(s.args[2]) ??
        str(s.args[7]) ??
        (level === 0 ? "Ground floor" : level < 0 ? "Basement" : `Floor ${String(level)}`),
      level,
      ...(level < 0 ? { kind: "basement" as const } : {}),
    });
  });
  const firstFloor = floors[groundIndex] ?? floors[0];
  const floorFor = (e: StepEntity): string => {
    const found = floorIdOf.get(storeyOf(e));
    if (found) return found;
    if (firstFloor) return firstFloor.id;
    const ground: Floor = { id: floorId(0), name: "Ground floor", level: 0 };
    floors.push(ground);
    floorIdOf.set(undefined, ground.id);
    floorZ.set(ground.id, 0);
    return ground.id;
  };

  // Spaces and walls in model coordinates first; the plan is placed afterwards.
  interface RawRoom {
    name: string;
    floor: string;
    outline: Vec3[];
  }
  interface RawWall {
    id: number;
    floor: string;
    a: Vec3;
    b: Vec3;
    thickness?: number;
    height?: number;
  }
  const rawRooms: RawRoom[] = [];
  const rawWalls: RawWall[] = [];
  let unnamed = 0;

  for (const space of m.ofType("IFCSPACE")) {
    const name = str(space.args[7]) ?? str(space.args[2]) ?? `Room ${String(++unnamed)}`;
    const frame = r.productFrame(space);
    const reps = r.representations(space);
    const shape =
      r.footprint(reps.get("footprint") ?? []) ??
      r.footprint(reps.get("body") ?? []) ??
      r.footprint([...reps.values()].flat());
    const outline = shape?.outline.map((p) => apply(frame, p));
    if (!outline || outline.length < 3 || outline.length > 500) {
      count("room", name);
      continue;
    }
    rawRooms.push({ name, floor: floorFor(space), outline });
  }

  const layerThickness = new Map<number, number>();
  for (const rel of m.ofType("IFCRELASSOCIATESMATERIAL")) {
    let material = m.get(rel.args[5]);
    if (material?.type === "IFCMATERIALLAYERSETUSAGE") material = m.get(material.args[0]);
    if (material?.type !== "IFCMATERIALLAYERSET") continue;
    const total = m.all(material.args[0]).reduce((sum, l) => sum + (num(l.args[1]) ?? 0), 0);
    if (total > 0) for (const e of m.all(rel.args[4])) layerThickness.set(e.id, total * r.unit);
  }

  for (const wall of m.ofType(...WALL_TYPES)) {
    const label = str(wall.args[2]) ?? "wall";
    const frame = r.productFrame(wall);
    const reps = r.representations(wall);
    const body = r.footprint(reps.get("body") ?? []);
    const fromBody = body ? axisOf(body.outline) : undefined;
    const axisLine = (reps.get("axis") ?? []).map((c) => r.curve(c)).find((p) => p.length >= 2);
    const a = axisLine?.[0] ?? fromBody?.a;
    const b = axisLine?.at(-1) ?? fromBody?.b;
    if (!a || !b) {
      count("wall", label);
      continue;
    }
    const thickness = layerThickness.get(wall.id) ?? fromBody?.thickness;
    rawWalls.push({
      id: wall.id,
      floor: floorFor(wall),
      a: apply(frame, a),
      b: apply(frame, b),
      ...(thickness && thickness > 0 ? { thickness } : {}),
      ...(body?.height ? { height: body.height } : {}),
    });
  }

  const xs = [...rawRooms.flatMap((x) => x.outline), ...rawWalls.flatMap((w) => [w.a, w.b])];
  if (xs.length === 0) return { ok: false, error: "empty" };
  // On the plan x points right and y down; IFC's y points north (up on the plan).
  const minX = Math.min(...xs.map((p) => p[0]));
  const maxY = Math.max(...xs.map((p) => p[1]));
  const at = (p: Vec3): Point => ({ x: round(p[0] - minX), y: round(maxY - p[1]) });

  const usedIds = new Set<string>(floors.map((f) => f.id));
  const uniqueId = (wanted: string) => {
    let id = wanted;
    for (let n = 2; usedIds.has(id); n++) id = `${wanted}-${String(n)}`;
    usedIds.add(id);
    return id;
  };

  const rooms: (Room & { outline: readonly Point[] })[] = [];
  for (const raw of rawRooms) {
    const outline = raw.outline.map(at);
    if (polygonArea(outline) < 0.5) {
      count("room", raw.name);
      continue;
    }
    const rx = outline.map((p) => p.x);
    const ry = outline.map((p) => p.y);
    const x = Math.min(...rx);
    const y = Math.min(...ry);
    const use = useOfName(raw.name);
    rooms.push({
      id: uniqueId(`${raw.floor}-${slug(raw.name)}`),
      floorId: raw.floor,
      name: raw.name,
      ...(use ? { use } : {}),
      area: { x, y, width: round(Math.max(...rx) - x), depth: round(Math.max(...ry) - y) },
      outline,
      provenance,
    });
  }
  const roomAt = (floor: string, p: Point) =>
    rooms.find((room) => room.floorId === floor && pointInPolygon(p, room.outline));

  const walls: (Wall & { source: number })[] = [];
  for (const raw of rawWalls) {
    const start = at(raw.a);
    const end = at(raw.b);
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length < 0.01) continue;
    const nx = -(end.y - start.y) / length;
    const ny = (end.x - start.x) / length;
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const reach = (raw.thickness ?? 0) / 2 + 0.1;
    const roomIds = [1, -1]
      .map((side) =>
        roomAt(raw.floor, { x: mid.x + side * nx * reach, y: mid.y + side * ny * reach }),
      )
      .flatMap((room) => (room ? [room.id] : []))
      .filter((id, i, ids) => ids.indexOf(id) === i);
    walls.push({
      source: raw.id,
      id: uniqueId(`${raw.floor}-wall-${String(walls.length + 1)}`),
      floorId: raw.floor,
      roomIds,
      start,
      end,
      ...(raw.thickness ? { thickness: round(raw.thickness) } : {}),
      height: round(raw.height ?? DEFAULT_WALL_HEIGHT),
      provenance,
    });
  }

  // Doors and windows fill an opening in a wall; without that link the nearest wall takes them.
  const hostOf = new Map<number, number>();
  const openingHost = new Map<number, number>();
  for (const rel of m.ofType("IFCRELVOIDSELEMENT")) {
    const host = m.get(rel.args[4]);
    const hole = m.get(rel.args[5]);
    if (host && hole) openingHost.set(hole.id, host.id);
  }
  for (const rel of m.ofType("IFCRELFILLSELEMENT")) {
    const hole = m.get(rel.args[4]);
    const fill = m.get(rel.args[5]);
    const host = hole && openingHost.get(hole.id);
    if (fill && host !== undefined) hostOf.set(fill.id, host);
  }

  const openings: Opening[] = [];
  for (const e of m.ofType(
    "IFCDOOR",
    "IFCDOORSTANDARDCASE",
    "IFCWINDOW",
    "IFCWINDOWSTANDARDCASE",
  )) {
    const kind = e.type.startsWith("IFCWINDOW") ? "window" : "door";
    const label = str(e.args[2]) ?? kind;
    const width = (num(e.args[9]) ?? 0) * r.unit;
    const height = (num(e.args[8]) ?? 0) * r.unit;
    const floor = floorFor(e);
    const frame = r.productFrame(e);
    const centre = at(apply(frame, [width / 2, 0, 0]));
    const host = hostOf.get(e.id);
    const candidates = walls.filter((w) => w.floorId === floor);
    const linked = host === undefined ? undefined : candidates.find((w) => w.source === host);
    const wall =
      linked ??
      candidates
        .map((w) => ({ w, d: distanceToSegment(centre, w.start, w.end) }))
        .filter(({ w, d }) => d <= (w.thickness ?? 0.3) / 2 + 0.25)
        .sort((x, y) => x.d - y.d)[0]?.w;
    if (!wall || width <= 0) {
      count("opening", label);
      continue;
    }
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    const t =
      ((centre.x - wall.start.x) * (wall.end.x - wall.start.x) +
        (centre.y - wall.start.y) * (wall.end.y - wall.start.y)) /
      (length * length);
    const half = Math.min(width, length) / 2 / length;
    const middle = Math.min(1 - half, Math.max(half, t));
    const along = (s: number): Point => ({
      x: round(wall.start.x + s * (wall.end.x - wall.start.x)),
      y: round(wall.start.y + s * (wall.end.y - wall.start.y)),
    });
    const sill = frame.o[2] - (floorZ.get(floor) ?? 0);
    openings.push({
      id: uniqueId(`${floor}-${kind}-${String(openings.length + 1)}`),
      floorId: floor,
      kind,
      wallId: wall.id,
      roomIds: wall.roomIds,
      start: along(middle - half),
      end: along(middle + half),
      ...(height > 0 ? { height: round(height) } : {}),
      ...(kind === "window" ? { sillHeight: round(Math.max(0, sill)) } : {}),
      provenance,
    });
  }

  for (const e of m.ofType(...FURNITURE_TYPES)) count("furniture", str(e.args[2]) ?? "furniture");

  if (walls.length === 0 && rooms.length === 0) return { ok: false, error: "empty" };

  const summaries: PlanFloorSummary[] = [...floors]
    .sort((a, b) => a.level - b.level)
    .map((f) => ({
      name: typeof f.name === "string" ? f.name : (Object.values(f.name)[0] ?? f.id),
      rooms: rooms.filter((x) => x.floorId === f.id).length,
      walls: walls.filter((x) => x.floorId === f.id).length,
      doors: openings.filter((x) => x.floorId === f.id && x.kind === "door").length,
      windows: openings.filter((x) => x.floorId === f.id && x.kind === "window").length,
      devices: 0,
    }));

  const projectName = str(m.ofType("IFCBUILDING")[0]?.args[2]);
  const fileBase = options.fileName?.replace(/^.*[\\/]/u, "").replace(/\.ifc$/iu, "");
  const house = parseHouse({
    schema: HOUSE_SCHEMA,
    building: {
      name: projectName ?? (fileBase?.trim() ? fileBase.trim() : "IFC"),
      floors: [...floors].sort((a, b) => a.level - b.level),
    },
    apartment: {
      rooms,
      walls: walls.map(withoutSource),
      openings,
      furniture: [],
    },
    household: { devices: [] },
  });
  return {
    ok: true,
    house,
    floors: summaries,
    leftOut: [...leftOut.entries()].map(([kind, names]) => ({
      kind,
      count: names.length,
      names: [...new Set(names)].slice(0, 12),
    })),
  };
}

/** A wall without the entity it came from, which only the reader needs. */
function withoutSource(wall: Wall & { source: number }): Wall {
  const copy: Partial<Wall & { source: number }> = { ...wall };
  delete copy.source;
  return copy as Wall;
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
