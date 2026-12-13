import {
  DOOR_LEAVES,
  MIN_ROOM_CLEAR_AREA,
  buildingFloors,
  isRoofFloor,
  localize,
  openRing,
  pointInPolygon,
  reattachSensors,
  roomArea,
  roomOutline,
  roomsFromWalls,
  roofShapeOf,
  type DoorLeaf,
  type Floor,
  type Furniture,
  type House,
  type LocalizedName,
  type Opening,
  type OpeningKind,
  type Point,
  type Provenance,
  type Room,
  type RoofShape,
  type RoomUse,
  type SolarModule,
  type SlabMaterial,
  type Wall,
  type WallMaterial,
  SLAB_MATERIALS,
  SOLAR_MOUNTINGS,
  WALL_MATERIALS,
  withoutPlot,
} from "@domusvox/core";
import {
  catalogIdForElement,
  categoryForElement,
  elementForCatalogId,
  elementForHostId,
  hostIdForElement,
} from "./elements.ts";
import { OPENPLAN3D_SIZES } from "./catalog-sizes.ts";
import { stairsToHandoff } from "./stairs.ts";

/**
 * Identifiers of the walls of further buildings on the plot (a garage, a shed):
 * they go to openPlan3D beside the house and never come back as house walls.
 */
export const PLOT_PREFIX = "domusvox-plot-";
/** Walls of a further building on the plot: as thick as an outer wall, one storey per level. */
const PLOT_WALL_THICKNESS = 0.24;
const PLOT_STOREY = 2.5;

/**
 * Where openPlan3D runs, unless it is hosted elsewhere (at home, say): our
 * build of it, which opens a plan from the link (#318; app.openplan3d.com
 * shows only its start page for such a link).
 */
export const OPENPLAN3D_APP = "https://motom001.github.io/openPlan3D";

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
  /** Walls: locked against moving in openPlan3D (an outline that was measured). */
  readonly locked?: boolean;
  /** Walls: what it is built of (fork #238, #258), for the Wi-Fi coverage (#469). */
  readonly material?: string;
  /** Objects: tilt in degrees about the width axis at the lower front edge (#262). */
  readonly tilt?: number;
  /** Objects: data openPlan3D keeps for us without reading it, e.g. a solar module's (#262). */
  readonly attributes?: Readonly<Record<string, unknown>>;
  /** Objects: the name someone gave the piece, e.g. "Verteiler Flur" (fork #234). */
  readonly name?: string;
  /** Objects with a drain: height of its outlet above the floor in metres (#753); missing means the usual one. */
  readonly drainHeight?: number;
  /**
   * Objects: the package element it was placed from in openPlan3D, "package:key" or
   * "package:key:variant" (its `hostId`, #200).
   */
  readonly element?: string;
  /** Objects: its optional parts switched on or off, node → shown (#237). */
  readonly parts?: Readonly<Record<string, boolean>>;
  /** Objects: its colour per slot as openPlan3D keeps it, slot → "#rrggbb" (#203). */
  readonly slotColors?: Readonly<Record<string, string>>;
}

/** The key under an object's `attributes` that carries a solar module's data through openPlan3D. */
const SOLAR_ATTRIBUTE = "domusvoxSolar";

/** A solar module's data as we keep it, or nothing if `value` holds none. */
export function solarModuleOf(value: unknown): SolarModule | undefined {
  if (!isRec(value)) return undefined;
  const peak = value.peakPower;
  const mounting = (SOLAR_MOUNTINGS as readonly unknown[]).includes(value.mounting)
    ? (value.mounting as SolarModule["mounting"])
    : undefined;
  const solar: SolarModule = {
    ...(typeof peak === "number" && Number.isFinite(peak) && peak > 0 && peak <= 100000
      ? { peakPower: peak }
      : {}),
    ...(mounting ? { mounting } : {}),
  };
  return Object.keys(solar).length ? solar : undefined;
}

/** A tilt in degrees from 0 (as modelled) to 90, or nothing for none or a value out of range. */
function tiltOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 90
    ? Math.round(value * 10) / 10
    : undefined;
}

/** A piece's tilt and solar module data from an object of the plan. */
/** A piece's colours as option keys of its element, from the colours openPlan3D shows (#203). */
function colourKeys(
  element: string | undefined,
  colours: Readonly<Record<string, string>> | undefined,
  key: ((element: string, slot: string, colour: string) => string | undefined) | undefined,
): Pick<Furniture, "colours"> {
  if (!element || !colours || !key) return {};
  const out: Record<string, string> = {};
  for (const [slot, colour] of Object.entries(colours)) {
    const option = key(element, slot, colour);
    if (option) out[slot] = option;
  }
  return Object.keys(out).length > 0 ? { colours: out } : {};
}

function objectData(
  s: OpenPlanSurface,
): Pick<Furniture, "tilt" | "solar" | "name" | "drainHeight"> {
  const tilt = tiltOf(s.tilt);
  const solar = solarModuleOf(s.attributes?.[SOLAR_ATTRIBUTE]);
  const name = nameOf(s.name);
  const drainHeight = drainOf(s.drainHeight);
  return {
    ...(tilt ? { tilt } : {}),
    ...(solar ? { solar } : {}),
    ...(name ? { name } : {}),
    ...(drainHeight !== undefined ? { drainHeight } : {}),
  };
}

/** A drain height in metres from 0 to 2, or nothing for none or a value out of range (#753). */
function drainOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 2
    ? Math.round(value * 1000) / 1000
    : undefined;
}

/** A piece's name as we keep it: trimmed, at most 80 characters, or nothing. */
function nameOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 80) : undefined;
}

/** What an object carries beside its block: its tilt, a solar module's data and its name. */
function objectExtras(
  tilt: number | undefined,
  solar: SolarModule | undefined,
  name?: string,
  drainHeight?: number,
) {
  return {
    ...(tilt ? { tilt } : {}),
    ...(solar ? { attributes: { [SOLAR_ATTRIBUTE]: solar } } : {}),
    ...(name ? { name } : {}),
    ...(drainHeight !== undefined ? { drainHeight } : {}),
  };
}

/** A room: a point inside it, its kind and its name. */
export interface OpenPlanSection {
  readonly label: string;
  readonly center: readonly number[];
  readonly story?: number;
  readonly displayName?: string;
  /** The walls around the room, when the plan knows them (openPlan3D's projects do). */
  readonly wallIdentifiers?: readonly string[];
  /** True when `center` is a point the plan states lies inside the room, not a guess. */
  readonly inside?: boolean;
  /** The room's floor area as the plan measured it, in square metres. */
  readonly area?: number;
  /** An area without a floor: a chimney, a shaft, a void (openPlan3D's floor opening). */
  readonly opening?: boolean;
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
  readonly stories?: readonly {
    readonly index: number;
    readonly name?: string;
    /** What the slab under the storey is built of (fork #238, #258). */
    readonly slabMaterial?: string;
    /** Height of the storey's floor above the ground outside, in metres. */
    readonly elevation?: number;
  }[];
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
/** Room left around a plan moved over to start at 0,0, in metres. */
const PLAN_MARGIN = 0.5;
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
  laundry: "laundryRoom",
  storage: "closet",
  other: "unidentified",
  // The areas of the plot have no room kind in RoomPlan.
  garden: "unidentified",
  terrace: "unidentified",
  path: "unidentified",
  driveway: "unidentified",
  carport: "unidentified",
  planting: "unidentified",
};

/**
 * The use for each room kind RoomPlan or openPlan3D's room type knows; a kind
 * it does not know (garage, say) leaves the use open.
 */
