import {
  localize,
  pointInPolygon,
  roomOutline,
  roomsFromWalls,
  type Floor,
  type Furniture,
  type House,
  type LocalizedName,
  type Opening,
  type OpeningKind,
  type Point,
  type Room,
  type RoomUse,
  type Wall,
} from "@domusvox/core";

/** Where openPlan3D runs, unless it is hosted elsewhere (at home, say). */
export const OPENPLAN3D_APP = "https://app.openplan3d.com";

/** A wall, door, window, passage or piece of furniture: a block in RoomPlan's terms. */
export interface OpenPlanSurface {
  readonly identifier: string;
  /** RoomPlan's category as Swift encodes it, e.g. `{ "door": { "isOpen": false } }`. */
  readonly category: Readonly<Record<string, unknown>>;
  /** Length (width), height and thickness (depth), in metres. */
  readonly dimensions: readonly number[];
  /** Column-major 4×4; translation at 12–14, the block's local x along (0, 2). */
  readonly transform: readonly number[];
  readonly story?: number;
  readonly parentIdentifier?: string | null;
  readonly confidence?: unknown;
  readonly polygonCorners?: readonly unknown[];
  readonly completedEdges?: readonly unknown[];
  /** Doors: single, double, sliding, patio. Windows: fixed, sliding. */
  readonly style?: string;
  /** Doors: the hinge at the jamb where the wall starts. */
  readonly hingeLeft?: boolean;
  /** Doors: opening towards the wall's normal (-dy, dx) on the plan. */
  readonly opensInward?: boolean;
  /** Windows: metres above the floor. */
  readonly sillHeight?: number;
}

/** A room: a point inside it, its kind and its name. */
export interface OpenPlanSection {
  readonly label: string;
  readonly center: readonly number[];
  readonly story?: number;
  readonly displayName?: string;
}

/** openPlan3D's handoff format, version 1 (RoomPlan JSON with additions). */
export interface OpenPlan {
  readonly openplanPrepared?: boolean;
  readonly openplanHandoffVersion?: number;
  readonly version?: number;
  readonly identifier?: string;
  readonly story?: number;
  readonly walls?: readonly OpenPlanSurface[];
  readonly doors?: readonly OpenPlanSurface[];
  readonly windows?: readonly OpenPlanSurface[];
  readonly openings?: readonly OpenPlanSurface[];
  readonly objects?: readonly OpenPlanSurface[];
  readonly floors?: readonly unknown[];
  readonly sections?: readonly OpenPlanSection[];
  readonly stories?: readonly { readonly index: number; readonly name?: string }[];
  readonly defaults?: {
    readonly ceilingHeight?: number;
    readonly interiorWallThickness?: number;
    readonly exteriorWallThickness?: number;
  };
  readonly planNotes?: string;
  readonly [block: string]: unknown;
}

/** Why a plan from openPlan3D could not be read. */
export class OpenPlanError extends Error {
  constructor(
    readonly code: "not-a-plan" | "newer-version" | "broken-element",
    message: string,
  ) {
    super(message);
    this.name = "OpenPlanError";
  }
}

const WALL_HEIGHT = 2.5;
const WALL_THICKNESS = 0.12;
const DOOR_HEIGHT = 2.0;
const WINDOW_HEIGHT = 1.2;
const WINDOW_SILL = 0.9;
const round = (n: number) => Math.round(n * 1e6) / 1e6;
const roundCm = (n: number) => Math.round(n * 1000) / 1000;

/** Room kinds RoomPlan knows, for each use; others are "unidentified". */
const USE_LABEL: Readonly<Record<RoomUse, string>> = {
  living: "livingRoom",
  dining: "diningRoom",
  kitchen: "kitchen",
  bedroom: "bedroom",
  children: "bedroom",
  office: "office",
  bathroom: "bathroom",
  toilet: "bathroom",
  hallway: "hallway",
  laundry: "unidentified",
  storage: "unidentified",
  other: "unidentified",
};

