/**
 * Turns RoomPlan parts into floor plan rooms: the room outline, walls as segments,
 * doors, windows and openings on their wall, and furniture footprints.
 *
 * The scan frame of RoomPlan is arbitrary (it starts where the phone was), so the
 * result is turned until the walls run along the axes and moved so that the plan
 * starts at 0/0. All values are in metres, rounded to millimetres.
 */
import {
  convexHull,
  distance,
  lineIntersection,
  mm,
  insidePolygon,
  polygonArea,
  rotate,
  toSegment,
  type Point,
} from "./geometry.ts";
import { splitFloor, type RoomSeed } from "./rooms.ts";
import { RoomPlanImportError, type RawElement } from "./scene.ts";

export interface ScanWall {
  readonly id: string;
  readonly start: Point;
  readonly end: Point;
  readonly thickness: number;
  readonly height: number;
}

export type OpeningKind = "door" | "window" | "opening";

export interface ScanOpening {
  readonly id: string;
  readonly kind: OpeningKind;
  /** The wall the opening sits in, if one is close enough. */
  readonly wallId?: string;
  readonly start: Point;
  readonly end: Point;
  readonly width: number;
  readonly height: number;
  /** Height of the lower edge above the floor (0 for doors). */
  readonly sillHeight: number;
}

export interface ScanObject {
  readonly id: string;
  /** RoomPlan category, e.g. "Sofa", "Table", "Storage". */
  readonly category: string;
  /** Footprint corners on the floor plan. */
  readonly footprint: readonly Point[];
  readonly height: number;
}

export interface ScanRoom {
  readonly id: string;
  /** The room type RoomPlan recognised, e.g. "kitchen", "bedroom", "livingRoom". */
  readonly label?: string;
  /** Floor outline, one point per corner. */
  readonly outline: readonly Point[];
  /** False if the walls did not close and the outline is only an estimate (convex hull). */
  readonly outlineClosed: boolean;
  /** Floor area in square metres. */
  readonly area: number;
  /** Room height (highest wall). */
  readonly height: number;
  readonly walls: readonly ScanWall[];
  readonly openings: readonly ScanOpening[];
  readonly objects: readonly ScanObject[];
  /** How far the plan is turned from the scan's own frame, in degrees clockwise. */
  readonly turn?: number;
}

export type ImportWarning =
  /** The walls of a room do not form a closed ring; the outline is estimated. */
  | "outline-not-closed"
  /** A door, window or opening is not near any wall. */
  | "opening-without-wall";

export interface RoomPlanImport {
  readonly rooms: readonly ScanRoom[];
  /** Size of the whole plan. */
  readonly width: number;
  readonly depth: number;
  readonly warnings: readonly ImportWarning[];
  /** How far the plan is turned from the scan's own frame, in degrees clockwise. */
  readonly turn: number;
}

/** Walls closer than this at their ends count as one corner. */
const CORNER_TOLERANCE = 0.6;
/** Doors and windows further than this from every wall get no wall. */
const WALL_TOLERANCE = 0.35;

const numberIn = (name: string): number => Number(/\d+/.exec(name)?.[0] ?? 0);
/** "Wall3" becomes "wall-3", "Storage_12" becomes "storage-12". */
const idOf = (element: RawElement): string => {
  const match = /^([A-Za-z]+)_?(\d*)$/.exec(element.name.replace(/_grp$/, ""));
  const word = (match?.[1] ?? element.kind).toLowerCase();
  return match?.[2] ? `${word}-${match[2]}` : word;
};

/** The angle that makes the walls run along the axes (length-weighted, modulo 90°). */
export function dominantAngle(walls: readonly RawElement[]): number {
  let sin = 0;
  let cos = 0;
  for (const wall of walls) {
    const angle = Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x);
    const length = distance(wall.start, wall.end);
    sin += length * Math.sin(4 * angle);
    cos += length * Math.cos(4 * angle);
  }
  return Math.atan2(sin, cos) / 4;
}

interface Segment {
  readonly start: Point;
  readonly end: Point;
}