const LABEL_USE: Readonly<Record<string, RoomUse>> = {
  livingRoom: "living",
  diningRoom: "dining",
  kitchen: "kitchen",
  bedroom: "bedroom",
  office: "office",
  bathroom: "bathroom",
  hallway: "hallway",
  entryway: "hallway",
  laundryRoom: "laundry",
  closet: "storage",
  pantry: "storage",
  /** Not RoomPlan's: a room of a kind DomusVox knows only as "other" (a hobby room, say). */
  otherRoom: "other",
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
 * The floor openPlan3D opens on: the lowest floor of the home that has walls,
 * else the lowest of the home's floors, else the ground floor. A flat on the
 * first floor must not open on the ground floor where only a shed stands.
 */
export function openingStory(house: House): number {
  const own = house.apartment.floorIds;
  const floors = house.building.floors.filter((f) => !own || own.includes(f.id));
  const walled = new Set((house.apartment.walls ?? []).map((w) => w.floorId));
  const levels = (list: typeof floors) => list.map((f) => f.level).sort((a, b) => a - b);
  return levels(floors.filter((f) => walled.has(f.id)))[0] ?? levels(floors)[0] ?? 0;
}

/**
 * The house's floor plan in openPlan3D's handoff format: every floor as a
 * story, its walls, doors, windows, passages, furniture and rooms. No address,
 * position or device goes into it.
 */
export function houseToOpenPlan(
  given: House,
  options: {
    readonly language?: string;
    /** Also the further buildings on the plot (garage, shed), as walls with a room each. */
    readonly plot?: boolean;
  } = {},
): OpenPlan {
  const language = options.language ?? "en";
  // Rooms without walls (the demo house) still show as rooms with walls.
  // The plot round the house is not a storey: openPlan3D shows it later (#786).
  const house = withRoomWalls(withoutPlot(given));
  const level = new Map(house.building.floors.map((f) => [f.id, f.level]));
  const story = (floorId: string) => level.get(floorId) ?? 0;
  const walls = house.apartment.walls ?? [];
  // Homes saved before the fix may hold the same wall id on two floors (an older save of a plan
  // that brought only some floors). Each such wall gets its own identifier, and an opening finds
  // its wall on its own floor, so the editor never sees a window on a wall of another floor.
  const twice = new Set(
    walls.filter((w, i) => walls.findIndex((v) => v.id === w.id) !== i).map((w) => w.id),
  );
  const wallKey = (w: { id: string; floorId: string }) =>
    twice.has(w.id) ? `wall:${w.floorId}:${w.id}` : `wall:${w.id}`;
  const openingsList = house.apartment.openings ?? [];
  const openingTwice = new Set(
    openingsList
      .filter((o, i) => openingsList.findIndex((v) => v.id === o.id) !== i)
      .map((o) => o.id),
  );
  const onFloor = new Map(walls.map((w) => [`${w.floorId}\u0000${w.id}`, w]));
  const base = { confidence: { high: {} }, polygonCorners: [], completedEdges: [] };

  const wallBlocks: OpenPlanSurface[] = walls.map((w) => {
    const height = w.height ?? WALL_HEIGHT;
    return {
      ...base,
      identifier: uuidFor(wallKey(w)),
      category: { wall: {} },
      dimensions: [
        round(Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y)),
        height,
        w.thickness ?? WALL_THICKNESS,
      ],
      transform: along(w.start, w.end, height / 2),
      story: story(w.floorId),
      parentIdentifier: null,
      ...(w.locked ? { locked: true } : {}),
      ...(w.material ? { material: w.material } : {}),
    };
  });

  const doors: OpenPlanSurface[] = [];
  const windows: OpenPlanSurface[] = [];
  const openings: OpenPlanSurface[] = [];
  for (const o of house.apartment.openings ?? []) {
    // Only a wall on the opening's own floor carries it; one elsewhere would make the editor refuse the plan.
    const wall = o.wallId ? onFloor.get(`${o.floorId}\u0000${o.wallId}`) : undefined;
    if (!wall) continue;
    const width = round(Math.hypot(o.end.x - o.start.x, o.end.y - o.start.y));
    const thickness = wall.thickness ?? WALL_THICKNESS;
    const common = {
      ...base,
      identifier: uuidFor(
        openingTwice.has(o.id) ? `${o.kind}:${o.floorId}:${o.id}` : `${o.kind}:${o.id}`,
      ),
      story: story(o.floorId),
      parentIdentifier: uuidFor(wallKey(wall)),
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
          style: o.leaf ?? "single",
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
    // Raised above the floor when it says so (a meter on the wall); else openPlan3D's usual height.
    const t = along(a, b, (f.elevation ?? 0) + f.height / 2);
    const id = catalogIdFor(f, room.use);
    t[12] = round(middle.x);
    t[14] = round(middle.y);
    objects.push({
      ...base,
      identifier: uuidFor(`object:${f.id}`),
      // A piece openPlan3D knows by its own id comes back as itself, e.g. a radiator.
      category: { [id]: {} },
      dimensions: [round(width), f.height, round(depth)],
      transform: t,
      story: story(room.floorId),
      parentIdentifier: null,
      // Which element it is goes along, so it comes back as itself, not as a guess (#796).
      ...(f.element ? { element: hostIdForElement(f.element, f.variant) } : {}),
      ...objectExtras(tiltOf(f.tilt), f.solar, f.name, drainOf(f.drainHeight)),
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

  // Further buildings on the plot, on the ground floor beside the house.
  const ground = house.building.floors.some((f) => f.level === 0)
    ? 0
    : Math.min(0, ...house.building.floors.map((f) => f.level));
  const plotWalls: OpenPlanSurface[] = [];
  for (const building of options.plot ? (house.building.site?.plot ?? []) : []) {
    const ring = openRing(building.outline);
    if (ring.length < 3) continue;
    const height = (building.levels ?? 1) * PLOT_STOREY;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length] ?? a;
      const length = round(Math.hypot(b.x - a.x, b.y - a.y));
      if (length < 0.01) return;
      plotWalls.push({
        ...base,
        identifier: `${PLOT_PREFIX}${building.id}-${String(i + 1)}`,
        category: { wall: {} },
        dimensions: [length, height, PLOT_WALL_THICKNESS],
        transform: along(a, b, height / 2),
        story: ground,
        parentIdentifier: null,
      });
    });
    const middle = {
      x: ring.reduce((sum, p) => sum + p.x, 0) / ring.length,
      y: ring.reduce((sum, p) => sum + p.y, 0) / ring.length,
    };
    sections.push({
      label: "unidentified",
      center: [round(middle.x), 0, round(middle.y)],
      story: ground,
      displayName: building.name,
    });
  }

  const thicknesses = walls.map((w) => w.thickness ?? WALL_THICKNESS);
  return {
    openplanPrepared: true,
    openplanHandoffVersion: 1,
    version: 2,
    identifier: uuidFor(`house:${localize(house.building.name, "en")}`),
    // openPlan3D opens on this floor: the lowest of the home's own floors with walls (#298).
    story: openingStory(house),
    walls: [...wallBlocks, ...plotWalls],
    doors,
    windows,
    openings,
    objects,
    floors: [],
    sections,
    // The stairs between the floors (#772), so an upper floor shows its way down.
    ...(house.building.stairs?.length ? { stairs: stairsToHandoff(house) } : {}),
    stories: [...house.building.floors]
      .sort((a, b) => a.level - b.level)
      .map((f) => ({
        index: f.level,
        name: localize(f.name, language),
        ...(f.slabMaterial ? { slabMaterial: f.slabMaterial } : {}),
        // Where the storey lies above the ground (a raised ground floor, a basement half out of it).
        ...(f.elevation === undefined ? {} : { elevation: f.elevation }),
      })),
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

/**
 * Room names that only count rooms: openPlan3D's "unidentified" and "Room 4", say. A plain
 * "Zimmer" is a real name: the spare room of a flat, called so on every German plan.
 */
const PLACEHOLDER = /^(?:(?:unidentified|unknown|room|raum)? ?\d*|zimmer ?\d+)$/i;

/** RoomPlan's room kind for a name people give a room, in English or German. */
const NAME_LABEL: readonly (readonly [RegExp, string])[] = [
  // Before the kitchen: a "Waschküche" is a laundry.
  [/wasch|laundry|utility|hauswirtschaft|\bhwr\b/i, "laundryRoom"],
  [
    /abstell|vorr(a|ä|ae)t|speis|lager|kammer|garderobe|storage|store ?room|pantry|closet|cloakroom/i,
    "closet",
  ],
  [/wohn|living|lounge|stube/i, "livingRoom"],
  [/ess(zimmer|raum)|dining/i, "diningRoom"],
  [/k(ü|ue)che|kitchen/i, "kitchen"],
  // A plain "Zimmer" (a spare room of a flat) is slept in as a rule.
  [/schlaf|bed|kinder|g(ä|ae)ste(zimmer)?$|guest|^zimmer$/i, "bedroom"],
  [/arbeit|b(ü|ue)ro|office|study/i, "office"],
  [/bad|bath|wc|toilet|dusche|shower/i, "bathroom"],
  [/flur|diele|gang|hall|corridor|eingang|entr(y|ance)|vorkeller/i, "hallway"],
  // Rooms DomusVox knows only as "other": still a room, with its checks.
  [
    /hobby|werk(statt|raum)|technik|heiz(ungs)?raum|keller|balkon|balcony|terrass|loggia|sauna|plant room|garage/i,
    "otherRoom",
  ],
];

function labelFor(name: string): string {
  if (LABEL_USE[name]) return name;
  return NAME_LABEL.find(([pattern]) => pattern.test(name))?.[1] ?? "unidentified";
}

/** A name worth keeping: not empty and not a placeholder. */
const realName = (name: unknown): string =>
  typeof name === "string" && !PLACEHOLDER.test(name.trim()) ? name.trim() : "";

/** A door's way of opening from openPlan3D's door type; nothing for a plain single leaf. */
function leafOf(type: unknown): { leaf?: DoorLeaf } {
  const leaf = (DOOR_LEAVES as readonly unknown[]).includes(type) ? (type as DoorLeaf) : undefined;
  return leaf && leaf !== "single" ? { leaf } : {};
}

/** Our furniture category for one of openPlan3D's catalogue ids ("bed_queen", "fridge"). */
export function categoryFor(id: string): string {
  // An element of ours names it best: "sym_outlet" is a socket, not a "sym".
  const element = elementForCatalogId(id);
  if (element)
    return (element.split(":")[1] ?? "").replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
  // Gates and garage doors can carry a contact sensor; "metal_gate" is a gate, not "metal".
  if (/(^|_)gate(_|$)/.test(id)) return "gate";
  // "security_camera" is a camera a device can sit on, not "security".
  if (/(^|_)camera(_|$)/.test(id)) return "camera";
  // Beds and sinks of every size are a bed and a sink to our checks; the drawing size tells them apart.
  const family = /^(bed|sink)_/.exec(id)?.[1];
  if (family) return family;
  // The whole id, so it finds its way back: "dining_chair" and "dining_table" stay two things (#796).
  const known: Readonly<Record<string, string>> = { fridge: "refrigerator", tv: "television" };
  const category = known[id] ?? id.replace(/[_-]([a-z0-9])/g, (_, c: string) => c.toUpperCase());
  return /^[a-z][A-Za-z0-9]*$/.test(category) ? category : "storage";
}

/**
 * Categories DomusVox once kept as the first word of openPlan3D's id ("dining" for a dining
 * table and its chairs), RoomPlan's own words and our words for openPlan3D's pieces: the
 * piece openPlan3D shows for them. The width (m) tells a chair from a table.
 */
const CATALOG_FOR_CATEGORY: Readonly<Record<string, (width: number, use?: string) => string>> = {
  refrigerator: () => "fridge",
  washerDryer: () => "washer_dryer",
  sink: (_, use) => (use === "kitchen" ? "sink_k" : "sink_b"),
  bed: (width) => (width > 1.4 ? "bed_queen" : "bed_twin"),
  plant: () => "potted_plant",
  dining: (width) => (width < 0.8 ? "dining_chair" : "dining_table"),
  patio: (width) => (width < 0.8 ? "patio_chair" : "patio_table"),
  coffee: () => "coffee_table",
  side: () => "side_table",
  floor: () => "floor_plant",
  potted: () => "potted_plant",
  office: () => "office_chair",
  bar: () => "bar_stool",
  tv: () => "tv_stand",
};

/**
 * openPlan3D's catalogue id for a piece, so it arrives as itself and not as an unknown
 * block (#796): the element's own piece, its category in openPlan3D's spelling, or a
 * piece the category stands for; otherwise the category as it is.
 */
export function catalogIdFor(
  f: Pick<Furniture, "category" | "element" | "footprint" | "catalogId">,
  use?: string,
): string {
  // The piece it came from openPlan3D as, while it is still that element: nothing to guess.
  if (
    f.catalogId &&
    inOpenPlanCatalog(f.catalogId) &&
    (f.element === undefined || [f.element, undefined].includes(elementForCatalogId(f.catalogId)))
  )
    return f.catalogId;
  const viaElement = catalogIdForElement(f.element);
  if (viaElement) return viaElement;
  const snake = f.category.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
  if (Object.hasOwn(OPENPLAN3D_SIZES, snake)) return snake;
  const [a, b] = f.footprint;
  const width = a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  const pick = Object.hasOwn(CATALOG_FOR_CATEGORY, f.category)
    ? CATALOG_FOR_CATEGORY[f.category]
    : undefined;
  return pick ? pick(width, use) : f.category;
}

/** Whether openPlan3D knows a catalogue id as one of its own pieces. */
export const inOpenPlanCatalog = (id: string): boolean => Object.hasOwn(OPENPLAN3D_SIZES, id);

type Rec = Readonly<Record<string, unknown>>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec) : []);
const num = (v: unknown, fallback = 0): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const pt = (v: unknown, scale: number): Point =>
  isRec(v) ? { x: num(v.x) * scale, y: num(v.y) * scale } : { x: Number.NaN, y: Number.NaN };

const wallMaterial = (v: unknown): WallMaterial | undefined => WALL_MATERIALS.find((m) => m === v);
const slabMaterial = (v: unknown): SlabMaterial | undefined => SLAB_MATERIALS.find((m) => m === v);

/** One floor's elements in plan terms, as openPlan3D's projects keep them. */
interface NativeFloor {
  readonly level: number;
  readonly name: string;
  readonly slabMaterial?: SlabMaterial | undefined;
  /** Metres above the ground outside, when the editor says. */
  readonly elevation?: number | undefined;
  readonly walls: readonly {
    id: string;
    start: Point;
    end: Point;
    height: number;
    thickness: number;
    locked?: boolean;
    material?: WallMaterial | undefined;
  }[];
  readonly openings: readonly {
    id: string;
    wallId: string;
    kind: "door" | "window" | "opening";
    position: number;
    width: number;
    height: number;
    sill?: number;
    hingeLeft?: boolean;
    opensInward?: boolean;
    /** Doors: how it opens, openPlan3D's door type (#796). */
    leaf?: DoorLeaf;
  }[];
  readonly rooms: readonly {
    name: string;
    wallIds: readonly string[];
    center?: Point;
    /** Floor area in square metres, as the plan measured it. */
    area?: number;
    /** No floor: a chimney, a shaft, a void. */
    opening?: boolean;
  }[];
  readonly furniture: readonly {
    id: string;
    category: string;
    center: Point;
    angle: number;
    width: number;
    depth: number;
    height: number;
    tilt?: number | undefined;
    solar?: SolarModule | undefined;
    name?: string | undefined;
    /** Height of its drain above the floor in metres (#753). */
    drainHeight?: number | undefined;
    /** The package element it was placed from, as openPlan3D's `hostId` (#200). */
    element?: string | undefined;
    parts?: Record<string, boolean> | undefined;
    slotColors?: Record<string, string> | undefined;
  }[];
}

/**
 * The element a piece placed from our objects is, as "package:key" or "package:key:variant":
 * its `hostId`, with the look its model shows when that was changed in openPlan3D (#203).
 */
function hostedElement(hostId: unknown, look: string | undefined): string | undefined {
  const hosted = elementForHostId(hostId);
  if (!hosted) return undefined;
  const variant = look && /^[a-z][a-z0-9_]{0,39}$/.test(look) ? look : hosted.variant;
  return variant ? `${hosted.element}:${variant}` : hosted.element;
}

/** A record of well-formed names (lower case) to values `ok` accepts; none → undefined. */
function choices<T>(value: unknown, ok: (v: unknown) => v is T): Record<string, T> | undefined {
  if (!isRec(value)) return undefined;
  const out = Object.fromEntries(
    Object.entries(value).filter(([k, v]) => /^[a-z][a-z0-9_]{0,39}$/.test(k) && ok(v)),
  ) as Record<string, T>;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The handoff format for floors read from one of openPlan3D's own formats. */
function fromNative(floors: readonly NativeFloor[]): OpenPlan {
  const base = { confidence: { high: {} }, polygonCorners: [], completedEdges: [] };
  const walls: OpenPlanSurface[] = [];
  const doors: OpenPlanSurface[] = [];
  const windows: OpenPlanSurface[] = [];
  const openings: OpenPlanSurface[] = [];
  const objects: OpenPlanSurface[] = [];
  const sections: OpenPlanSection[] = [];
  for (const floor of floors) {
    const story = floor.level;
    const byId = new Map(floor.walls.map((w) => [w.id, w]));
    for (const w of floor.walls) {
      walls.push({
        ...base,
        identifier: w.id,
        category: { wall: {} },
        dimensions: [
          round(Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y)),
          round(w.height),
          round(w.thickness),
        ],
        transform: along(w.start, w.end, w.height / 2),
        story,
        parentIdentifier: null,
        ...(w.locked ? { locked: true } : {}),
        ...(w.material ? { material: w.material } : {}),
      });
    }
    for (const o of floor.openings) {
      const wall = byId.get(o.wallId);
      if (!wall) continue;
      // `position` is where the opening's middle sits, as a share of the wall's length.
      const at = (k: number) => ({
        x: wall.start.x + (wall.end.x - wall.start.x) * k,
        y: wall.start.y + (wall.end.y - wall.start.y) * k,
      });
      const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) || 1;
      const half = o.width / 2 / length;
      const a = at(o.position - half);
      const b = at(o.position + half);
      const bottom = o.kind === "window" ? (o.sill ?? WINDOW_SILL) : 0;
      const block = {
        ...base,
        identifier: o.id,
        dimensions: [round(o.width), round(o.height), round(wall.thickness)],
        transform: along(a, b, bottom + o.height / 2),
        story,
        parentIdentifier: wall.id,
      };
      if (o.kind === "window")
        windows.push({
          ...block,
          category: { window: {} },
          style: "fixed",
          sillHeight: round(bottom),
        });
      else if (o.kind === "opening") openings.push({ ...block, category: { opening: {} } });
      else
        doors.push({
          ...block,
          category: { door: { isOpen: false } },
          style: o.leaf ?? "single",
          ...(o.hingeLeft === undefined ? {} : { hingeLeft: o.hingeLeft }),
          ...(o.opensInward === undefined ? {} : { opensInward: o.opensInward }),
        });
    }
    for (const r of floor.rooms) {
      // A point inside, for plans whose walls do not tell: the middle of its walls.
      const around = r.wallIds.flatMap((id) => {
        const w = byId.get(id);
        return w ? [w.start, w.end] : [];
      });
      const center =
        r.center ??
        (around.length
          ? {
              x: around.reduce((s, p) => s + p.x, 0) / around.length,
              y: around.reduce((s, p) => s + p.y, 0) / around.length,
            }
          : undefined);
      if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y)) continue;
      const name = realName(r.name);
      sections.push({
        label: name ? labelFor(name) : "unidentified",
        center: [round(center.x), 0, round(center.y)],
        story,
        ...(name ? { displayName: name } : {}),
        wallIdentifiers: r.wallIds,
        ...(r.center ? { inside: true } : {}),
        ...(r.area === undefined ? {} : { area: r.area }),
        ...(r.opening ? { opening: true } : {}),
      });
    }
    for (const f of floor.furniture) {
      const dir = { x: Math.cos(f.angle), y: Math.sin(f.angle) };
      const t = along(
        { x: f.center.x - dir.x, y: f.center.y - dir.y },
        { x: f.center.x + dir.x, y: f.center.y + dir.y },
        f.height / 2,
      );
      objects.push({
        ...base,
        identifier: f.id,
        category: { [f.category]: {} },
        dimensions: [round(f.width), round(f.height), round(f.depth)],
        transform: t,
        story,
        parentIdentifier: null,
        ...objectExtras(f.tilt, f.solar, f.name, f.drainHeight),
        ...(f.element ? { element: f.element } : {}),
        ...(f.parts ? { parts: f.parts } : {}),
        ...(f.slotColors ? { slotColors: f.slotColors } : {}),
      });
    }
  }
  return {
    openplanPrepared: true,
    openplanHandoffVersion: 1,
    version: 2,
    walls,
    doors,
    windows,
    openings,
    objects,
    floors: [],
    sections,
    stories: floors.map((f) => ({
      index: f.level,
      ...(f.name ? { name: f.name } : {}),
      ...(f.slabMaterial ? { slabMaterial: f.slabMaterial } : {}),
      ...(f.elevation === undefined ? {} : { elevation: round(f.elevation) }),
    })),
  };
}

