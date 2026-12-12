/**
 * Reads a project exported from Floorplanner (#744), so people who planned
 * there can bring it into DomusVox without drawing it again.
 *
 * Floorplanner's "Quick Export" sends a ZIP with the project as FML
 * (Floorplan Markup Language) and pictures. FML 3.0 is a documented JSON
 * format: lengths in centimetres, x to the right and y downwards on the plan
 * (as in DomusVox), each floor with one or more designs holding walls with
 * their doors and windows, areas (rooms) and items (furniture). Only that
 * format is read; no code or assets of Floorplanner are used.
 *
 * Nothing is guessed silently: what DomusVox takes over is counted per floor,
 * what it leaves out is listed with the reason, for the check before the import.
 */
import {
  floorId,
  HOUSE_SCHEMA,
  parseHouse,
  pointInPolygon,
  polygonArea,
  zipEntryNames,
  type Floor,
  type Furniture,
  type Opening,
  type OpeningKind,
  type PlanFloorSummary,
  type PlanLeftOut,
  type Point,
  type Provenance,
  type Room,
  type Wall,
} from "@domusvox/core";
import { useOfName } from "@domusvox/homey";
import { readZip, ZipError } from "@domusvox/openplan3d";

/** Why the file cannot be read at all. */
export type FloorplannerError =
  /** Neither FML JSON nor a ZIP with an .fml file in it. */
  | "not-fml"
  /** FML in the older XML form, which this reader does not know yet. */
  | "fml-xml"
  /** Neither walls nor rooms. */
  | "empty";

/** Things DomusVox does not take over, each with how many and which. */
export type FloorplannerLeftOutKind =
  "room" | "opening" | "furniture" | "light" | "curve" | "drawing" | "background" | "design";

export type FloorplannerResult =
  | { readonly ok: false; readonly error: FloorplannerError }
  | {
      readonly ok: true;
      readonly house: ReturnType<typeof parseHouse>;
      readonly floors: readonly PlanFloorSummary[];
      readonly leftOut: readonly (PlanLeftOut & { readonly kind: FloorplannerLeftOutKind })[];
    };

/** A drawn plan: good to a few centimetres, not to the millimetre (D59). */
const PROVENANCE: Provenance = { origin: "estimated", accuracy: 0.05 };

/** Floorplanner's default wall height when the floor names none, in cm. */
const DEFAULT_WALL_HEIGHT = 280;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const text = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const round = (n: number) => Math.round(n * 1000) / 1000;
const cm = (v: number) => v / 100;

function pointOf(v: unknown): { x: number; y: number } | undefined {
  if (!isObject(v)) return undefined;
  const x = num(v.x);
  const y = num(v.y);
  return x === undefined || y === undefined ? undefined : { x, y };
}

/** How high a wall rises at one end: its top above its bottom, in cm; 0 if unknown. */
function rise(end: unknown): number {
  if (!isObject(end)) return 0;
  return (num(end.h) ?? 0) - (num(end.z) ?? 0);
}

function slug(name: string): string {
  const s = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/gu, "")
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
  return s || "room";
}

/** The project inside an FML file: the top level, or under `project`. */
function projectOf(data: unknown): Json | undefined {
  if (!isObject(data)) return undefined;
  if (Array.isArray(data.floors)) return data;
  if (isObject(data.project) && Array.isArray(data.project.floors)) return data.project;
  return undefined;
}

/** The FML text from a ZIP (the first .fml file, else a .json one) or the file itself. */
async function fmlText(bytes: Uint8Array): Promise<string | undefined> {
  const names = zipEntryNames(bytes);
  if (names.length === 0) return new TextDecoder().decode(bytes);
  const base = (n: string) => n.slice(n.lastIndexOf("/") + 1);
  const wanted =
    names.find((n) => n.toLowerCase().endsWith(".fml")) ??
    names.find((n) => n.toLowerCase().endsWith(".json"));
  if (!wanted) return undefined;
  const files = await readZip(bytes, [base(wanted)]);
  const file = files.get(base(wanted));
  return file ? new TextDecoder().decode(file) : undefined;
}

/**
 * Reads a Floorplanner export: the ZIP from "Quick Export", or the FML file on
 * its own. Async because the ZIP is unpacked with the browser's own
 * DecompressionStream.
 */
export async function readFloorplanner(
  bytes: Uint8Array,
  fileName?: string,
): Promise<FloorplannerResult> {
  let source: string | undefined;
  try {
    source = await fmlText(bytes);
  } catch (error) {
    if (error instanceof ZipError) return { ok: false, error: "not-fml" };
    throw error;
  }
  const trimmed = source?.replace(/^\uFEFF/u, "").trimStart();
  if (!trimmed) return { ok: false, error: "not-fml" };
  if (trimmed.startsWith("<")) return { ok: false, error: "fml-xml" };
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "not-fml" };
  }
  const project = projectOf(data);
  if (!project) return { ok: false, error: "not-fml" };
  return readProject(project, fileName);
}

