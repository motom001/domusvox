/**
 * Reads a home saved by Sweet Home 3D (#743), so people who planned there can
 * bring it into DomusVox without drawing it again.
 *
 * A .sh3d file is a ZIP. Since Sweet Home 3D 5.3 it holds `Home.xml`, which
 * follows the published `SweetHome3D.dtd`; only that entry is read. Lengths
 * are in centimetres with y growing downwards on the plan (as in DomusVox),
 * angles in radians clockwise on the plan. Sweet Home 3D is GPL; no code,
 * models or texts of it are used here, only the file format.
 *
 * Nothing is guessed silently: what DomusVox takes over is counted per floor,
 * what it leaves out is listed with the reason, for the check before the import.
 */
import {
  floorId,
  HOUSE_SCHEMA,
  parseHouse,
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
import { parseXml, XmlError, type XmlElement } from "./xml.ts";

/** Why the file cannot be read at all. */
export type SweetHome3dError =
  /** Not a ZIP, or a broken one. */
  | "not-sh3d"
  /** Saved by a Sweet Home 3D older than 5.3: no Home.xml in it. */
  | "too-old"
  /** Home.xml is not readable XML or has no home in it. */
  | "broken"
  /** Neither walls nor rooms. */
  | "empty";

/** Things DomusVox does not take over, each with how many and which. */
export type SweetHome3dLeftOutKind =
  "room" | "opening" | "furniture" | "light" | "curve" | "drawing" | "background";

export type SweetHome3dResult =
  | { readonly ok: false; readonly error: SweetHome3dError }
  | {
      readonly ok: true;
      readonly house: ReturnType<typeof parseHouse>;
      readonly floors: readonly PlanFloorSummary[];
      readonly leftOut: readonly (PlanLeftOut & { readonly kind: SweetHome3dLeftOutKind })[];
    };

/** A drawn plan: good to a few centimetres, not to the millimetre (D59). */
const PROVENANCE: Provenance = { origin: "estimated", accuracy: 0.05 };

/** Sweet Home 3D's default wall height when neither wall, level nor home names one, in cm. */
const DEFAULT_WALL_HEIGHT = 250;

const FURNITURE = new Set(["pieceOfFurniture", "doorOrWindow", "light", "shelfUnit"]);

type Attrs = Readonly<Record<string, string>>;

const num = (v: string | undefined): number | undefined => {
  if (v === undefined || v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const text = (v: string | undefined): string | undefined => (v?.trim() ? v.trim() : undefined);
const round = (n: number) => Math.round(n * 1000) / 1000;
const cm = (v: number) => v / 100;

function edges(points: readonly Point[]): [Point, Point][] {
  return points.map((p, i) => [p, points[(i + 1) % points.length] ?? p]);
}

function areaOf(points: readonly Point[]): number {
  const sum = edges(points).reduce((s, [p, q]) => s + p.x * q.y - q.x * p.y, 0);
  return Math.abs(sum) / 2;
}

function inside(point: Point, polygon: readonly Point[]): boolean {
  let within = false;
  for (const [a, b] of edges(polygon)) {
    if (a.y > point.y !== b.y > point.y) {
      const x = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
      if (point.x < x) within = !within;
    }
  }
  return within;
}

/** Where a point lies along a wall (0 at its start, 1 at its end) and how far from it. */
function project(p: Point, a: Point, b: Point): { t: number; distance: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t =
    length2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2));
  return { t, distance: Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) };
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

/** Every element below `from`, in document order. */
function* descendants(from: XmlElement): Generator<XmlElement> {
  for (const child of from.children) {
    yield child;
    yield* descendants(child);
  }
}

/** Words in a piece's name or catalogue id, and the room scan category they mean. */
const CATEGORY_WORDS: readonly (readonly [RegExp, string])[] = [
  [/\b(stair|staircase|treppe|escalier)/iu, "stairs"],
  [/\b(sofa|couch|canap|settee|loveseat)/iu, "sofa"],
  [/\b(bed|bett|lit\b|cot|crib)/iu, "bed"],
  [/\b(chair|stuhl|chaise|armchair|sessel|fauteuil|stool|hocker|tabouret)/iu, "chair"],
  [/\b(table|tisch|desk|schreibtisch|bureau)/iu, "table"],
  [
    /\b(wardrobe|cupboard|cabinet|shelf|shelves|bookcase|dresser|chest|schrank|regal|kommode|armoire|étagère|etagere|commode|storage)/iu,
    "storage",
  ],
  [
    /\b(fridge|refrigerator|kühlschrank|kuehlschrank|réfrigérateur|refrigerateur|freezer)/iu,
    "refrigerator",
  ],
  [/\b(dishwasher|geschirrspüler|spülmaschine|lave-vaisselle)/iu, "dishwasher"],
  [/\b(washing|washer|dryer|waschmaschine|trockner|lave-linge|sèche-linge)/iu, "washerDryer"],
  [/\b(oven|backofen|four\b)/iu, "oven"],
  [/\b(cooker|stove|hob|herd|kochfeld|cuisinière|cuisiniere|plaque)/iu, "stove"],
  [/\b(sink|washbasin|basin|spüle|spuele|waschbecken|évier|evier|lavabo)/iu, "sink"],
  [/\b(toilet|wc|klo|toilette)/iu, "toilet"],
  [/\b(bath|bathtub|badewanne|baignoire|shower|dusche|douche)/iu, "bathtub"],
  [/\b(tv|television|fernseher|télévision|television)/iu, "television"],
  [/\b(fireplace|kamin|cheminée|cheminee|stove-wood|ofen)/iu, "fireplace"],
];

/** The room scan category of a piece, from its catalogue id and name; "other" if none fits. */
export function categoryOf(catalogId: string | undefined, name: string): string {
  // The catalogue id ("eTeks#doubleBed") is in English; names may be in any language.
  const id = (catalogId ?? "").replace(/^[^#]*#/u, "").replace(/([a-z])([A-Z])/gu, "$1 $2");
  for (const words of [id, name]) {
    for (const [pattern, category] of CATEGORY_WORDS) if (pattern.test(words)) return category;
  }
  return "other";
}

/** A door, window or passage, from the piece's catalogue id and name. */
function openingKindOf(catalogId: string | undefined, name: string): OpeningKind {
  const words = `${catalogId ?? ""} ${name}`;
  if (/window|fenster|fenêtre|fenetre|velux|skylight|dachfenster|roof ?light|glazing/iu.test(words))
    return "window";
  if (/opening|passage|durchgang|durchbruch|arch|bogen|service ?hatch/iu.test(words))
    return "opening";
  return "door";
}

/**
 * Reads a Sweet Home 3D file (.sh3d). Async because the ZIP is unpacked with
 * the browser's own DecompressionStream.
 *
 * - Every level becomes a floor; the first level at or above 0 cm is the
 *   ground floor, those below are basements.
 * - Walls keep their place, thickness and height; curved walls become their chord.
 * - Rooms keep their outline and name; the name gives their use where it says one.
 * - Doors and windows sit in the nearest wall of their floor, with their
 *   width and height, windows with their sill height.
 * - Furniture becomes a block of its size and turn in the room it stands in,
 *   with the room scan category its name or catalogue id says.
 */
export async function readSweetHome3d(
  bytes: Uint8Array,
  fileName?: string,
): Promise<SweetHome3dResult> {
  let files: Map<string, Uint8Array>;
  try {
    files = await readZip(bytes, ["Home.xml", "Home"]);
  } catch (error) {
    if (error instanceof ZipError) return { ok: false, error: "not-sh3d" };
    throw error;
  }
  const xml = files.get("Home.xml");
  if (!xml) return { ok: false, error: files.has("Home") ? "too-old" : "not-sh3d" };
  let home: XmlElement | undefined;
  try {
    home = parseXml(new TextDecoder().decode(xml)).children.find((e) => e.name === "home");
  } catch (error) {
    if (error instanceof XmlError) return { ok: false, error: "broken" };
    throw error;
  }
  if (!home) return { ok: false, error: "broken" };
  return readHome(home, fileName);
}

/** A wall as the house keeps it, without the thickness in centimetres used while reading. */
function withoutThickness(wall: Wall & { thicknessCm: number }): Wall {
  const copy: Partial<typeof wall> = { ...wall };
  delete copy.thicknessCm;
  return copy as Wall;
}

/** The part of the reader that works on the parsed Home.xml; exported for tests. */
export function readHome(home: XmlElement, fileName?: string): SweetHome3dResult {
  const leftOut = new Map<SweetHome3dLeftOutKind, string[]>();
  const count = (kind: SweetHome3dLeftOutKind, name: string) => {
    const names = leftOut.get(kind) ?? [];
    names.push(name);
    leftOut.set(kind, names);
  };

  const all = [...descendants(home)];
  const homeWallHeight = num(home.attrs.wallHeight) ?? DEFAULT_WALL_HEIGHT;

  // Levels, lowest first; without levels the whole home is one floor.
  const levelElements = all
    .filter((e) => e.name === "level" && text(e.attrs.id))
    .map((e, order) => ({
      id: e.attrs.id ?? "",
      name: text(e.attrs.name),
      elevation: num(e.attrs.elevation) ?? 0,
      index: num(e.attrs.elevationIndex) ?? order,
      height: num(e.attrs.height),
    }))
    .sort((a, b) => a.elevation - b.elevation || a.index - b.index);
  const levels =
    levelElements.length > 0
      ? levelElements
      : [{ id: "", name: undefined, elevation: 0, index: 0, height: undefined }];
  const groundIndex = Math.max(
    0,
    levels.findIndex((l) => l.elevation >= 0),
  );
  const floorOfLevel = new Map<string, string>();
  const floors: Floor[] = levels.map((l, i) => {
    const level = i - groundIndex;
    const id = floorId(level);
    floorOfLevel.set(l.id, id);
    return {
      id,
      name:
        l.name ??
        (level === 0 ? "Ground floor" : level < 0 ? "Basement" : `Floor ${String(level)}`),
      level,
      ...(level < 0 ? { kind: "basement" as const } : {}),
    };
  });
  const firstFloor = floors[groundIndex]?.id ?? floorId(0);
  const floorOf = (e: XmlElement) => floorOfLevel.get(e.attrs.level ?? "") ?? firstFloor;
  const levelHeight = new Map(levels.map((l) => [floorOfLevel.get(l.id) ?? firstFloor, l.height]));

  const walls0 = all.filter((e) => e.name === "wall");
  const rooms0 = all.filter((e) => e.name === "room");
  if (walls0.length === 0 && rooms0.length === 0) return { ok: false, error: "empty" };

  // Everything is moved so that nothing lies left of or above [0, 0].
  const xs: number[] = [];
  const ys: number[] = [];
  for (const w of walls0) {
    for (const [x, y] of [
      [w.attrs.xStart, w.attrs.yStart],
      [w.attrs.xEnd, w.attrs.yEnd],
    ]) {
      const px = num(x);
      const py = num(y);
      if (px !== undefined && py !== undefined) {
        xs.push(px);
        ys.push(py);
      }
    }
  }
  for (const r of rooms0) {
    for (const p of r.children.filter((c) => c.name === "point")) {
      const px = num(p.attrs.x);
      const py = num(p.attrs.y);
      if (px !== undefined && py !== undefined) {
        xs.push(px);
        ys.push(py);
      }
    }
  }
  const shiftX = xs.length ? Math.min(...xs) : 0;
  const shiftY = ys.length ? Math.min(...ys) : 0;
  const at = (x: number, y: number): Point => ({
    x: round(cm(x - shiftX)),
    y: round(cm(y - shiftY)),
  });

  const usedIds = new Set<string>(floors.map((f) => f.id));
  const uniqueId = (wanted: string) => {
    let id = wanted;
    for (let n = 2; usedIds.has(id); n++) id = `${wanted}-${String(n)}`;
    usedIds.add(id);
    return id;
  };

  // Rooms.
  const rooms: (Room & { outline: readonly Point[] })[] = [];
  let unnamed = 0;
  for (const r of rooms0) {
    const roomName = text(r.attrs.name) ?? `Room ${String(++unnamed)}`;
    const outline: Point[] = [];
    for (const p of r.children.filter((c) => c.name === "point")) {
      const px = num(p.attrs.x);
      const py = num(p.attrs.y);
      if (px !== undefined && py !== undefined) outline.push(at(px, py));
    }
    if (outline.length < 3 || outline.length > 200 || areaOf(outline) < 0.5) {
      count("room", roomName);
      continue;
    }
    const rx = outline.map((p) => p.x);
    const ry = outline.map((p) => p.y);
    const x = Math.min(...rx);
    const y = Math.min(...ry);
    const fid = floorOf(r);
    const use = useOfName(roomName);
    rooms.push({
      id: uniqueId(`${fid}-${slug(roomName)}`),
      floorId: fid,
      name: roomName,
      ...(use ? { use } : {}),
      area: { x, y, width: round(Math.max(...rx) - x), depth: round(Math.max(...ry) - y) },
      outline,
      provenance: PROVENANCE,
    });
  }
  const roomAt = (p: Point, fid: string) =>
    rooms.find((r) => r.floorId === fid && inside(p, r.outline));

  // Walls, with the rooms on either side.
  const walls: (Wall & { thicknessCm: number })[] = [];
  for (const w of walls0) {
    const x1 = num(w.attrs.xStart);
    const y1 = num(w.attrs.yStart);
    const x2 = num(w.attrs.xEnd);
    const y2 = num(w.attrs.yEnd);
    if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) continue;
    const start = at(x1, y1);
    const end = at(x2, y2);
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length < 0.01) continue;
    const fid = floorOf(w);
    if (num(w.attrs.arcExtent)) count("curve", w.attrs.id ?? "wall");
    const thicknessCm = num(w.attrs.thickness) ?? 0;
    const ownHeight = Math.max(num(w.attrs.height) ?? 0, num(w.attrs.heightAtEnd) ?? 0);
    const heightCm = ownHeight > 0 ? ownHeight : (levelHeight.get(fid) ?? homeWallHeight);
    // Look a little beyond each face of the wall for the room on that side.
    const nx = -(end.y - start.y) / length;
    const ny = (end.x - start.x) / length;
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const reach = cm(thicknessCm) / 2 + 0.1;
    const roomIds = [1, -1]
      .map((side) => roomAt({ x: mid.x + side * nx * reach, y: mid.y + side * ny * reach }, fid))
      .flatMap((r) => (r ? [r.id] : []))
      .filter((id, i, list) => list.indexOf(id) === i);
    walls.push({
      id: uniqueId(`${fid}-wall-${String(walls.length + 1)}`),
      floorId: fid,
      roomIds,
      start,
      end,
      ...(thicknessCm > 0 ? { thickness: round(cm(thicknessCm)) } : {}),
      height: round(cm(heightCm)),
      provenance: PROVENANCE,
      thicknessCm,
    });
  }

  // Doors, windows and furniture; pieces in a group keep their own place.
  const openings: Opening[] = [];
  const furniture: Furniture[] = [];
  const doors = new Map<string, number>();
  const windows = new Map<string, number>();
  for (const e of all) {
    if (!FURNITURE.has(e.name)) continue;
    const a: Attrs = e.attrs;
    const label = text(a.name) ?? e.name;
    if (a.visible === "false") continue;
    const x = num(a.x);
    const y = num(a.y);
    const width = num(a.width);
    const depth = num(a.depth);
    const height = num(a.height);
    if (x === undefined || y === undefined || !width || !depth || !height) {
      count(e.name === "doorOrWindow" ? "opening" : "furniture", label);
      continue;
    }
    const centre = at(x, y);
    const fid = floorOf(e);
    const angle = num(a.angle) ?? 0;
    if (e.name === "light") {
      count("light", label);
      continue;
    }
    if (e.name === "doorOrWindow" || a.doorOrWindow === "true") {
      const kind = openingKindOf(a.catalogId, label);
      const nearest = walls
        .filter((w) => w.floorId === fid)
        .map((w) => ({ wall: w, ...project(centre, w.start, w.end) }))
        .sort((p, q) => p.distance - q.distance)[0];
      const fits =
        nearest && nearest.distance <= cm(Math.max(nearest.wall.thicknessCm, depth)) / 2 + 0.2;
      if (!nearest || !fits) {
        count("opening", label);
        continue;
      }
      const { wall } = nearest;
      const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
      // Only the part of the piece that cuts the wall counts (wallWidth, as a share of its width).
      const cut = Math.min(cm(width) * Math.min(1, num(a.wallWidth) ?? 1), length);
      const half = cut / 2 / length;
      const t = Math.min(1 - half, Math.max(half, nearest.t));
      const along = (s: number): Point => ({
        x: round(wall.start.x + s * (wall.end.x - wall.start.x)),
        y: round(wall.start.y + s * (wall.end.y - wall.start.y)),
      });
      const elevation = num(a.elevation) ?? 0;
      openings.push({
        id: uniqueId(`${fid}-${kind}-${String(openings.length + 1)}`),
        floorId: fid,
        kind,
        wallId: wall.id,
        roomIds: wall.roomIds,
        start: along(t - half),
        end: along(t + half),
        height: round(cm(height)),
        ...(kind === "window" ? { sillHeight: round(cm(elevation)) } : {}),
        provenance: PROVENANCE,
      });
      const tally = kind === "window" ? windows : doors;
      tally.set(fid, (tally.get(fid) ?? 0) + 1);
      continue;
    }
    if (e.name !== "pieceOfFurniture" && e.name !== "shelfUnit") continue;
    const room = roomAt(centre, fid);
    if (!room) {
      count("furniture", label);
      continue;
    }
    // Back corners first, then the front (the side the piece faces, +y unturned).
    const w = cm(width) / 2;
    const d = cm(depth) / 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const corner = (lx: number, ly: number): Point => ({
      x: round(centre.x + lx * cos - ly * sin),
      y: round(centre.y + lx * sin + ly * cos),
    });
    const category = categoryOf(a.catalogId, label);
    furniture.push({
      id: uniqueId(`${room.id}-${slug(category)}`),
      roomId: room.id,
      category,
      name: label,
      footprint: [corner(-w, -d), corner(w, -d), corner(w, d), corner(-w, d)],
      height: round(cm(height)),
    });
  }

  // What the plan draws for the eye only.
  for (const e of all) {
    if (e.name === "label" || e.name === "dimensionLine" || e.name === "polyline")
      count("drawing", e.name);
    if (e.name === "backgroundImage") count("background", "image");
  }

  const summaries: PlanFloorSummary[] = floors.map((f) => ({
    name: typeof f.name === "string" ? f.name : f.id,
    rooms: rooms.filter((r) => r.floorId === f.id).length,
    walls: walls.filter((w) => w.floorId === f.id).length,
    doors: doors.get(f.id) ?? 0,
    windows: windows.get(f.id) ?? 0,
    devices: 0,
  }));

  const house = parseHouse({
    schema: HOUSE_SCHEMA,
    building: {
      // Not the home's own "name": Sweet Home 3D keeps the full path of the file there.
      name: text(fileName?.replace(/^.*[\\/]/u, "").replace(/\.sh3d$/iu, "")) ?? "Sweet Home 3D",
      floors,
    },
    apartment: {
      rooms,
      walls: walls.map(withoutThickness),
      openings,
      furniture,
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