/** openPlan3D's plan (plan.json in its project ZIP): metres, levels by index. */
function fromPlanFile(plan: Rec): OpenPlan {
  const levels = list(plan.levels);
  const indexOf = (v: unknown) => {
    const level = levels.find((l) => l.id === v);
    return level ? num(level.index) : num(v);
  };
  const used = new Set<number>([
    ...levels.map((l) => num(l.index)),
    ...list(plan.walls).map((w) => indexOf(w.level)),
  ]);
  const on = (items: Rec[], level: number) => items.filter((i) => indexOf(i.level) === level);
  const walls = list(plan.walls);
  const levelOfWall = new Map(walls.map((w) => [str(w.id), indexOf(w.level)]));
  return fromNative(
    [...used]
      .sort((a, b) => a - b)
      .map((level) => ({
        level,
        name: str(levels.find((l) => num(l.index) === level)?.name),
        walls: on(walls, level).map((w) => ({
          id: str(w.id),
          start: pt(w.start, 1),
          end: pt(w.end, 1),
          height: num(w.height, WALL_HEIGHT),
          thickness: num(w.thickness, WALL_THICKNESS),
          ...(w.locked === true ? { locked: true } : {}),
          material: wallMaterial(w.material),
        })),
        openings: list(plan.openings)
          .filter((o) => levelOfWall.get(str(o.wallID)) === level)
          .map((o) => ({
            id: str(o.id),
            wallId: str(o.wallID),
            kind: o.kind === "window" ? "window" : o.kind === "opening" ? "opening" : "door",
            position: num(o.position, 0.5),
            width: num(o.width, 0.9),
            height: num(o.height, o.kind === "window" ? WINDOW_HEIGHT : DOOR_HEIGHT),
            ...(typeof o.sillHeight === "number" ? { sill: o.sillHeight } : {}),
            ...(typeof o.hingeLeft === "boolean" ? { hingeLeft: o.hingeLeft } : {}),
            ...(typeof o.opensInward === "boolean" ? { opensInward: o.opensInward } : {}),
            ...leafOf(o.type),
          })),
        rooms: on(list(plan.rooms), level).map((r) => ({
          name: str(r.name),
          wallIds: Array.isArray(r.boundaryWallIDs) ? r.boundaryWallIDs.map(str) : [],
          ...(isRec(r.center) ? { center: pt(r.center, 1) } : {}),
        })),
        furniture: on(list(plan.furniture), level).map((f) => ({
          id: str(f.id),
          category: str(f.category),
          center: pt(f.center, 1),
          angle: num(f.angle),
          width: num(f.width, 0.5),
          depth: num(f.depth, 0.5),
          height: num(f.height, 0.8),
        })),
      })),
  );
}