/** The use for each RoomPlan room kind; a kind it does not know leaves the use open. */
const LABEL_USE: Readonly<Record<string, RoomUse>> = {
  livingRoom: "living",
  diningRoom: "dining",
  kitchen: "kitchen",
  bedroom: "bedroom",
  office: "office",
  bathroom: "bathroom",
  hallway: "hallway",
};

/**
 * A stable identifier in UUID form for one of our ids, as RoomPlan writes them,
 * so that the same plan handed over twice names its parts the same way.
 */
export function uuidFor(seed: string): string {
  // Four FNV-1a hashes with different offsets make 128 bits.
  const parts = [0x811c9dc5, 0x01000193, 0x050c5d1f, 0x2f6b3c7d].map((offset) => {
    let h = offset >>> 0;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  });
  const hex = parts.join("").toUpperCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** The transform of a block on the plan line a→b, its middle at height `y`. */
function along(a: Point, b: Point, y: number): number[] {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const c = (b.x - a.x) / length;
  const s = (b.y - a.y) / length;
  // Columns: local x along the line, y up, z = x × y (right-handed), then the middle.
  return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, (a.x + b.x) / 2, y, (a.y + b.y) / 2, 1].map(round);
}

/** A point inside a room, for its label: the middle of its rectangle if inside, else a corner's neighbour. */
function inside(room: Room): Point {
  const outline = roomOutline(room);
  const { x, y, width, depth } = room.area;
  const middle = { x: x + width / 2, y: y + depth / 2 };
  if (pointInPolygon(middle, outline)) return middle;
  const [a, b, c] = outline;
  if (a && b && c) {
    const p = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
    if (pointInPolygon(p, outline)) return p;
  }
  return middle;
}

const mostCommon = (values: readonly number[], fallback: number) => {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
};

/**
 * The house's floor plan in openPlan3D's handoff format: every floor as a
 * story, its walls, doors, windows, passages, furniture and rooms. No address,
 * position or device goes into it.
 */