/** Chains wall segments into a closed outline, or reports that they do not close. */
export function outlineFromWalls(walls: readonly Segment[]): { outline: Point[]; closed: boolean } {
  const [first, ...rest] = walls;
  if (!first) return { outline: [], closed: false };
  const ordered: Segment[] = [first];
  const unused = [...rest];
  for (;;) {
    const tail = ordered.at(-1)?.end ?? first.end;
    let best: { index: number; flip: boolean; gap: number } | undefined;
    unused.forEach((segment, index) => {
      for (const flip of [false, true]) {
        const gap = distance(tail, flip ? segment.end : segment.start);
        if (!best || gap < best.gap) best = { index, flip, gap };
      }
    });
    if (!best || best.gap > CORNER_TOLERANCE) break;
    const [next] = unused.splice(best.index, 1);
    if (!next) break;
    ordered.push(best.flip ? { start: next.end, end: next.start } : next);
  }
  const last = ordered.at(-1) ?? first;
  const closed =
    unused.length === 0 &&
    ordered.length >= 3 &&
    distance(last.end, first.start) <= CORNER_TOLERANCE;
  if (!closed) {
    const points = walls.flatMap((w) => [w.start, w.end]);
    return { outline: convexHull(points), closed: false };
  }
  const outline: Point[] = [];
  ordered.forEach((segment, i) => {
    const previous = ordered[(i + ordered.length - 1) % ordered.length] ?? segment;
    const corner = lineIntersection(previous.start, previous.end, segment.start, segment.end);
    // Parallel neighbours (a wall split in two) do not make a corner.
    if (corner && distance(corner, segment.start) <= CORNER_TOLERANCE * 2) outline.push(corner);
  });
  return { outline, closed: outline.length >= 3 };
}

/** Splits one scanned floor into its rooms, by the room labels RoomPlan placed. */
function splitRooms(
  whole: ScanRoom,
  labels: readonly RoomSeed[],
  floor: readonly (readonly [Point, Point, Point])[],
): ScanRoom[] {
  const areas = splitFloor(whole.walls, labels, floor);
  const ids = new Set<string>();
  const idFor = (label: string | undefined): string => {
    const base = label ? label.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase() : "room";
    let id = base;
    for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
    ids.add(id);
    return id;
  };
  return areas.map((area) => {
    const label = area.seed === undefined ? undefined : labels[area.seed]?.label;
    const walls = area.walls.flatMap((i) => whole.walls[i] ?? []);
    const outline = area.outline;
    // A door between two rooms belongs to both; a window to the room on its inner side.
    const openings = whole.openings.filter((o) => {
      const dx = o.end.x - o.start.x;
      const dy = o.end.y - o.start.y;
      const length = Math.hypot(dx, dy) || 1;
      const centre = { x: (o.start.x + o.end.x) / 2, y: (o.start.y + o.end.y) / 2 };
      return [-0.35, 0.35].some((d) =>
        insidePolygon(
          { x: centre.x - (dy / length) * d, y: centre.y + (dx / length) * d },
          outline,
        ),
      );
    });
    const objects = whole.objects.filter((o) => {
      const c = o.footprint.reduce((sum, p) => ({ x: sum.x + p.x / 4, y: sum.y + p.y / 4 }), {
        x: 0,
        y: 0,
      });
      return insidePolygon(c, outline);
    });
    return {
      id: idFor(label),
      ...(label ? { label } : {}),
      outline,
      outlineClosed: true,
      area: Math.round(polygonArea(outline) * 100) / 100,
      height: walls.length > 0 ? Math.max(...walls.map((w) => w.height)) : whole.height,
      walls,
      openings,
      objects,
    };
  });
}