/** openPlan3D's web project (its JSON export, web.json in its ZIP): centimetres, floors. */
function fromWebProject(project: Rec): OpenPlan {
  const cm = 0.01;
  // Only the house: other buildings on the plot (fork #203) are the first building's neighbours.
  const buildings = list(project.buildings).map((b) => str(b.id));
  const house = buildings[0];
  // The plot's own floor (garden walls, paths, trees; fork #204) belongs to no building.
  const site = isRec(project.site) ? str(project.site.id) : "";
  const ofHouse = (floor: Rec) =>
    (site === "" || floor.buildingId !== site) &&
    (house === undefined ||
      !buildings.includes(str(floor.buildingId)) ||
      floor.buildingId === house);
  // What openPlan3D kept for each object beside its project (#262).
  const kept =
    isRec(project.interchange) && isRec(project.interchange.attributes)
      ? project.interchange.attributes
      : {};
  // The look each of its own models shows (#203): openPlan3D keeps it on the custom model.
  const looks = new Map(
    list(project.customModels).flatMap((m) =>
      isRec(m.variant) && typeof m.variant.key === "string"
        ? [[str(m.id), m.variant.key] as const]
        : [],
    ),
  );
  return fromNative(
    list(project.floors)
      .filter(ofHouse)
      .map((floor) => ({
        level: num(floor.level),
        name: str(floor.name),
        slabMaterial: slabMaterial(floor.slabMaterial),
        elevation:
          typeof floor.elevation === "number" && Number.isFinite(floor.elevation)
            ? floor.elevation * cm
            : undefined,
        walls: list(floor.walls).map((w) => ({
          id: str(w.id),
          start: pt(w.start, cm),
          end: pt(w.end, cm),
          height: num(w.height, WALL_HEIGHT / cm) * cm,
          thickness: num(w.thickness, WALL_THICKNESS / cm) * cm,
          ...(w.locked === true ? { locked: true } : {}),
          material: wallMaterial(w.material),
        })),
        openings: [
          ...list(floor.doors).map((d) => ({
            id: str(d.id),
            wallId: str(d.wallId),
            kind: d.type === "opening" ? ("opening" as const) : ("door" as const),
            position: num(d.position, 0.5),
            width: num(d.width, 90) * cm,
            height: num(d.height, DOOR_HEIGHT / cm) * cm,
            // Hinged on the right seen from the wall's start is our hinge at its start.
            hingeLeft: d.swingDirection !== "left",
            opensInward: d.flipSide !== true,
            ...leafOf(d.type),
          })),
          ...list(floor.windows).map((w) => ({
            id: str(w.id),
            wallId: str(w.wallId),
            kind: "window" as const,
            position: num(w.position, 0.5),
            width: num(w.width, 100) * cm,
            height: num(w.height, WINDOW_HEIGHT / cm) * cm,
            sill: num(w.sillHeight, WINDOW_SILL / cm) * cm,
          })),
        ],
        // A room drawn around a further building of the plot (its walls are ours,
        // PLOT_PREFIX) is that building, not a room of the house.
        rooms: list(floor.rooms)
          .filter(
            (r) => !(Array.isArray(r.walls) && r.walls.some((w) => str(w).startsWith(PLOT_PREFIX))),
          )
          .map((r) => ({
            name: str(r.name),
            wallIds: Array.isArray(r.walls) ? r.walls.map(str) : [],
            // A point inside, as openPlan3D tells it beside the project (withEditorExtras).
            ...(isRec(r.inside) ? { center: pt(r.inside, cm) } : {}),
            ...(typeof r.area === "number" && Number.isFinite(r.area) && r.area > 0
              ? { area: r.area }
              : {}),
            ...(r.floorOpening === true ? { opening: true } : {}),
          })),
        furniture: list(floor.furniture).map((f) => {
          // The size openPlan3D tells beside the project, or the item's own, scaled.
          const told = isRec(f.size) ? f.size : undefined;
          const scale = isRec(f.scale) ? f.scale : {};
          const sized = (
            key: "width" | "depth" | "height",
            axis: "x" | "y" | "z",
            fallback: number,
          ) =>
            told
              ? num(told[key], fallback)
              : num(f[key], catalogSize(str(f.catalogId), key) ?? fallback) *
                Math.abs(num(scale[axis], 1));
          return {
            id: str(f.id),
            category: str(f.catalogId),
            center: pt(f.position, cm),
            angle: (num(f.rotation) * Math.PI) / 180,
            width: sized("width", "x", 50) * cm,
            depth: sized("depth", "y", 50) * cm,
            height: sized("height", "z", 80) * cm,
            tilt: tiltOf(f.tilt),
            solar: solarModuleOf(
              isRec(kept[str(f.id)]) ? (kept[str(f.id)] as Rec)[SOLAR_ATTRIBUTE] : undefined,
            ),
            name: nameOf(f.name),
            // openPlan3D keeps the drain height in cm (#753).
            drainHeight: drainOf(
              typeof f.drainHeight === "number" ? f.drainHeight * cm : undefined,
            ),
            // Placed from DomusVox's own objects (#200): which package element it is.
            element: hostedElement(f.hostId, looks.get(str(f.customModelId))),
            parts: choices(f.parts, (v): v is boolean => typeof v === "boolean"),
            slotColors: choices(
              f.slotColors,
              (v): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/.test(v),
            ),
          };
        }),
      })),
  );
}

/**
 * What openPlan3D sends beside its project when embedded (its `rooms` and
 * `furniture`): each room's outline and a point inside it, and each piece's
 * real size, all in cm.
 */
export interface EditorExtras {
  readonly rooms?: readonly {
    readonly id: string;
    /** The floor of openPlan3D's project it is on. */
    readonly floorId?: string;
    readonly inside: { x: number; y: number };
  }[];
  readonly furniture?: readonly {
    readonly id: string;
    readonly width: number;
    readonly depth: number;
    readonly height: number;
  }[];
}

/**
 * A copy of openPlan3D's project with what it told beside it put in, for
 * reading: rooms get the point inside them, furniture its real size. The
 * project itself, kept to hand back to openPlan3D, stays as it was.
 */
export function withEditorExtras(project: unknown, extras: EditorExtras): unknown {
  if (!isRec(project)) return project;
  const inside = new Map((extras.rooms ?? []).map((r) => [r.id, r.inside]));
  const sizes = new Map((extras.furniture ?? []).map((f) => [f.id, f]));
  if (inside.size === 0 && sizes.size === 0) return project;
  return {
    ...project,
    floors: list(project.floors).map((floor) => ({
      ...floor,
      rooms: list(floor.rooms).map((r) => {
        const point = inside.get(str(r.id));
        return point ? { ...r, inside: point } : r;
      }),
      furniture: list(floor.furniture).map((f) => {
        const size = sizes.get(str(f.id));
        return size
          ? { ...f, size: { width: size.width, depth: size.depth, height: size.height } }
          : f;
      }),
    })),
  };
}

/** A piece's size in openPlan3D's catalogue, in cm. */
function catalogSize(catalogId: string, key: "width" | "depth" | "height"): number | undefined {
  const size = Object.hasOwn(OPENPLAN3D_SIZES, catalogId) ? OPENPLAN3D_SIZES[catalogId] : undefined;
  return size?.[key === "width" ? 0 : key === "depth" ? 1 : 2];
}

/** Distance from a point to a segment, in the units of both. */
function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** The house among the buildings of openPlan3D's project, when DomusVox names it. */
export const HOUSE_BUILDING = "domusvox-house";
/** The plot in openPlan3D's project. */
export const SITE_ID = "domusvox-site";

/**
 * The whole plot in openPlan3D's own project (fork #203): the house as the
 * first building, every further building of the plot (garage, shed) as a
 * building of its own beside it, shown grey and locked, and the parcel as the
 * plot boundary. `plan` is the plan as handed over, already laid straight: its
 * walls named with PLOT_PREFIX are the further buildings. `boundary` is the
 * parcel in metres on that plan, `language` the one the names are shown in. Buildings someone added in openPlan3D stay.
 * What DomusVox put there before is replaced, so this can run on every load.
 */