export function houseToOpenPlan(
  house: House,
  options: { readonly language?: string } = {},
): OpenPlan {
  const language = options.language ?? "en";
  const level = new Map(house.building.floors.map((f) => [f.id, f.level]));
  const story = (floorId: string) => level.get(floorId) ?? 0;
  const walls = house.apartment.walls ?? [];
  const byId = new Map(walls.map((w) => [w.id, w]));
  const base = { confidence: { high: {} }, polygonCorners: [], completedEdges: [] };

  const wallBlocks: OpenPlanSurface[] = walls.map((w) => {
    const height = w.height ?? WALL_HEIGHT;
    return {
      ...base,
      identifier: uuidFor(`wall:${w.id}`),
      category: { wall: {} },
      dimensions: [
        round(Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y)),
        height,
        w.thickness ?? WALL_THICKNESS,
      ],
      transform: along(w.start, w.end, height / 2),
      story: story(w.floorId),
      parentIdentifier: null,
    };
  });

  const doors: OpenPlanSurface[] = [];
  const windows: OpenPlanSurface[] = [];
  const openings: OpenPlanSurface[] = [];
  for (const o of house.apartment.openings ?? []) {
    const wall = o.wallId ? byId.get(o.wallId) : undefined;
    if (!wall) continue;
    const width = round(Math.hypot(o.end.x - o.start.x, o.end.y - o.start.y));
    const thickness = wall.thickness ?? WALL_THICKNESS;
    const common = {
      ...base,
      identifier: uuidFor(`${o.kind}:${o.id}`),
      story: story(o.floorId),
      parentIdentifier: uuidFor(`wall:${wall.id}`),
    };
    if (o.kind === "window") {
      const height = o.height ?? WINDOW_HEIGHT;
      const sill = o.sillHeight ?? WINDOW_SILL;
      windows.push({
        ...common,
        category: { window: {} },
        dimensions: [width, height, thickness],
        transform: along(o.start, o.end, sill + height / 2),
        style: "fixed",
        sillHeight: sill,
      });
    } else {
      const height = o.height ?? DOOR_HEIGHT;
      const block = {
        ...common,
        dimensions: [width, height, thickness],
        transform: along(o.start, o.end, height / 2),
      };
      if (o.kind === "door") {
        doors.push({
          ...block,
          category: { door: { isOpen: false } },
          style: "single",
          hingeLeft: (o.hinge ?? "start") === "start",
          // Our "right" opens towards (-dy, dx), openPlan3D's inward side.
          opensInward: o.swing === "right",
        });
      } else openings.push({ ...block, category: { opening: {} } });
    }
  }

  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  const objects: OpenPlanSurface[] = [];
  for (const f of house.apartment.furniture ?? []) {
    const [a, b, , d] = f.footprint;
    const room = rooms.get(f.roomId);
    if (!a || !b || !d || f.footprint.length !== 4 || !room) continue;
    const width = Math.hypot(b.x - a.x, b.y - a.y);
    const depth = Math.hypot(d.x - a.x, d.y - a.y);
    const middle = {
      x: f.footprint.reduce((s, p) => s + p.x, 0) / 4,
      y: f.footprint.reduce((s, p) => s + p.y, 0) / 4,
    };
    const t = along(a, b, f.height / 2);
    t[12] = round(middle.x);
    t[14] = round(middle.y);
    objects.push({
      ...base,
      identifier: uuidFor(`object:${f.id}`),
      category: { [f.category]: {} },
      dimensions: [round(width), f.height, round(depth)],
      transform: t,
      story: story(room.floorId),
      parentIdentifier: null,
    });
  }

  const sections: OpenPlanSection[] = house.apartment.rooms.map((r) => {
    const p = inside(r);
    return {
      label: r.use ? USE_LABEL[r.use] : "unidentified",
      center: [round(p.x), 0, round(p.y)],
      story: story(r.floorId),
      displayName: localize(r.name, language),
    };
  });

  const thicknesses = walls.map((w) => w.thickness ?? WALL_THICKNESS);
  return {
    openplanPrepared: true,
    openplanHandoffVersion: 1,
    version: 2,
    identifier: uuidFor(`house:${localize(house.building.name, "en")}`),
    story: 0,
    walls: wallBlocks,
    doors,
    windows,
    openings,
    objects,
    floors: [],
    sections,
    stories: [...house.building.floors]
      .sort((a, b) => a.level - b.level)
      .map((f) => ({ index: f.level, name: localize(f.name, language) })),
    defaults: {
      ceilingHeight: mostCommon(
        walls.map((w) => w.height ?? WALL_HEIGHT),
        WALL_HEIGHT,
      ),
      interiorWallThickness: Math.min(...thicknesses, WALL_THICKNESS),
      exteriorWallThickness: Math.max(...thicknesses, 0.2),
    },
    planNotes: "From DomusVox",
  };
}

/** A block's middle and direction on the plan, from its transform. */
function placeOf(s: OpenPlanSurface): { middle: Point; dir: Point; y: number } {
  const t = s.transform;
  const n = (i: number) => {
    const v = t[i];
    if (typeof v !== "number" || !Number.isFinite(v))
      throw new OpenPlanError("broken-element", `Element ${s.identifier} has a broken position.`);
    return v;
  };
  if (t.length !== 16)
    throw new OpenPlanError("broken-element", `Element ${s.identifier} has a broken position.`);
  const dx = n(0);
  const dz = n(2);
  const length = Math.hypot(dx, dz) || 1;
  return { middle: { x: n(12), y: n(14) }, dir: { x: dx / length, y: dz / length }, y: n(13) };
}

function size(s: OpenPlanSurface, i: number, fallback: number): number {
  const v = s.dimensions[i];
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;
}