/** The part of the reader that works on the parsed project; exported for tests. */
export function readProject(project: Json, fileName?: string): FloorplannerResult {
  const leftOut = new Map<FloorplannerLeftOutKind, string[]>();
  const count = (kind: FloorplannerLeftOutKind, name: string) => {
    const names = leftOut.get(kind) ?? [];
    names.push(name);
    leftOut.set(kind, names);
  };

  // Floors by their level; the order in the file breaks a tie.
  const sourceFloors = list(project.floors)
    .filter(isObject)
    .map((f, order) => ({ f, level: num(f.level) ?? order, order }))
    .sort((a, b) => a.level - b.level || a.order - b.order);
  // Two floors on the same level get the next free one, so every floor keeps its own.
  const usedLevels = new Set<number>();
  const levels = sourceFloors.map(({ level }) => {
    let l = Math.round(level);
    while (usedLevels.has(l)) l++;
    usedLevels.add(l);
    return l;
  });

  // Only the first design of a floor is the plan; others are variants.
  const designs = sourceFloors.map(({ f }) => {
    const all = list(f.designs).filter(isObject);
    for (const extra of all.slice(1)) count("design", text(extra.name) ?? text(f.name) ?? "design");
    if (isObject(f.drawing)) count("background", text(f.name) ?? "floor");
    return all[0];
  });

  // Everything is moved so that nothing lies left of or above [0, 0].
  const xs: number[] = [];
  const ys: number[] = [];
  for (const d of designs) {
    for (const w of list(d?.walls).filter(isObject)) {
      for (const p of [pointOf(w.a), pointOf(w.b)]) {
        if (p) {
          xs.push(p.x);
          ys.push(p.y);
        }
      }
    }
    for (const a of list(d?.areas).filter(isObject)) {
      for (const p of list(a.poly).map(pointOf)) {
        if (p) {
          xs.push(p.x);
          ys.push(p.y);
        }
      }
    }
  }
  if (xs.length === 0) return { ok: false, error: "empty" };
  const shiftX = Math.min(...xs);
  const shiftY = Math.min(...ys);
  const at = (p: { x: number; y: number }): Point => ({
    x: round(cm(p.x - shiftX)),
    y: round(cm(p.y - shiftY)),
  });

  const usedIds = new Set<string>();
  const uniqueId = (wanted: string) => {
    let id = wanted;
    for (let n = 2; usedIds.has(id); n++) id = `${wanted}-${String(n)}`;
    usedIds.add(id);
    return id;
  };

  const floors: Floor[] = [];
  const rooms: (Room & { outline: readonly Point[] })[] = [];
  const walls: Wall[] = [];
  const openings: Opening[] = [];
  const furniture: Furniture[] = [];
  const summaries: PlanFloorSummary[] = [];
  let unnamed = 0;

  sourceFloors.forEach(({ f }, index) => {
    const level = levels[index] ?? index;
    const fid = floorId(level);
    usedIds.add(fid);
    const floorName =
      text(f.name) ??
      (level === 0 ? "Ground floor" : level < 0 ? "Basement" : `Floor ${String(level)}`);
    floors.push({ id: fid, name: floorName, level, ...(level < 0 ? { kind: "basement" } : {}) });
    const design = designs[index];
    const floorHeight = num(f.height) ?? DEFAULT_WALL_HEIGHT;

    // Rooms: areas lie on the faces of the walls.
    const floorRooms: (Room & { outline: readonly Point[] })[] = [];
    for (const a of list(design?.areas).filter(isObject)) {
      const roomName = text(a.customName) ?? text(a.name) ?? `Room ${String(++unnamed)}`;
      const poly = list(a.poly).map(pointOf);
      if (poly.length < 3 || poly.length > 200 || poly.some((p) => !p)) {
        count("room", roomName);
        continue;
      }
      const outline = (poly as { x: number; y: number }[]).map(at);
      if (polygonArea(outline) < 0.5) {
        count("room", roomName);
        continue;
      }
      const rx = outline.map((p) => p.x);
      const ry = outline.map((p) => p.y);
      const x = Math.min(...rx);
      const y = Math.min(...ry);
      const use = useOfName(roomName);
      const room = {
        id: uniqueId(`${fid}-${slug(roomName)}`),
        floorId: fid,
        name: roomName,
        ...(use ? { use } : {}),
        area: { x, y, width: round(Math.max(...rx) - x), depth: round(Math.max(...ry) - y) },
        outline,
        provenance: PROVENANCE,
      };
      floorRooms.push(room);
      rooms.push(room);
    }
    const roomAt = (p: Point) => floorRooms.find((r) => pointInPolygon(p, r.outline));

    let doors = 0;
    let windows = 0;
    let floorWalls = 0;
    for (const w of list(design?.walls).filter(isObject)) {
      const a = pointOf(w.a);
      const b = pointOf(w.b);
      if (!a || !b) continue;
      const start = at(a);
      const end = at(b);
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      if (length < 0.01) continue;
      if (pointOf(w.c)) count("curve", text(w.id) ?? "wall");
      const thicknessCm = num(w.thickness) ?? 0;
      const height = Math.max(rise(w.az), rise(w.bz));
      // The rooms on either face of the wall.
      const nx = -(end.y - start.y) / length;
      const ny = (end.x - start.x) / length;
      const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
      const reach = cm(thicknessCm) / 2 + 0.1;
      const roomIds = [1, -1]
        .map((side) => roomAt({ x: mid.x + side * nx * reach, y: mid.y + side * ny * reach }))
        .flatMap((r) => (r ? [r.id] : []))
        .filter((id, i, ids) => ids.indexOf(id) === i);
      const wall: Wall = {
        id: uniqueId(`${fid}-wall-${String(walls.length + 1)}`),
        floorId: fid,
        roomIds,
        start,
        end,
        ...(thicknessCm > 0 ? { thickness: round(cm(thicknessCm)) } : {}),
        height: round(cm(height > 0 ? height : floorHeight)),
        provenance: PROVENANCE,
      };
      walls.push(wall);
      floorWalls++;

      for (const o of list(w.openings).filter(isObject)) {
        const type = text(o.type);
        const kind: OpeningKind = type === "window" ? "window" : "door";
        const label = text(o.name) ?? type ?? "opening";
        const width = num(o.width);
        const t = num(o.t);
        if (!width || t === undefined) {
          count("opening", label);
          continue;
        }
        const cut = Math.min(cm(width), length);
        const half = cut / 2 / length;
        const centre = Math.min(1 - half, Math.max(half, t));
        const along = (s: number): Point => ({
          x: round(start.x + s * (end.x - start.x)),
          y: round(start.y + s * (end.y - start.y)),
        });
        const openingHeight = num(o.z_height);
        const sill = num(o.z);
        openings.push({
          id: uniqueId(`${fid}-${kind}-${String(openings.length + 1)}`),
          floorId: fid,
          kind,
          wallId: wall.id,
          roomIds,
          start: along(centre - half),
          end: along(centre + half),
          ...(openingHeight ? { height: round(cm(openingHeight)) } : {}),
          ...(kind === "window" && sill !== undefined ? { sillHeight: round(cm(sill)) } : {}),
          provenance: PROVENANCE,
        });
        if (kind === "window") windows++;
        else doors++;
      }
    }

    // Items: furniture blocks; lights stay behind. The asset id does not say what a piece is.
    for (const item of list(design?.items).filter(isObject)) {
      const label = text(item.name) ?? "item";
      const x = num(item.x);
      const y = num(item.y);
      const width = num(item.width);
      const depth = num(item.height);
      const height = num(item.z_height);
      if (isObject(item.light)) {
        count("light", label);
        continue;
      }
      if (x === undefined || y === undefined || !width || !depth || !height) {
        count("furniture", label);
        continue;
      }
      const centre = at({ x, y });
      const room = roomAt(centre);
      if (!room) {
        count("furniture", label);
        continue;
      }
      const angle = ((num(item.rotation) ?? 0) * Math.PI) / 180;
      const w = cm(width) / 2;
      const d = cm(depth) / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const corner = (lx: number, ly: number): Point => ({
        x: round(centre.x + lx * cos - ly * sin),
        y: round(centre.y + lx * sin + ly * cos),
      });
      furniture.push({
        id: uniqueId(`${room.id}-item`),
        roomId: room.id,
        category: "other",
        ...(text(item.name) ? { name: label } : {}),
        footprint: [corner(-w, -d), corner(w, -d), corner(w, d), corner(-w, d)],
        height: round(cm(height)),
      });
    }

    for (const kind of ["labels", "dimensions", "lines"] as const) {
      list(design?.[kind]).forEach(() => {
        count("drawing", kind);
      });
    }

    summaries.push({
      name: floorName,
      rooms: floorRooms.length,
      walls: floorWalls,
      doors,
      windows,
      devices: 0,
    });
  });

  if (walls.length === 0 && rooms.length === 0) return { ok: false, error: "empty" };

  const house = parseHouse({
    schema: HOUSE_SCHEMA,
    building: {
      name:
        text(project.name) ??
        text(fileName?.replace(/^.*[\\/]/u, "").replace(/\.(zip|fml|json)$/iu, "")) ??
        "Floorplanner",
      floors,
    },
    apartment: { rooms, walls, openings, furniture },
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