export function withPlot(
  project: unknown,
  house: House,
  plan: OpenPlan,
  options: {
    readonly boundary?: readonly (readonly [number, number])[] | undefined;
    readonly language?: string;
    /** The roof to put on the house's top floor, unless the editor has one there already. */
    readonly roof?: Rec | undefined;
    /** An aerial photo of the plot to lay under the plot's own level (#552). */
    readonly aerial?: PlotPhoto | undefined;
  } = {},
): unknown {
  const { boundary, language = "en", roof, aerial } = options;
  if (!isRec(project) || !Array.isArray(project.floors)) return project;
  const cm = (m: number) => Math.round(m * 1000) / 10;
  const ours = (id: unknown) => typeof id === "string" && id.startsWith(PLOT_PREFIX);
  const before = list(project.buildings);
  const houseId = str(before[0]?.id) || HOUSE_BUILDING;
  const added = before.filter((b) => !ours(b.id) && str(b.id) !== houseId);
  const addedIds = new Set(added.map((b) => str(b.id)));
  // The plot's own floor (fork #204) stays as the editor keeps it.
  const siteId = isRec(project.site) ? str(project.site.id) : "";
  const onSite = (f: Rec) => siteId !== "" && f.buildingId === siteId;
  const keptSiteFloors = list(project.floors).filter(onSite);
  const houseFloors = withRoof(
    list(project.floors)
      .filter((f) => !ours(f.buildingId) && !onSite(f))
      .map((f): Rec => ({
        ...f,
        walls: list(f.walls).filter((w) => !ours(w.id)),
        ...(addedIds.has(str(f.buildingId)) ? {} : { buildingId: houseId }),
      })),
    roof,
    addedIds,
  );

  const plotWalls = (plan.walls ?? []).filter((s) => ours(s.identifier));
  const buildings: Rec[] = [];
  const plotFloors: Rec[] = [];
  for (const building of house.building.site?.plot ?? []) {
    const id = `${PLOT_PREFIX}${building.id}`;
    // Unlocked in the editor and changed there (fork #204): the person's version stays.
    const unlocked = before.find((b) => b.id === id && b.locked === false);
    if (unlocked) {
      buildings.push(unlocked);
      plotFloors.push(...list(project.floors).filter((f) => f.buildingId === id));
      continue;
    }
    const mine = plotWalls.filter(
      (s) => /^\d+$/.test(s.identifier.slice(id.length + 1)) && s.identifier.startsWith(`${id}-`),
    );
    if (mine.length === 0) continue;
    buildings.push({ id, name: building.name, ifcClass: "IfcBuilding", locked: true });
    const levels = Math.max(1, Math.round(building.levels ?? 1));
    for (let level = 0; level < levels; level++) {
      plotFloors.push({
        id: `${id}-level-${String(level)}`,
        name: levels === 1 ? building.name : `${building.name} ${String(level + 1)}`,
        level,
        elevation: cm(level * PLOT_STOREY),
        wallHeight: cm(PLOT_STOREY),
        buildingId: id,
        walls: mine.map((s) => {
          const { middle, dir } = placeOf(s);
          const half = size(s, 0, 0) / 2;
          return {
            id: `${s.identifier}-${String(level)}`,
            start: { x: cm(middle.x - dir.x * half), y: cm(middle.y - dir.y * half) },
            end: { x: cm(middle.x + dir.x * half), y: cm(middle.y + dir.y * half) },
            thickness: cm(size(s, 2, PLOT_WALL_THICKNESS)),
            height: cm(PLOT_STOREY),
            color: "#cccccc",
          };
        }),
        rooms: [],
        doors: [],
        windows: [],
        furniture: [],
        stairs: [],
        columns: [],
        guides: [],
        measurements: [],
        annotations: [],
        textAnnotations: [],
        groups: [],
      });
    }
  }

  const without = (value: Rec, keys: readonly string[]): Rec =>
    Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
  const oldSite = project.site;
  const rest = without(project, ["buildings", "activeBuildingId", "site"]);
  // The parcel from the official map is a start: a boundary drawn in the editor stays,
  // except the plain rectangle openPlan3D puts around everything by itself.
  const drawnBoundary =
    isRec(oldSite) &&
    list(oldSite.boundary).length >= 3 &&
    !(boundary && boundary.length >= 3 && isPlainRectangle(list(oldSite.boundary)));
  const placedSite =
    boundary && boundary.length >= 3 && !drawnBoundary
      ? {
          ...(isRec(oldSite) ? oldSite : {}),
          id: (isRec(oldSite) && str(oldSite.id)) || SITE_ID,
          boundary: boundary.map(([x, y]) => ({ x: cm(x), y: cm(y) })),
        }
      : oldSite;
  // Where the plot lies, for the sun by place and time (fork #205); about a kilometre is enough.
  const geo = house.building.site?.location;
  const round = (n: number) => Math.round(n * 100) / 100;
  const site =
    isRec(placedSite) && geo
      ? { ...placedSite, location: { lat: round(geo.lat), lon: round(geo.lon) } }
      : placedSite;
  // The aerial photo under the plot's own level (#552), made for it if need be.
  // A picture the person moved, changed or removed in the editor stays theirs.
  const siteFloors = aerial
    ? withPhoto(keptSiteFloors, aerial, (isRec(site) && str(site.id)) || SITE_ID)
    : keptSiteFloors;
  const siteWithFloor =
    siteFloors.length > keptSiteFloors.length && !isRec(site)
      ? { id: SITE_ID, boundary: [] }
      : site;
  const floors = [...houseFloors, ...plotFloors, ...siteFloors];
  const wasActive = str(project.activeFloorId);
  const active = floors.some((f) => f.id === wasActive && !ours(f.buildingId))
    ? wasActive
    : str(houseFloors[0]?.id);
  if (buildings.length === 0 && added.length === 0 && siteFloors.length === 0) {
    return {
      ...rest,
      floors: [...houseFloors.map((f) => without(f, ["buildingId"])), ...siteFloors],
      activeFloorId: active,
      ...(site === undefined ? {} : { site }),
    };
  }
  const activeFloor = floors.find((f) => f.id === active);
  return {
    ...rest,
    buildings: [
      {
        ...(before[0] ?? {}),
        id: houseId,
        name: localize(house.building.name, language),
        ifcClass: "IfcBuilding",
      },
      ...added,
      ...buildings,
    ],
    floors,
    activeFloorId: active,
    activeBuildingId: str(activeFloor?.buildingId) || houseId,
    ...(siteWithFloor === undefined ? {} : { site: siteWithFloor }),
  };
}

/**
 * An aerial photo of the plot for openPlan3D (#552): the picture, its middle
 * on the plan in metres, metres per pixel, its turn in degrees, and the name
 * of the plot's level if one has to be made for it.
 */
export interface PlotPhoto {
  readonly href: string;
  readonly centre: readonly [number, number];
  readonly metresPerPixel: number;
  readonly rotation: number;
  readonly siteName: string;
}

/** Marks the background picture DomusVox put there, to know it again. */
const PHOTO_MARK = "domusvox-aerial";

/**
 * The plot's level with the aerial photo as its background picture (#552),
 * made when the editor has none yet. A level with a picture of the person's own
 * keeps it; ours is renewed, so a new photo or a turned plan comes through.
 */
function withPhoto(siteFloors: readonly Rec[], photo: PlotPhoto, siteId: string): Rec[] {
  const cm = (m: number) => Math.round(m * 1000) / 10;
  const background = {
    dataUrl: photo.href,
    position: { x: cm(photo.centre[0]), y: cm(photo.centre[1]) },
    scale: Math.round(photo.metresPerPixel * 100 * 10000) / 10000,
    opacity: 0.7,
    rotation: Math.round(photo.rotation * 100) / 100,
    locked: true,
    source: PHOTO_MARK,
  };
  const [first, ...rest] = siteFloors;
  if (!first) {
    return [
      {
        id: `${siteId}-level`,
        name: photo.siteName,
        level: 0,
        buildingId: siteId,
        walls: [],
        rooms: [],
        doors: [],
        windows: [],
        furniture: [],
        stairs: [],
        columns: [],
        guides: [],
        measurements: [],
        annotations: [],
        textAnnotations: [],
        groups: [],
        backgroundImage: background,
        [PHOTO_MARK]: true,
      },
    ];
  }
  const own = isRec(first.backgroundImage) && first.backgroundImage.source !== PHOTO_MARK;
  // Removed in the editor on purpose: a level once given the photo remembers that.
  const removed = first[PHOTO_MARK] === true && !isRec(first.backgroundImage);
  if (own || removed) return [...siteFloors];
  return [{ ...first, backgroundImage: background, [PHOTO_MARK]: true }, ...rest];
}

/** Our roof shapes (OpenStreetMap names) as openPlan3D calls them (fork #230). */
const EDITOR_ROOF: Readonly<Record<RoofShape, string>> = {
  gabled: "gable",
  hipped: "hip",
  "half-hipped": "halfHip",
  flat: "flat",
  skillion: "shed",
  mansard: "mansard",
  pyramidal: "pyramid",
};
/** A pitch to start from where nobody knows it, in degrees (lower and upper part). */
const USUAL_PITCH: Readonly<Record<RoofShape, readonly [number, number?]>> = {
  gabled: [40],
  hipped: [35],
  "half-hipped": [40],
  flat: [0],
  skillion: [15],
  mansard: [70, 25],
  pyramidal: [35],
};
/** Overhang where nobody knows it, in metres; openPlan3D's own default. */
const USUAL_OVERHANG = 0.4;

/**
 * The roof of the house as openPlan3D keeps it on a floor (fork #230): shape,
 * pitch in degrees, overhang in centimetres, colour, and where the values come
 * from (D59), which openPlan3D keeps untouched. Undefined without a known shape.
 */
export function editorRoof(house: House): Rec | undefined {
  const site = house.building.site;
  const shape = roofShapeOf(site?.roof);
  if (!site || !shape) return undefined;
  const [pitch, upper] = USUAL_PITCH[shape];
  return {
    shape: EDITOR_ROOF[shape],
    pitch: site.roofPitch ?? pitch,
    ...((site.roofUpperPitch ?? upper) !== undefined && {
      upperPitch: site.roofUpperPitch ?? upper,
    }),
    overhang: Math.round((site.roofOverhang ?? USUAL_OVERHANG) * 100),
    ...(site.roofColor && { color: site.roofColor }),
    ...(kneeWallOf(house) !== undefined && { eaveHeight: kneeWallOf(house) }),
    provenance: site.roofProvenance ?? { origin: "estimated" },
  };
}

/**
 * How high the knee walls of a floor in the roof are, in cm: where the eaves rest on them, so
 * the roof does not float on the highest inner wall (#796). The outer walls are the thickest;
 * the lowest of them is a knee wall. Undefined when the top floor is not in the roof.
 */
export function kneeWallOf(house: House): number | undefined {
  const top = [...buildingFloors(house)].sort((a, b) => b.level - a.level)[0];
  if (!top || !isRoofFloor(top)) return undefined;
  const walls = (house.apartment.walls ?? []).filter((w) => w.floorId === top.id);
  const thickest = Math.max(0, ...walls.map((w) => w.thickness ?? 0));
  const outer = walls.filter((w) => (w.thickness ?? 0) >= thickest - 0.005 && w.height);
  if (thickest === 0 || outer.length === 0) return undefined;
  return Math.round(Math.min(...outer.map((w) => w.height ?? WALL_HEIGHT)) * 100);
}

/** Puts the roof on the top floor of the house with walls, unless one of its floors has one. */
function withRoof(
  floors: Rec[],
  roof: Rec | undefined,
  otherBuildings: ReadonlySet<string>,
): Rec[] {
  const house = floors.filter((f) => !otherBuildings.has(str(f.buildingId)));
  if (!roof || house.some((f) => isRec(f.roof))) return floors;
  const walled = house.filter((f) => list(f.walls).length > 0);
  const top = [...(walled.length > 0 ? walled : house)].sort(
    (a, b) => num(b.level) - num(a.level),
  )[0];
  return floors.map((f) => (f === top ? { ...f, roof } : f));
}

/**
 * The roof from openPlan3D's project back into the house (fork #230): the roof
 * on the house's top floor that has one. A pitch or overhang changed there
 * came from a plan (D59); unchanged values keep where they came from.
 */