/** Checks that a value looks like a plan openPlan3D wrote. */
export function readOpenPlan(value: unknown): OpenPlan {
  if (typeof value !== "object" || value === null || !Array.isArray((value as OpenPlan).walls))
    throw new OpenPlanError("not-a-plan", "This file is not a floor plan from openPlan3D.");
  const plan = value as OpenPlan;
  if (plan.openplanHandoffVersion !== undefined && plan.openplanHandoffVersion > 1)
    throw new OpenPlanError(
      "newer-version",
      `This plan uses a newer openPlan3D format (${String(plan.openplanHandoffVersion)}).`,
    );
  for (const list of [plan.walls, plan.doors, plan.windows, plan.openings, plan.objects]) {
    for (const s of list ?? []) {
      if (
        typeof s.identifier !== "string" ||
        !Array.isArray(s.dimensions) ||
        !Array.isArray(s.transform)
      )
        throw new OpenPlanError("broken-element", "An element of the plan is broken.");
      placeOf(s);
    }
  }
  return plan;
}

export interface ApplyResult {
  readonly house: House;
  readonly walls: number;
  readonly openings: number;
  readonly rooms: number;
  readonly furniture: number;
}

/**
 * Takes a plan from openPlan3D into the house: on every floor the plan has,
 * its walls, doors, windows, passages and furniture replace ours, and the rooms
 * are found again from the walls. A room that stays where it was keeps its id,
 * name, use and devices; a room the plan names takes that name and kind.
 * Floors the house does not have yet are added.
 */