/** Builds the floor plan rooms from the RoomPlan parts of a scene. */
export function buildImport(input: readonly RawElement[]): RoomPlanImport {
  let elements = input;
  const sections = elements.filter((e) => e.kind === "section");
  elements = elements.filter((e) => e.kind !== "section");
  const allWalls = elements.filter((e) => e.kind === "wall");
  if (allWalls.length === 0) {
    throw new RoomPlanImportError(
      "no-room",
      "The file contains no walls. Is it a room scan from a RoomPlan app?",
    );
  }
  const floorY = Math.min(...allWalls.map((w) => w.bottom));
  const angle = dominantAngle(allWalls);
  const turned = elements.map((e) => ({
    ...e,
    start: rotate(e.start, -angle),
    end: rotate(e.end, -angle),
  }));
  const wallPoints = turned.filter((e) => e.kind === "wall").flatMap((w) => [w.start, w.end]);
  const minX = Math.min(...wallPoints.map((p) => p.x));
  const minY = Math.min(...wallPoints.map((p) => p.y));
  const place = (p: Point): Point => ({ x: mm(p.x - minX), y: mm(p.y - minY) });
  const placed = turned.map((e) => ({ ...e, start: place(e.start), end: place(e.end) }));
  const toPlan = (t: readonly [Point, Point, Point]) =>
    t.map((p) => place(rotate(p, -angle))) as unknown as readonly [Point, Point, Point];
  // Polycam draws each room's floor and names it after the room (see floorLabel).
  const ownFloor = (name: string) =>
    elements.find((e) => e.kind === "floor" && e.name === name)?.triangles?.map(toPlan);
  const labels = sections.map((e) => {
    const area = ownFloor(e.name);
    return {
      label: e.category ?? "room",
      at: place(rotate(e.start, -angle)),
      ...(area ? { area } : {}),
    };
  });

  const warnings = new Set<ImportWarning>();
  const roomKeys = [...new Set(placed.map((e) => e.room ?? "room"))];
  const rooms: ScanRoom[] = [];
  const used = new Set<string>();
  /** RoomPlan numbers doors and windows per wall, so "Door0" can appear twice. */
  const unique = (id: string): string => {
    let candidate = id;
    for (let n = 2; used.has(candidate); n++) candidate = `${id}-${n}`;
    used.add(candidate);
    return candidate;
  };
  for (const key of roomKeys) {
    const inRoom = placed.filter((e) => (e.room ?? "room") === key);
    const prefix = roomKeys.length > 1 ? `${key.toLowerCase()}-` : "";
    const rawWalls = inRoom
      .filter((e) => e.kind === "wall")
      .sort((a, b) => numberIn(a.name) - numberIn(b.name));
    if (rawWalls.length === 0) continue;
    const walls: ScanWall[] = rawWalls.map((w) => ({
      id: unique(prefix + idOf(w)),
      start: w.start,
      end: w.end,
      thickness: mm(w.thickness),
      height: mm(w.top - w.bottom),
    }));

    const openings: ScanOpening[] = [];
    for (const o of inRoom.filter(
      (e) => e.kind === "door" || e.kind === "window" || e.kind === "opening",
    )) {
      const centre = { x: (o.start.x + o.end.x) / 2, y: (o.start.y + o.end.y) / 2 };
      const byGroup = o.group ? rawWalls.findIndex((w) => w.group === o.group) : -1;
      let wallIndex = byGroup;
      if (wallIndex < 0) {
        let best = WALL_TOLERANCE;
        rawWalls.forEach((w, i) => {
          const hit = toSegment(centre, w.start, w.end);
          if (hit.distance <= best && hit.t >= -0.05 && hit.t <= 1.05) {
            best = hit.distance;
            wallIndex = i;
          }
        });
      }
      const wall = walls[wallIndex];
      if (!wall) warnings.add("opening-without-wall");
      openings.push({
        id: unique(prefix + idOf(o)),
        kind: o.kind as OpeningKind,
        ...(wall ? { wallId: wall.id } : {}),
        start: o.start,
        end: o.end,
        width: mm(distance(o.start, o.end)),
        height: mm(o.top - o.bottom),
        sillHeight: o.kind === "door" ? 0 : Math.max(0, mm(o.bottom - floorY)),
      });
    }

    const objects: ScanObject[] = inRoom
      .filter((e) => e.kind === "object")
      .map((o) => {
        const dx = o.end.x - o.start.x;
        const dy = o.end.y - o.start.y;
        const length = Math.hypot(dx, dy) || 1;
        const nx = (-dy / length) * (o.thickness / 2);
        const ny = (dx / length) * (o.thickness / 2);
        return {
          id: unique(prefix + idOf(o)),
          category: o.category ?? "Object",
          footprint: [
            { x: o.start.x + nx, y: o.start.y + ny },
            { x: o.end.x + nx, y: o.end.y + ny },
            { x: o.end.x - nx, y: o.end.y - ny },
            { x: o.start.x - nx, y: o.start.y - ny },
          ].map((p) => ({ x: mm(p.x), y: mm(p.y) })),
          height: mm(o.top - o.bottom),
        };
      });

    const { outline, closed } = outlineFromWalls(walls);
    if (!closed) warnings.add("outline-not-closed");
    const rounded = outline.map((p) => ({ x: mm(p.x), y: mm(p.y) }));
    const label =
      roomKeys.length === 1 && labels.length === 1
        ? labels[0]?.label
        : labels.find((l) => insidePolygon(l.at, rounded))?.label;
    rooms.push({
      id: prefix ? key.toLowerCase() : "room",
      ...(label ? { label } : {}),
      outline: rounded,
      outlineClosed: closed,
      area: Math.round(polygonArea(rounded) * 100) / 100,
      height: Math.max(...walls.map((w) => w.height)),
      walls,
      openings,
      objects,
    });
  }

  // A multi-room export: one set of walls, several room labels. Split it into rooms.
  const whole = rooms[0];
  if (rooms.length === 1 && whole && labels.length > 1) {
    const floor = placed
      .filter((e) => e.kind === "floor")
      .flatMap((e) => e.triangles ?? [])
      .map(toPlan);
    const split = splitRooms(whole, labels, floor);
    if (split.length > 0) {
      rooms.splice(0, 1, ...split);
      warnings.delete("outline-not-closed");
    }
  }

  const corners = rooms.flatMap((r) => r.outline);
  // rotate() by a positive angle turns clockwise on the plan (y points down).
  const turn = mm(((((-angle * 180) / Math.PI) % 360) + 360) % 360);
  return {
    rooms: rooms.map((r) => ({ ...r, turn })),
    width: mm(Math.max(...corners.map((p) => p.x))),
    depth: mm(Math.max(...corners.map((p) => p.y))),
    warnings: [...warnings],
    turn,
  };
}