export function roofFromProject(house: House, project: unknown, handed: Rec | undefined): House {
  const site = house.building.site;
  if (!site || !isRec(project)) return house;
  const buildings = list(project.buildings).map((b) => str(b.id));
  const siteId = isRec(project.site) ? str(project.site.id) : "";
  const houseId = buildings[0];
  const floors = list(project.floors)
    .filter((f) => str(f.buildingId) !== siteId || siteId === "")
    .filter((f) => houseId === undefined || !f.buildingId || f.buildingId === houseId)
    .filter((f) => isRec(f.roof))
    .sort((a, b) => num(b.level) - num(a.level));
  const roof = floors[0]?.roof;
  if (!isRec(roof)) return house;
  const shape = (Object.keys(EDITOR_ROOF) as RoofShape[]).find(
    (key) => EDITOR_ROOF[key] === roof.shape,
  );
  if (!shape) return house;
  const same = (key: string) => isRec(handed) && handed[key] === roof[key];
  const pitch = typeof roof.pitch === "number" ? roof.pitch : undefined;
  const upper = typeof roof.upperPitch === "number" ? roof.upperPitch : undefined;
  const overhang = typeof roof.overhang === "number" ? roof.overhang / 100 : undefined;
  const changed = !same("pitch") || !same("upperPitch") || !same("overhang");
  const provenance: Provenance | undefined = changed ? { origin: "plan" } : site.roofProvenance;
  const next = {
    ...site,
    // The site's own word for the same shape ("Satteldach") stays.
    roof: roofShapeOf(site.roof) === shape ? site.roof : shape,
    ...(same("pitch") ? {} : { roofPitch: pitch }),
    ...(same("upperPitch") ? {} : { roofUpperPitch: upper }),
    ...(same("overhang") ? {} : { roofOverhang: overhang }),
    ...(typeof roof.color === "string" ? { roofColor: roof.color } : {}),
    ...(provenance ? { roofProvenance: provenance } : {}),
  };
  const clean = Object.fromEntries(
    Object.entries(next).filter(([, value]) => value !== undefined),
  ) as unknown as typeof site;
  return { ...house, building: { ...house.building, site: clean } };
}

/** Which of openPlan3D's formats a value is in, if any. */
function nativeShape(value: Rec): "plan" | "web" | undefined {
  const first = list(value.walls)[0];
  if (first && isRec(first.start) && !Array.isArray(first.transform)) return "plan";
  if (list(value.floors).some((f) => Array.isArray(f.walls))) return "web";
  return undefined;
}