export function applyOpenPlan(
  house: House,
  input: unknown,
  options: { readonly newName: (n: number) => LocalizedName; readonly language?: string },
): ApplyResult {
  const plan = readOpenPlan(input);
  const language = options.language ?? "en";
  // Floors: the plan's stories, matched to ours by level.
  const levels = new Set<number>(
    [
      ...(plan.walls ?? []),
      ...(plan.doors ?? []),
      ...(plan.windows ?? []),
      ...(plan.openings ?? []),
      ...(plan.objects ?? []),
    ].map((s) => s.story ?? plan.story ?? 0),
  );
  const floors: Floor[] = [...house.building.floors];
  const floorOf = new Map<number, string>();
  for (const level of levels) {
    let floor = floors.find((f) => f.level === level);
    if (!floor) {
      const name = plan.stories?.find((s) => s.index === level)?.name;
      floor = {
        id: `level-${String(level)}`,
        level,
        name: name
          ? { [language]: name }
          : { en: `Level ${String(level)}`, de: `Ebene ${String(level)}` },
      };
      floors.push(floor);
    }
    floorOf.set(level, floor.id);
  }
  const replaced = new Set(floorOf.values());
  const floorFor = (s: { story?: number }) => floorOf.get(s.story ?? plan.story ?? 0) ?? "";

  const walls: Wall[] = [];
  const wallOf = new Map<string, Wall>();
  (plan.walls ?? []).forEach((s, i) => {
    const { middle, dir } = placeOf(s);
    const half = size(s, 0, 0) / 2;
    if (half === 0) return;
    const wall: Wall = {
      id: `op-wall-${String(i + 1)}`,
      floorId: floorFor(s),
      roomIds: [],
      start: { x: roundCm(middle.x - dir.x * half), y: roundCm(middle.y - dir.y * half) },
      end: { x: roundCm(middle.x + dir.x * half), y: roundCm(middle.y + dir.y * half) },
      thickness: size(s, 2, 0.15),
      height: size(s, 1, WALL_HEIGHT),
    };
    walls.push(wall);
    wallOf.set(s.identifier, wall);
  });

  const openings: Opening[] = [];
  const add = (list: readonly OpenPlanSurface[] | undefined, kind: OpeningKind) => {
    for (const s of list ?? []) {
      const wall = s.parentIdentifier ? wallOf.get(s.parentIdentifier) : undefined;
      if (!wall) continue;
      const { middle, dir: own, y } = placeOf(s);
      const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) || 1;
      const dir = {
        x: (wall.end.x - wall.start.x) / length,
        y: (wall.end.y - wall.start.y) / length,
      };
      // Onto the wall's line, running the wall's way; a door turned round turns its hinge too.
      const at = (middle.x - wall.start.x) * dir.x + (middle.y - wall.start.y) * dir.y;
      const half = size(s, 0, 0.9) / 2;
      const reversed = own.x * dir.x + own.y * dir.y < 0;
      const point = (k: number) => ({
        x: roundCm(wall.start.x + dir.x * (at + k)),
        y: roundCm(wall.start.y + dir.y * (at + k)),
      });
      const height = size(s, 1, kind === "window" ? WINDOW_HEIGHT : DOOR_HEIGHT);
      const n = openings.length + 1;
      const opening: Opening = {
        id: `op-${kind}-${String(n)}`,
        floorId: wall.floorId,
        kind,
        wallId: wall.id,
        roomIds: [],
        start: point(-half),
        end: point(half),
        height,
        ...(kind === "window"
          ? {
              sillHeight: roundCm(
                typeof s.sillHeight === "number" ? s.sillHeight : Math.max(0, y - height / 2),
              ),
            }
          : {}),
        ...(kind === "door"
          ? {
              hinge: (s.hingeLeft ?? true) !== reversed ? ("start" as const) : ("end" as const),
              swing: (s.opensInward ?? false) !== reversed ? ("right" as const) : ("left" as const),
            }
          : {}),
      };
      openings.push(opening);
    }
  };
  add(plan.doors, "door");
  add(plan.windows, "window");
  add(plan.openings, "opening");

  let next: House = {
    ...house,
    building: { ...house.building, floors },
    apartment: {
      ...house.apartment,
      walls: [...(house.apartment.walls ?? []).filter((w) => !replaced.has(w.floorId)), ...walls],
      openings: [
        ...(house.apartment.openings ?? []).filter((o) => !replaced.has(o.floorId)),
        ...openings,
      ],
    },
  };
  for (const floorId of replaced) next = roomsFromWalls(next, floorId, options.newName).house;

  // Rooms the plan names: the room around each section's point.
  const named = new Map<string, Room>();
  for (const section of plan.sections ?? []) {
    const floorId = floorFor(section);
    const p = { x: section.center[0] ?? 0, y: section.center[2] ?? 0 };
    const room = next.apartment.rooms.find(
      (r) => r.floorId === floorId && pointInPolygon(p, roomOutline(r)),
    );
    if (!room) continue;
    const use = LABEL_USE[section.label];
    const keepUse = room.use && use && USE_LABEL[room.use] === section.label;
    named.set(room.id, {
      ...room,
      ...(section.displayName?.trim()
        ? localize(room.name, language) === section.displayName.trim()
          ? {}
          : { name: section.displayName.trim() }
        : {}),
      ...(use && !keepUse ? { use } : {}),
    });
  }

  // Furniture in the rooms of the plan's floors.
  const furniture: Furniture[] = [];
  (plan.objects ?? []).forEach((s, i) => {
    const floorId = floorFor(s);
    const { middle, dir } = placeOf(s);
    const room = next.apartment.rooms.find(
      (r) => r.floorId === floorId && pointInPolygon(middle, roomOutline(r)),
    );
    if (!room) return;
    const w = size(s, 0, 0.5) / 2;
    const d = size(s, 2, 0.5) / 2;
    const side = { x: -dir.y, y: dir.x };
    const corner = (a: number, b: number) => ({
      x: roundCm(middle.x + dir.x * a + side.x * b),
      y: roundCm(middle.y + dir.y * a + side.y * b),
    });
    furniture.push({
      id: `op-object-${String(i + 1)}`,
      roomId: room.id,
      category: Object.keys(s.category)[0] ?? "storage",
      footprint: [corner(-w, -d), corner(w, -d), corner(w, d), corner(-w, d)],
      height: size(s, 1, 0.8),
    });
  });
  const keptFurniture = (next.apartment.furniture ?? []).filter((f) => {
    const room = next.apartment.rooms.find((r) => r.id === f.roomId);
    return room && !replaced.has(room.floorId);
  });
  next = {
    ...next,
    apartment: {
      ...next.apartment,
      rooms: next.apartment.rooms.map((r) => named.get(r.id) ?? r),
      furniture: [...keptFurniture, ...furniture],
    },
  };
  return {
    house: next,
    walls: walls.length,
    openings: openings.length,
    rooms: next.apartment.rooms.filter((r) => replaced.has(r.floorId)).length,
    furniture: furniture.length,
  };
}