/** Checks that a value looks like a plan openPlan3D wrote. */
export function readOpenPlan(value: unknown): OpenPlan {
  if (isRec(value)) {
    const shape = nativeShape(value);
    if (shape === "plan") value = fromPlanFile(value);
    else if (shape === "web") value = fromWebProject(value);
  }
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
  /** Furniture kept from before that no longer lies in any room of its floor (keepFurniture). */
  readonly unplaced: readonly Furniture[];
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
  options: {
    readonly newName: (n: number) => LocalizedName;
    readonly language?: string;
    /**
     * The plan is ours, drawn in our coordinates (openPlan3D inside DomusVox): keep every
     * point where it is. Moving it would part it from the outline of the house on the map.
     */
    readonly keepPlace?: boolean;
    /**
     * The plan brings walls, doors and windows only (laserlog, a rescan): the furniture
     * already in the house stays, each piece in the room it now stands in. Also when the
     * plan has no `objects` at all. A plan from openPlan3D carries its furniture and replaces ours.
     */
    readonly keepFurniture?: boolean;
    /**
     * The colour key of an element's slot for a colour openPlan3D shows (#203), from the
     * installed packages; without it, or for a colour the package does not have, none is kept.
     */
    readonly colourKey?: (element: string, slot: string, colour: string) => string | undefined;
  },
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
    // What the slab is built of, as the plan says (fork #238); otherwise ours stays.
    const slab = slabMaterial(plan.stories?.find((s) => s.index === level)?.slabMaterial);
    if (slab && slab !== floor.slabMaterial) {
      floor = { ...floor, slabMaterial: slab };
      floors[floors.findIndex((f) => f.level === level)] = floor;
    }
    // Where it lies above the ground, as the plan says; otherwise ours stays.
    const elevation = plan.stories?.find((s) => s.index === level)?.elevation;
    if (
      typeof elevation === "number" &&
      Number.isFinite(elevation) &&
      Math.abs(elevation) <= 300 &&
      elevation !== floor.elevation
    ) {
      floor = { ...floor, elevation: Math.round(elevation * 1000) / 1000 };
      floors[floors.findIndex((f) => f.level === level)] = floor;
    }
    floorOf.set(level, floor.id);
  }
  const replaced = new Set(floorOf.values());
  const floorFor = (s: { story?: number }) => floorOf.get(s.story ?? plan.story ?? 0) ?? "";

  // Walls of further buildings on the plot stay in openPlan3D; the house keeps its own.
  const houseWalls = (plan.walls ?? []).filter((s) => !s.identifier.startsWith(PLOT_PREFIX));
  // Our plans start at 0,0; a scan made in openPlan3D sits around the scanner, so move it over
  // (not a plan of ours drawn on: a wall a little left of the outline must stay there).
  const ends = houseWalls.flatMap((s) => {
    const { middle, dir } = placeOf(s);
    const half = size(s, 0, 0) / 2;
    return [
      { x: middle.x - dir.x * half, y: middle.y - dir.y * half },
      { x: middle.x + dir.x * half, y: middle.y + dir.y * half },
    ];
  });
  const lowest = (pick: (p: Point) => number) =>
    options.keepPlace ? 0 : Math.min(0, ...ends.map(pick));
  const by = {
    x: lowest((p) => p.x) < 0 ? PLAN_MARGIN - lowest((p) => p.x) : 0,
    y: lowest((p) => p.y) < 0 ? PLAN_MARGIN - lowest((p) => p.y) : 0,
  };
  const place = (s: OpenPlanSurface) => {
    const at = placeOf(s);
    return { ...at, middle: { x: at.middle.x + by.x, y: at.middle.y + by.y } };
  };

  // Floors the plan does not bring keep their walls and openings. New ids must not take theirs:
  // a second "op-wall-5" on another floor sent a window to the wrong floor and the editor refused
  // the whole plan.
  const keptIds = new Set([
    ...(house.apartment.walls ?? []).filter((w) => !replaced.has(w.floorId)).map((w) => w.id),
    ...(house.apartment.openings ?? []).filter((o) => !replaced.has(o.floorId)).map((o) => o.id),
  ]);
  const counters = new Map<string, number>();
  const freshId = (prefix: string): string => {
    let n = counters.get(prefix) ?? 0;
    let id: string;
    do id = `${prefix}-${String(++n)}`;
    while (keptIds.has(id));
    counters.set(prefix, n);
    return id;
  };

  const walls: Wall[] = [];
  const wallOf = new Map<string, Wall>();
  houseWalls.forEach((s) => {
    const { middle, dir } = place(s);
    const material = wallMaterial(s.material);
    const half = size(s, 0, 0) / 2;
    if (half === 0) return;
    const wall: Wall = {
      id: freshId("op-wall"),
      floorId: floorFor(s),
      roomIds: [],
      start: { x: roundCm(middle.x - dir.x * half), y: roundCm(middle.y - dir.y * half) },
      end: { x: roundCm(middle.x + dir.x * half), y: roundCm(middle.y + dir.y * half) },
      thickness: size(s, 2, 0.15),
      height: size(s, 1, WALL_HEIGHT),
      ...(s.locked === true ? { locked: true } : {}),
      ...(material && { material }),
    };
    walls.push(wall);
    wallOf.set(s.identifier, wall);
  });

  const openings: Opening[] = [];
  const add = (list: readonly OpenPlanSurface[] | undefined, kind: OpeningKind) => {
    for (const s of list ?? []) {
      const wall = s.parentIdentifier ? wallOf.get(s.parentIdentifier) : undefined;
      if (!wall) continue;
      const { middle, dir: own, y } = place(s);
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
      const opening: Opening = {
        id: freshId(`op-${kind}`),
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
              ...leafOf(s.style),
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
  const stale = new Set<string>();
  for (const floorId of replaced) {
    const found = roomsFromWalls(next, floorId, options.newName);
    next = found.house;
    for (const id of found.notClosed) stale.add(id);
  }
  next = dropStaleRooms(next, stale);

  // Rooms the plan names: the room around each section's point.
  const named = new Map<string, Room>();
  const roomsOfWall = new Map((next.apartment.walls ?? []).map((w) => [w.id, w.roomIds]));
  const roomFor = (section: OpenPlanSection): Room | undefined => {
    const floorId = floorFor(section);
    const onFloor = next.apartment.rooms.filter((r) => r.floorId === floorId);
    // The room most of the section's walls run along, if the plan says which walls.
    const votes = new Map<string, number>();
    for (const id of section.wallIdentifiers ?? []) {
      const wall = wallOf.get(id);
      for (const roomId of wall ? (roomsOfWall.get(wall.id) ?? []) : [])
        votes.set(roomId, (votes.get(roomId) ?? 0) + 1);
    }
    const p = { x: (section.center[0] ?? 0) + by.x, y: (section.center[2] ?? 0) + by.y };
    const around = onFloor.find((r) => pointInPolygon(p, roomOutline(r)));
    const best = Math.max(0, ...votes.values());
    const voted = onFloor.filter((r) => (votes.get(r.id) ?? 0) === best && best > 0);
    // A point the plan states lies inside its room: trust it over the walls, which are
    // often long and run past several rooms.
    if (section.inside && around) return around;
    // Without such a point, the room the section's walls enclose is it: the middle of a
    // room's walls can lie in the room next door, and a long wall votes for every room
    // along it. Rooms whose outline runs along those walls all the way round come first,
    // then the one closest in size to the area the plan states.
    const own = (section.wallIdentifiers ?? []).flatMap((id) => wallOf.get(id) ?? []);
    if (own.length >= 3) {
      const enclosed = (r: Room): number => alongWalls(r, own);
      const off = (r: Room) =>
        section.area !== undefined && section.area > 0
          ? Math.abs(roomArea(r) - section.area) / section.area
          : 0;
      const ranked = onFloor
        .map((r) => ({ r, share: enclosed(r), off: off(r) }))
        .filter((c) => c.share > 0.95)
        .sort((a, b) => a.off - b.off);
      const free = ranked.find((c) => !landed.has(c.r.id)) ?? ranked[0];
      if (free) return free.r;
    }
    if (voted.length === 1) return voted[0];
    return around && (voted.length === 0 || voted.includes(around)) ? around : voted[0];
  };
  /** Rooms a section of this plan already landed in: twins of the same size go to different rooms. */
  const landed = new Set<string>();
  for (const section of plan.sections ?? []) {
    // A chimney or shaft the plan names is no room, and its walls must not hand
    // its name to the room next to it. When its own walls close it all round,
    // the area they close is the opening a stair comes up through: part of the
    // way through the house, as the hallway is, and named as the plan names it.
    if (section.opening) {
      const room = roomFor(section);
      const own = (section.wallIdentifiers ?? []).flatMap((id) => wallOf.get(id) ?? []);
      const name = realName(section.displayName);
      if (room && alongWalls(room, own) > 0.95 && !landed.has(room.id)) {
        landed.add(room.id);
        named.set(room.id, { ...room, ...(name ? { name } : {}), use: "hallway" });
      }
      continue;
    }
    if (section.area !== undefined && section.area < MIN_ROOM_CLEAR_AREA) continue;
    const room = roomFor(section);
    if (!room) continue;
    landed.add(room.id);
    const name = realName(section.displayName);
    const label = section.label in LABEL_USE ? section.label : name ? labelFor(name) : "";
    const use = LABEL_USE[label];
    // A room a placeholder section lands in keeps what another section gave it.
    if (!name && !use) continue;
    const before = named.get(room.id) ?? room;
    const keepUse = before.use && use && USE_LABEL[before.use] === label;
    named.set(room.id, {
      ...before,
      ...(name && localize(before.name, language) !== name ? { name } : {}),
      ...(use && !keepUse ? { use } : {}),
    });
  }
  // Furniture in the rooms of the plan's floors. A piece keeps its id over
  // every round trip, so that circuits and devices that name it still do.
  const furniture: Furniture[] = [];
  const ourIds = new Map(
    (house.apartment.furniture ?? []).map((f) => [uuidFor(`object:${f.id}`), f.id]),
  );
  const taken = new Set<string>();
  const idFor = (s: OpenPlanSurface, i: number): string => {
    const own = ourIds.get(s.identifier);
    const plain = s.identifier
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+/, "");
    const candidates = [own, plain ? `op-${plain}` : undefined, `op-object-${String(i + 1)}`];
    let id = candidates.find((c): c is string => c !== undefined && !taken.has(c));
    for (let n = 2; !id; n++)
      if (!taken.has(`op-object-${String(i + 1)}-${String(n)}`))
        id = `op-object-${String(i + 1)}-${String(n)}`;
    taken.add(id);
    return id;
  };
  (plan.objects ?? []).forEach((s, i) => {
    const floorId = floorFor(s);
    const placed = place(s);
    const room = next.apartment.rooms.find(
      (r) => r.floorId === floorId && pointInPolygon(placed.middle, roomOutline(r)),
    );
    if (!room) return;
    const w = size(s, 0, 0.5) / 2;
    const d = size(s, 2, 0.5) / 2;
    // A socket or switch hangs flat on its wall, its back on the wall, its face to the room.
    const flat = FLAT_ON_WALL.has(
      elementForHostId(s.element)?.element ?? elementForCatalogId(Object.keys(s.category)[0] ?? ""),
    )
      ? flushOnWall(
          placed.middle,
          d,
          (next.apartment.walls ?? []).filter((wall) => wall.floorId === floorId),
        )
      : undefined;
    const { middle, dir } = flat ?? placed;
    const side = { x: -dir.y, y: dir.x };
    const corner = (a: number, b: number) => ({
      x: roundCm(middle.x + dir.x * a + side.x * b),
      y: roundCm(middle.y + dir.y * a + side.y * b),
    });
    // A piece placed from our package elements says which it is (#200); else openPlan3D's own id.
    const hosted = elementForHostId(s.element);
    const element = hosted?.element ?? elementForCatalogId(Object.keys(s.category)[0] ?? "");
    furniture.push({
      id: idFor(s, i),
      roomId: room.id,
      category: hosted
        ? categoryForElement(hosted.element)
        : categoryFor(Object.keys(s.category)[0] ?? "storage"),
      footprint: [corner(-w, -d), corner(w, -d), corner(w, d), corner(-w, d)],
      // A flat plan symbol (no height) is a few centimetres, not a piece of furniture.
      height: s.dimensions[1] === 0 ? SYMBOL_HEIGHT : size(s, 1, 0.8),
      // Raised above the floor, as a meter on the wall: the height comes back too (#796).
      ...(plan.openplanPrepared === true && placed.y - size(s, 1, 0.8) / 2 > 0.05
        ? { elevation: roundCm(placed.y - size(s, 1, 0.8) / 2) }
        : {}),
      ...(element ? { element } : {}),
      // openPlan3D's own id, so it goes back as the same piece (#796).
      ...(!hosted && inOpenPlanCatalog(Object.keys(s.category)[0] ?? "")
        ? { catalogId: Object.keys(s.category)[0] }
        : {}),
      ...(hosted?.variant ? { variant: hosted.variant } : {}),
      ...(hosted && s.parts && Object.keys(s.parts).length > 0 ? { parts: { ...s.parts } } : {}),
      ...colourKeys(hosted?.element, s.slotColors, options.colourKey),
      ...objectData(s),
    });
  });
  const keepAll = options.keepFurniture === true || plan.objects === undefined;
  const floorOfRoom = new Map(house.apartment.rooms.map((r) => [r.id, r.floorId]));
  const unplaced: Furniture[] = [];
  const keptFurniture = (house.apartment.furniture ?? []).flatMap((f) => {
    const floorId = floorOfRoom.get(f.roomId);
    if (floorId === undefined) return [];
    if (!replaced.has(floorId)) return [f];
    if (!keepAll) return [];
    // Into the room it now stands in: by its middle, else the room it was in.
    const middle = {
      x: f.footprint.reduce((sum, p) => sum + p.x, 0) / (f.footprint.length || 1),
      y: f.footprint.reduce((sum, p) => sum + p.y, 0) / (f.footprint.length || 1),
    };
    const onFloor = next.apartment.rooms.filter((r) => r.floorId === floorId);
    const room = onFloor.find((r) => pointInPolygon(middle, roomOutline(r)));
    if (room) return [room.id === f.roomId ? f : { ...f, roomId: room.id }];
    unplaced.push(f);
    return [];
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
    // Window, door and gate sensors follow their parts, which come back with new ids.
    house: reattachSensors(house, next),
    walls: walls.length,
    openings: openings.length,
    rooms: next.apartment.rooms.filter((r) => replaced.has(r.floorId)).length,
    furniture: furniture.length,
    unplaced,
  };
}

/**
 * Rooms on a floor the plan replaced that no walls close in any more are gone
 * in openPlan3D too, so they go here: otherwise an old room stays behind,
 * drawn over the new ones. Their devices move to the room they now stand in,
 * or the one around the old room's middle, or the largest on the floor.
 */
/** Elements that hang flat on a wall. */
const FLAT_ON_WALL: ReadonlySet<string | undefined> = new Set([
  "electrical:socket",
  "electrical:light_switch",
  "electrical:network_socket",
  "electrical:phone_socket",
]);
/** How far from a wall's face such an element is still taken to hang on it, in metres. */
const WALL_REACH = 0.4;
/** Height of a flat plan symbol with no height of its own, in metres. */
const SYMBOL_HEIGHT = 0.08;

/**
 * Where a piece that hangs on a wall sits flush on the nearest wall within
 * reach: its middle half its depth in front of the wall's face, its width
 * along the wall and its front (local +y) towards the side it stood on.
 * Undefined when no wall is near.
 */
function flushOnWall(
  middle: Point,
  halfDepth: number,
  walls: readonly Wall[],
): { middle: Point; dir: Point } | undefined {
  let best: { middle: Point; dir: Point; gap: number } | undefined;
  for (const wall of walls) {
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) continue;
    const u = { x: dx / length, y: dy / length };
    const t = (middle.x - wall.start.x) * u.x + (middle.y - wall.start.y) * u.y;
    if (t < 0 || t > length) continue;
    const across = (middle.x - wall.start.x) * -u.y + (middle.y - wall.start.y) * u.x;
    const half = (wall.thickness ?? 0.15) / 2;
    const gap = Math.abs(across) - half;
    if (gap > WALL_REACH || (best && gap >= best.gap)) continue;
    const sign = across >= 0 ? 1 : -1;
    const normal = { x: -u.y * sign, y: u.x * sign };
    const out = half + halfDepth;
    best = {
      gap,
      middle: {
        x: wall.start.x + u.x * t + normal.x * out,
        y: wall.start.y + u.y * t + normal.y * out,
      },
      // The front (-dir.y, dir.x) is the normal into the room.
      dir: { x: normal.y, y: -normal.x },
    };
  }
  return best && { middle: best.middle, dir: best.dir };
}

/** How much of a room's outline runs along the given walls, from 0 to 1. */
function alongWalls(room: Room, walls: readonly Wall[]): number {
  const ring = roomOutline(room);
  let hit = 0;
  let all = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    for (const t of [0.2, 0.4, 0.6, 0.8]) {
      const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      all++;
      if (walls.some((w) => segmentDistance(q, w.start, w.end) <= (w.thickness ?? 0.15) / 2 + 0.05))
        hit++;
    }
  });
  return all ? hit / all : 0;
}

function dropStaleRooms(house: House, stale: ReadonlySet<string>): House {
  if (stale.size === 0) return house;
  const gone = house.apartment.rooms.filter((r) => stale.has(r.id));
  const rooms = house.apartment.rooms.filter((r) => !stale.has(r.id));
  const keep = new Set<string>();
  const home = new Map<string, Room>();
  for (const old of gone) {
    const onFloor = rooms.filter((r) => r.floorId === old.floorId);
    if (onFloor.length === 0) {
      keep.add(old.id);
      continue;
    }
    const middle = { x: old.area.x + old.area.width / 2, y: old.area.y + old.area.depth / 2 };
    const largest = [...onFloor].sort(
      (a, b) => b.area.width * b.area.depth - a.area.width * a.area.depth,
    )[0];
    const target = onFloor.find((r) => pointInPolygon(middle, roomOutline(r))) ?? largest;
    if (target) home.set(old.id, target);
  }
  const devices = house.household.devices.map((d) => {
    const target = home.get(d.roomId);
    if (!target) return d;
    const floorRooms = rooms.filter((r) => r.floorId === target.floorId);
    const at = d.position
      ? floorRooms.find((r) => d.position && pointInPolygon(d.position, roomOutline(r)))
      : undefined;
    return { ...d, roomId: (at ?? target).id };
  });
  return {
    ...house,
    apartment: {
      ...house.apartment,
      rooms: house.apartment.rooms.filter((r) => !stale.has(r.id) || keep.has(r.id)),
    },
    household: { ...house.household, devices },
  };
}

/**
 * The parcels the house stands on (#77), each as a ring of points on the plan
 * in metres, for openPlan3D to draw around the plan. Empty when none were chosen.
 */
export function parcelRings(house: House): [number, number][][] {
  return (house.building.site?.parcels ?? [])
    .map((parcel) => openRing(parcel).map((p): [number, number] => [round(p.x), round(p.y)]))
    .filter((ring) => ring.length >= 3);
}

type Ring = readonly (readonly [number, number])[];

/** Twice the signed area of a ring: positive when it runs anticlockwise (y up). */
const doubleArea = (ring: Ring) =>
  ring.reduce((sum, [x1, y1], i) => {
    const [x2, y2] = ring[(i + 1) % ring.length] ?? [x1, y1];
    return sum + x1 * y2 - x2 * y1;
  }, 0);

/** The convex hull of points (monotone chain), anticlockwise. */
function convexHull(points: readonly (readonly [number, number])[]): [number, number][] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: readonly number[], a: readonly number[], b: readonly number[]) =>
    ((a[0] ?? 0) - (o[0] ?? 0)) * ((b[1] ?? 0) - (o[1] ?? 0)) -
    ((a[1] ?? 0) - (o[1] ?? 0)) * ((b[0] ?? 0) - (o[0] ?? 0));
  const half = (list: (readonly [number, number])[]) => {
    const out: (readonly [number, number])[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2] ?? p, out[out.length - 1] ?? p, p) <= 0)
        out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())].map(([x, y]) => [x, y]);
}

/**
 * The outline of the parcels together, in metres on the plan:
 * openPlan3D keeps one plot boundary, and a house often stands on two parcels
 * (house and garden). Edges the parcels share cancel out, also where one
 * parcel's corner lies on the other's side; what is left is the outer ring.
 * Parcels that do not touch get the convex hull around them all. Undefined
 * without parcels.
 */
export function parcelOutline(rings: readonly Ring[]): [number, number][] | undefined {
  const valid = rings.filter((r) => r.length >= 3);
  if (valid.length === 0) return undefined;
  if (valid.length === 1) return valid[0]?.map(([x, y]) => [x, y]);
  // Corners closer than 5 cm are one corner (two surveys of the same stone).
  const TOLERANCE = 0.05;
  const corners: [number, number][] = [];
  const snap = ([x, y]: readonly [number, number]): number => {
    const found = corners.findIndex(([cx, cy]) => Math.hypot(cx - x, cy - y) < TOLERANCE);
    if (found >= 0) return found;
    corners.push([x, y]);
    return corners.length - 1;
  };
  const indexed = valid.map((ring) => {
    const ids = (doubleArea(ring) < 0 ? [...ring].reverse() : ring).map(snap);
    return ids.filter((id, i) => id !== ids[(i + 1) % ids.length]);
  });
  // Every side split at corners of other parcels lying on it.
  const onSide = (a: number, b: number, c: number) => {
    const [ax, ay] = corners[a] ?? [0, 0];
    const [bx, by] = corners[b] ?? [0, 0];
    const [cx, cy] = corners[c] ?? [0, 0];
    const length = Math.hypot(bx - ax, by - ay);
    if (length === 0) return undefined;
    const t = ((cx - ax) * (bx - ax) + (cy - ay) * (by - ay)) / (length * length);
    if (t <= 0 || t >= 1) return undefined;
    const off = Math.abs((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / length;
    return off < TOLERANCE ? t : undefined;
  };
  const edges = new Map<string, [number, number]>();
  for (const ids of indexed) {
    ids.forEach((a, i) => {
      const b = ids[(i + 1) % ids.length] ?? a;
      const between = corners
        .map((_, c) => ({ c, t: c === a || c === b ? undefined : onSide(a, b, c) }))
        .filter((x): x is { c: number; t: number } => x.t !== undefined)
        .sort((x, y) => x.t - y.t)
        .map((x) => x.c);
      const chain = [a, ...between, b];
      for (let k = 0; k + 1 < chain.length; k++) {
        const from = chain[k] ?? a;
        const to = chain[k + 1] ?? b;
        // A side the neighbour runs the other way is shared: neither is outline.
        if (edges.has(`${String(to)}>${String(from)}`))
          edges.delete(`${String(to)}>${String(from)}`);
        else edges.set(`${String(from)}>${String(to)}`, [from, to]);
      }
    });
  }
  // The sides left, followed from corner to corner, make the outer ring.
  const next = new Map<number, number[]>();
  for (const [from, to] of edges.values()) next.set(from, [...(next.get(from) ?? []), to]);
  const loops: number[][] = [];
  const used = new Set<string>();
  for (const [from, to] of edges.values()) {
    if (used.has(`${String(from)}>${String(to)}`)) continue;
    const loop = [from];
    let at = to;
    used.add(`${String(from)}>${String(to)}`);
    while (at !== from && loop.length <= edges.size) {
      loop.push(at);
      const onward = (next.get(at) ?? []).find((n) => !used.has(`${String(at)}>${String(n)}`));
      if (onward === undefined) break;
      used.add(`${String(at)}>${String(onward)}`);
      at = onward;
    }
    if (at === from) loops.push(loop);
  }
  const outer = loops
    .map((loop) => loop.map((id): [number, number] => corners[id] ?? [0, 0]))
    .filter((ring) => doubleArea(ring) > 0);
  if (outer.length === 1 && outer[0]) return outer[0].map(([x, y]) => [round(x), round(y)]);
  return convexHull(valid.flat()).map(([x, y]) => [round(x), round(y)]);
}

/**
 * A boundary openPlan3D drew by itself: its "Plot boundary" button puts a
 * rectangle around everything, upright on the plan. The parcel from the
 * official map replaces such a rectangle; any other drawn boundary stays.
 */
export function isPlainRectangle(points: readonly unknown[]): boolean {
  if (points.length !== 4) return false;
  const xy = points.map((p) => (isRec(p) ? [num(p.x), num(p.y)] : [NaN, NaN]));
  return xy.every(([x, y], i) => {
    const [nx, ny] = xy[(i + 1) % 4] ?? [NaN, NaN];
    return (x === nx) !== (y === ny);
  });
}

/**
 * A floor drawn only as rooms (the demo house, a plan from rectangles) gets
 * walls along its rooms' sides, so openPlan3D shows walls and not furniture
 * on an empty floor. A side two rooms share becomes one wall; a side that
 * meets several rooms is split at their corners. Openings without a wall
 * get the wall they lie on. Floors with walls of their own stay as they are.
 */
export function withRoomWalls(house: House): House {
  const walls = house.apartment.walls ?? [];
  const walled = new Set(walls.map((w) => w.floorId));
  const bare = house.building.floors.filter(
    (f) => !walled.has(f.id) && house.apartment.rooms.some((r) => r.floorId === f.id),
  );
  if (bare.length === 0) return house;
  const near = 0.01;
  const key = (p: Point) => `${String(Math.round(p.x * 100))},${String(Math.round(p.y * 100))}`;
  const added: Wall[] = [];
  for (const floor of bare) {
    const rooms = house.apartment.rooms.filter((r) => r.floorId === floor.id);
    const corners = rooms.flatMap((r) => [...roomOutline(r)]);
    const sides = new Map<string, { start: Point; end: Point; roomIds: string[] }>();
    for (const room of rooms) {
      const outline = roomOutline(room);
      outline.forEach((a, i) => {
        const b = outline[(i + 1) % outline.length] ?? a;
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length < near) return;
        // Every corner of another room on this side splits it.
        const cuts = corners
          .map((c) => {
            const t = ((c.x - a.x) * (b.x - a.x) + (c.y - a.y) * (b.y - a.y)) / (length * length);
            const off = Math.abs((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / length;
            return off < near && t > near / length && t < 1 - near / length ? t : undefined;
          })
          .filter((t): t is number => t !== undefined)
          .sort((s, t) => s - t);
        const points = [0, ...cuts, 1].map((t) => ({
          x: roundCm(a.x + (b.x - a.x) * t),
          y: roundCm(a.y + (b.y - a.y) * t),
        }));
        for (let k = 0; k + 1 < points.length; k++) {
          const start = points[k] ?? a;
          const end = points[k + 1] ?? b;
          if (key(start) === key(end)) continue;
          const id = [key(start), key(end)].sort().join("|");
          const side = sides.get(id);
          if (side) {
            if (!side.roomIds.includes(room.id)) side.roomIds.push(room.id);
          } else sides.set(id, { start, end, roomIds: [room.id] });
        }
      });
    }
    let n = 0;
    for (const side of sides.values()) {
      n += 1;
      added.push({
        id: `${floor.id}-room-wall-${String(n)}`,
        floorId: floor.id,
        roomIds: side.roomIds,
        start: side.start,
        end: side.end,
        // An outer wall is thicker than one between two rooms.
        thickness: side.roomIds.length > 1 ? 0.12 : 0.3,
      });
    }
  }
  const onWall = (o: Opening) =>
    added.find((w) => {
      if (w.floorId !== o.floorId) return false;
      const length = Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
      return [o.start, o.end].every((p) => {
        const t =
          ((p.x - w.start.x) * (w.end.x - w.start.x) + (p.y - w.start.y) * (w.end.y - w.start.y)) /
          (length * length);
        const off =
          Math.abs(
            (p.x - w.start.x) * (w.end.y - w.start.y) - (p.y - w.start.y) * (w.end.x - w.start.x),
          ) / length;
        return off < 0.05 && t > -0.01 && t < 1.01;
      });
    });
  return {
    ...house,
    apartment: {
      ...house.apartment,
      walls: [...walls, ...added],
      openings: (house.apartment.openings ?? []).map((o) => {
        if (o.wallId) return o;
        const wall = onWall(o);
        return wall ? { ...o, wallId: wall.id } : o;
      }),
    },
  };
}
