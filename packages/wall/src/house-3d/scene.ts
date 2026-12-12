/**
 * The 3D preview as plain data (feature F23): which floors, walls and markers
 * to draw where. Kept free of three.js so it can be tested without a browser
 * and the renderer stays a thin layer that may later move into its own package
 * (decision D16).
 *
 * Plan coordinates (x to the right, y downwards, metres) become 3D coordinates
 * with x unchanged, y as height above the ground floor and the plan's y as z.
 */

import {
  openingBearing,
  boundingRect,
  devicePosition,
  furnitureInRoom,
  gableChoices,
  isRoofFloor,
  roofShapeOf,
  sideNormal,
  openingsOnFloor,
  polygonArea,
  roomOutline,
  roomsOnFloor,
  wallsOnFloor,
  type DeviceKind,
  type DeviceStates,
  type Floor,
  type House,
  type Opening,
  type OpeningKind,
  type Room,
  type RoomUse,
  type SunPosition,
  type Point,
  type RoofShape,
  type Site,
  withoutPlot,
} from "@domusvox/core";

/** Height of one storey from floor to floor, if the model does not say otherwise. */
export const STOREY_HEIGHT = 3;
/** Clear room height, as RoomPlan usually measures it. */
export const ROOM_HEIGHT = 2.5;
/** Inner walls drawn from room outlines (half a wall on each side). */
export const ROOM_WALL = 0.1;
/** Outer walls of the building outline from public data. */
export const SHELL_WALL = 0.3;
/** Height of the outer wall on a floor under the roof (knee wall). */
export const KNEE_WALL = 1;
/** Pitch of a roof with no floor inside, as rise per metre of half the span. */
const PITCH = 0.7;

/** A point in 3D: x and z as on the plan, y the height above the ground floor. */
export interface Vertex {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The roof as triangles, drawn only when the whole house is shown. */
export interface RoofMesh {
  readonly shape: RoofShape;
  /** Drawn faintly, because rooms under the roof may reach out of it. */
  readonly subtle?: boolean;
  readonly triangles: readonly (readonly [Vertex, Vertex, Vertex])[];
}

export type WallKind = "wall" | "shell" | OpeningKind;

/** A wall or an opening as a straight block standing on its floor. */
export interface WallBlock {
  readonly id: string;
  readonly floorId: string;
  readonly kind: WallKind;
  readonly start: Point;
  readonly end: Point;
  /** Lower edge above the ground floor, in metres. */
  readonly bottom: number;
  readonly height: number;
  readonly thickness: number;
}

/** A flat area: the floor of a room, or the slab of a floor without rooms. */
export interface FloorArea {
  readonly id: string;
  readonly floorId: string;
  readonly roomId?: string;
  readonly outline: readonly Point[];
  /** Height of its top above the ground floor. */
  readonly top: number;
  readonly lit: boolean;
  /** Drawn faintly: only a guess, such as a basement of unknown size. */
  readonly faint?: boolean;
  /** The floor covering, from what the room is used for. */
  readonly covering?: Covering;
}

/** Floor covering by room use: wood in living rooms, tiles where it gets wet. */
export type Covering = "wood" | "tiles" | "plain";

export function coveringOf(use: RoomUse | undefined): Covering {
  switch (use) {
    case "living":
    case "dining":
    case "bedroom":
    case "children":
    case "office":
    case "hallway":
      return "wood";
    case "kitchen":
    case "bathroom":
    case "toilet":
    case "laundry":
      return "tiles";
    default:
      return "plain";
  }
}

/** Kinds of furniture that share a colour: fabric, wood, appliances, sanitary ware. */
export type FurnitureGroup = "soft" | "wood" | "appliance" | "sanitary" | "other";

const GROUPS: Readonly<Record<string, FurnitureGroup>> = {
  sofa: "soft",
  bed: "soft",
  chair: "soft",
  table: "wood",
  storage: "wood",
  shelf: "wood",
  cabinet: "wood",
  fireplace: "other",
  stairs: "wood",
  refrigerator: "appliance",
  oven: "appliance",
  stove: "appliance",
  dishwasher: "appliance",
  washerDryer: "appliance",
  television: "appliance",
  toilet: "sanitary",
  sink: "sanitary",
  bathtub: "sanitary",
  shower: "sanitary",
};

export function furnitureGroup(category: string): FurnitureGroup {
  return GROUPS[category] ?? "other";
}

/** A piece of furniture as a block standing on its floor (#115). */
export interface FurnitureBlock {
  readonly id: string;
  readonly floorId: string;
  readonly roomId: string;
  readonly group: FurnitureGroup;
  readonly footprint: readonly Point[];
  readonly bottom: number;
  readonly height: number;
}

export type MarkerState = "on" | "off" | "open" | "closed" | "down" | "up" | "unknown";

export interface Marker {
  readonly deviceId: string;
  readonly floorId: string;
  readonly kind: DeviceKind;
  readonly state: MarkerState;
  readonly position: Point;
  readonly height: number;
}

export interface RoomLabel {
  readonly roomId: string;
  readonly floorId: string;
  readonly position: Point;
  readonly height: number;
  /** Floor area in square metres, rounded to one decimal. */
  readonly area: number;
}

export interface SceneFloor {
  readonly id: string;
  readonly level: number;
  /** Height of the floor above the ground floor (negative for basements). */
  readonly elevation: number;
  /** An attic or top loft inside a pitched roof. */
  readonly underRoof?: boolean;
}

export interface Bounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface HouseScene {
  /** Floors from the bottom up. */
  readonly floors: readonly SceneFloor[];
  readonly areas: readonly FloorArea[];
  readonly walls: readonly WallBlock[];
  readonly markers: readonly Marker[];
  readonly labels: readonly RoomLabel[];
  /** Furniture and appliances as blocks. */
  readonly furniture: readonly FurnitureBlock[];
  /** Whether the building outline comes from public data (otherwise from the rooms). */
  readonly hasShell: boolean;
  readonly roof?: RoofMesh;
  /** The ground around the house at the height of the ground floor, with the house cut out. */
  readonly ground?: { readonly outline: readonly Point[]; readonly hole: readonly Point[] };
  /** Further buildings on the plot as plain blocks, such as a garage (#77). */
  readonly plot: readonly PlotBlock[];
  readonly bounds: Bounds;
}

/** Another building on the plot, as a block of its floors standing on the ground. */
export interface PlotBlock {
  readonly id: string;
  readonly name: string;
  readonly outline: readonly Point[];
  readonly levels: number;
  /** Height of its top above the ground floor. */
  readonly height: number;
}

/** The further buildings on the plot as blocks; one floor where nobody said otherwise. */
export function plotBlocks(house: House): PlotBlock[] {
  return (house.building.site?.plot ?? [])
    .filter((b) => b.outline.length >= 3)
    .map((b) => {
      const levels = b.levels !== undefined && b.levels > 0 ? Math.round(b.levels) : 1;
      return { id: b.id, name: b.name, outline: b.outline, levels, height: levels * STOREY_HEIGHT };
    });
}

const MARKER_HEIGHT: Readonly<Record<DeviceKind, number>> = {
  light: 2.3,
  window: 1.4,
  door: 1.1,
  gate: 0.9,
  shutter: 2.1,
  temperature: 1.5,
  camera: 2.4,
  doorbell: 1.2,
  fan: 2.0,
  humidity: 1.5,
  thermostat: 0.7,
  soil: 0.3,
  valve: 0.6,
  lock: 1.05,
  alarm: 2.3,
  plug: 0.3,
  motion: 2.2,
  speaker: 1.0,
  power: 1.5,
  other: 1.2,
};

const OPENING_DEFAULTS: Readonly<Record<OpeningKind, { bottom: number; height: number }>> = {
  door: { bottom: 0, height: 2.0 },
  window: { bottom: 0.9, height: 1.3 },
  opening: { bottom: 0, height: 2.1 },
};

/** A measurement, or the fallback when it is missing or 0 (scans often leave it out). */
const known = (value: number | undefined, fallback: number) =>
  value !== undefined && value > 0 ? value : fallback;

/** Signed area by the shoelace formula; positive when the inside lies left of each edge. */
function signedArea(points: readonly Point[]): number {
  let sum = 0;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length] ?? a;
    sum += a.x * b.y - b.x * a.y;
  });
  return sum / 2;
}

/**
 * The walls along an outline, moved inwards by half their thickness, so that
 * two rooms side by side get one wall each instead of two walls in one place.
 */
export function wallsAlong(outline: readonly Point[], thickness: number): [Point, Point][] {
  const inside = signedArea(outline) >= 0 ? 1 : -1;
  const shift = (thickness / 2) * inside;
  const result: [Point, Point][] = [];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length] ?? a;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.01) return;
    // The normal to the left of the edge a→b.
    const nx = (-(b.y - a.y) / length) * shift;
    const ny = ((b.x - a.x) / length) * shift;
    result.push([
      { x: a.x + nx, y: a.y + ny },
      { x: b.x + nx, y: b.y + ny },
    ]);
  });
  return result;
}

function markerState(states: DeviceStates, id: string): MarkerState {
  const state = states.get(id);
  switch (state?.kind) {
    case "light":
      return state.on ? "on" : "off";
    case "contact":
      return state.open ? "open" : "closed";
    case "cover":
      return state.position < 100 ? "down" : "up";
    case "temperature":
    case "humidity":
      return "on";
    case "fan":
      return state.on ? "on" : "off";
    case "thermostat":
      return (state.demand ?? 0) > 0 ? "on" : "off";
    case "valve":
      return state.open ? "on" : "off";
    default:
      return "unknown";
  }
}

function floorsBottomUp(house: House): Floor[] {
  return [...house.building.floors].sort((a, b) => a.level - b.level);
}

/** Turns the house model and the current device states into what the 3D preview draws. */
export function buildHouseScene(given: House, states: DeviceStates): HouseScene {
  // The storeys only: the plot round the house is not drawn in 3D yet (#786).
  const house = withoutPlot(given);
  const floors = floorsBottomUp(house).map((floor) => ({
    id: floor.id,
    level: floor.level,
    elevation: floor.level * STOREY_HEIGHT,
    underRoof: isRoofFloor(floor) && roofShapeOf(house.building.site?.roof) !== "flat",
  }));
  const shell = house.building.site?.outline;
  const hasShell = !!shell && shell.length >= 3;
  const areas: FloorArea[] = [];
  const walls: WallBlock[] = [];
  const markers: Marker[] = [];
  const labels: RoomLabel[] = [];
  const furniture: FurnitureBlock[] = [];

  const lightOn = (roomId: string) =>
    house.household.devices.some(
      (d) => d.roomId === roomId && d.kind === "light" && markerState(states, d.id) === "on",
    );

  const site = house.building.site;
  const frame = hasShell && site ? roofFrame(site, floors) : undefined;

  for (const floor of floors) {
    const rooms = roomsOnFloor(house, floor.id);
    const base = floor.elevation;

    if (hasShell) {
      // A floor high up in the roof (the top loft) is only as wide as the roof there,
      // and the roof is its wall.
      const inRoof = !!frame && floor.underRoof && base >= frame.base;
      // A basement under part of the house; of unknown size it is drawn faintly.
      const share = floor.level < 0 ? site?.basementShare : undefined;
      const faint = floor.level < 0 && share === undefined;
      const outline = share !== undefined && share < 1 ? partOf(shell, share) : shell;
      const slab = inRoof ? underRoof(shell, frame, base) : outline;
      if (slab.length >= 3) {
        areas.push({
          id: `${floor.id}:slab`,
          floorId: floor.id,
          outline: slab,
          top: base,
          lit: false,
          ...(faint ? { faint } : {}),
        });
      }
      (inRoof ? [] : wallsAlong(outline, SHELL_WALL)).forEach(([start, end], i) => {
        walls.push({
          id: `${floor.id}:shell-${String(i)}`,
          floorId: floor.id,
          kind: "shell",
          start,
          end,
          bottom: base,
          // Under the roof only a low knee wall; the roof slopes above it.
          height: floor.underRoof ? KNEE_WALL : STOREY_HEIGHT,
          thickness: SHELL_WALL,
        });
      });
    }

    for (const room of rooms) {
      const outline = roomOutline(room);
      areas.push({
        id: room.id,
        floorId: floor.id,
        roomId: room.id,
        outline,
        top: base + 0.02,
        lit: lightOn(room.id),
        covering: coveringOf(room.use),
      });
      for (const item of furnitureInRoom(house, room.id)) {
        if (item.footprint.length < 3) continue;
        furniture.push({
          id: item.id,
          floorId: floor.id,
          roomId: room.id,
          group: furnitureGroup(item.category),
          footprint: item.footprint,
          bottom: base + 0.02,
          // Never through the ceiling, whatever the scan measured.
          height: Math.min(item.height, ROOM_HEIGHT - 0.05),
        });
      }
      const box = boundingRect(outline);
      labels.push({
        roomId: room.id,
        floorId: floor.id,
        position: { x: box.x + box.width / 2, y: box.y + box.depth / 2 },
        height: base + 0.1,
        area: Math.round(polygonArea(outline) * 10) / 10,
      });
    }

    // Measured walls (e.g. from a scan) win over walls derived from room outlines.
    const measured = wallsOnFloor(house, floor.id);
    if (measured.length > 0) {
      for (const wall of measured) {
        walls.push({
          id: wall.id,
          floorId: floor.id,
          kind: "wall",
          start: wall.start,
          end: wall.end,
          bottom: base,
          height: known(wall.height, ROOM_HEIGHT),
          thickness: known(wall.thickness, ROOM_WALL * 2),
        });
      }
    } else {
      for (const room of rooms) {
        wallsAlong(roomOutline(room), ROOM_WALL).forEach(([start, end], i) => {
          walls.push({
            id: `${room.id}:wall-${String(i)}`,
            floorId: floor.id,
            kind: "wall",
            start,
            end,
            bottom: base,
            height: ROOM_HEIGHT,
            thickness: ROOM_WALL,
          });
        });
      }
    }

    for (const opening of openingsOnFloor(house, floor.id)) {
      const defaults = OPENING_DEFAULTS[opening.kind];
      const wall = measured.find((w) => w.id === opening.wallId);
      walls.push({
        id: opening.id,
        floorId: floor.id,
        kind: opening.kind,
        start: opening.start,
        end: opening.end,
        bottom: base + (opening.sillHeight ?? defaults.bottom),
        height: opening.height ?? defaults.height,
        thickness: known(wall?.thickness, ROOM_WALL * 2) + 0.04,
      });
    }

    const roomIds = new Set(rooms.map((r) => r.id));
    for (const device of house.household.devices) {
      if (!roomIds.has(device.roomId)) continue;
      markers.push({
        deviceId: device.id,
        floorId: floor.id,
        kind: device.kind,
        state: markerState(states, device.id),
        position: devicePosition(house, device),
        height: base + MARKER_HEIGHT[device.kind],
      });
    }
  }

  const cut = cutOpenings(walls);
  walls.length = 0;
  walls.push(...cut);

  const roofFloors = new Set(floors.filter((f) => f.underRoof).map((f) => f.id));
  const roomsInRoof = house.apartment.rooms.some((r) => roofFloors.has(r.floorId));
  const mesh = hasShell && site ? roofMesh(site, floors) : undefined;
  // Scanned rooms under the roof may reach out of it (dormers are not modelled, D47):
  // then the roof is only a faint outline.
  const roof = mesh ? { ...mesh, subtle: roomsInRoof } : undefined;
  const plot = plotBlocks(house);
  const bounds = withPlot(boundsOf(floors, areas), plot);
  return {
    floors,
    areas,
    walls,
    markers,
    labels,
    furniture,
    hasShell,
    ...(roof ? { roof } : {}),
    ...(hasShell ? { ground: groundAround(shell, plot) } : {}),
    plot,
    bounds: roof
      ? { ...bounds, maxY: Math.max(bounds.maxY, ...roof.triangles.flat().map((v) => v.y)) }
      : bounds,
  };
}

/** The compass direction a window looks out to (0 north, 90 east), seen from its room. */
export function windowBearing(opening: Opening, room: Room): number {
  return openingBearing(opening, room);
}

/**
 * The rooms the sun shines into right now (#113): a window faces the sun, the
 * sun is above the horizon, and no shutter in the room is (nearly) down.
 * The plan is taken as north up, as for outlines from public data.
 */
export function sunnyRooms(house: House, states: DeviceStates, sun: SunPosition): string[] {
  if (sun.altitude <= 2) return [];
  const shaded = new Set(
    house.household.devices
      .filter((d) => {
        const state = states.get(d.id);
        return d.kind === "shutter" && state?.kind === "cover" && state.position <= 20;
      })
      .map((d) => d.roomId),
  );
  const result: string[] = [];
  for (const room of house.apartment.rooms) {
    if (shaded.has(room.id)) continue;
    const lit = (house.apartment.openings ?? []).some((o) => {
      if (o.kind !== "window" || !o.roomIds.includes(room.id)) return false;
      const diff = Math.abs(((windowBearing(o, room) - sun.azimuth + 540) % 360) - 180);
      return diff < 85;
    });
    if (lit) result.push(room.id);
  }
  return result;
}

const HOLE_KINDS: ReadonlySet<WallKind> = new Set(["door", "window", "opening"]);

/**
 * Cuts doors and windows out of the walls they sit in (#113), so light and
 * the view pass through them. A wall becomes pieces beside, below and above
 * each opening; the opening itself stays as its own block (glass, door leaf).
 */
export function cutOpenings(walls: readonly WallBlock[]): WallBlock[] {
  const holes = walls.filter((w) => HOLE_KINDS.has(w.kind));
  const result: WallBlock[] = [];
  for (const wall of walls) {
    if (HOLE_KINDS.has(wall.kind)) {
      result.push(wall);
      continue;
    }
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.01) continue;
    const u = { x: dx / length, y: dy / length };
    const along = (p: Point) => (p.x - wall.start.x) * u.x + (p.y - wall.start.y) * u.y;
    const across = (p: Point) => Math.abs((p.x - wall.start.x) * -u.y + (p.y - wall.start.y) * u.x);
    const reach = wall.thickness / 2 + 0.2;
    const top = wall.bottom + wall.height;
    const cuts = holes
      .filter((h) => h.floorId === wall.floorId && across(h.start) < reach && across(h.end) < reach)
      .map((h) => {
        const a = Math.max(0, Math.min(along(h.start), along(h.end)));
        const b = Math.min(length, Math.max(along(h.start), along(h.end)));
        return {
          a,
          b,
          bottom: Math.max(wall.bottom, h.bottom),
          top: Math.min(top, h.bottom + h.height),
        };
      })
      .filter((c) => c.b - c.a > 0.05 && c.top > c.bottom)
      .sort((p, q) => p.a - q.a);
    if (cuts.length === 0) {
      result.push(wall);
      continue;
    }
    const at = (t: number): Point => ({ x: wall.start.x + u.x * t, y: wall.start.y + u.y * t });
    let n = 0;
    const piece = (a: number, b: number, bottom: number, height: number) => {
      if (b - a < 0.01 || height < 0.01) return;
      result.push({
        ...wall,
        id: `${wall.id}:${String(n++)}`,
        start: at(a),
        end: at(b),
        bottom,
        height,
      });
    };
    let from = 0;
    for (const c of cuts) {
      if (c.a < from) continue; // overlapping openings: keep the first
      piece(from, c.a, wall.bottom, wall.height);
      piece(c.a, c.b, wall.bottom, c.bottom - wall.bottom);
      piece(c.a, c.b, c.top, top - c.top);
      from = c.b;
    }
    piece(from, length, wall.bottom, wall.height);
  }
  return result;
}

function boundsOf(floors: readonly SceneFloor[], areas: readonly FloorArea[]): Bounds {
  const points = areas.flatMap((a) => a.outline);
  const xs = points.map((p) => p.x);
  const zs = points.map((p) => p.y);
  const levels = floors.map((f) => f.elevation);
  const any = points.length > 0;
  return {
    minX: any ? Math.min(...xs) : 0,
    maxX: any ? Math.max(...xs) : 10,
    minZ: any ? Math.min(...zs) : 0,
    maxZ: any ? Math.max(...zs) : 10,
    minY: levels.length > 0 ? Math.min(...levels) : 0,
    maxY: (levels.length > 0 ? Math.max(...levels) : 0) + STOREY_HEIGHT,
  };
}

/** Widens the bounds so the further buildings on the plot are in the picture too. */
function withPlot(bounds: Bounds, plot: readonly PlotBlock[]): Bounds {
  const points = plot.flatMap((b) => b.outline);
  if (points.length === 0) return bounds;
  return {
    minX: Math.min(bounds.minX, ...points.map((p) => p.x)),
    maxX: Math.max(bounds.maxX, ...points.map((p) => p.x)),
    minZ: Math.min(bounds.minZ, ...points.map((p) => p.y)),
    maxZ: Math.max(bounds.maxZ, ...points.map((p) => p.y)),
    minY: bounds.minY,
    maxY: Math.max(bounds.maxY, ...plot.map((b) => b.height)),
  };
}

/** The parts of the scene that are visible when looking at one floor from above. */
export function visibleUpTo<T extends { floorId: string }>(
  scene: HouseScene,
  items: readonly T[],
  level: number | null,
): T[] {
  if (level === null) return [...items];
  const shown = new Set(scene.floors.filter((f) => f.level <= level).map((f) => f.id));
  return items.filter((item) => shown.has(item.floorId));
}

/**
 * The roof over the building outline (#101), on the box around the outline
 * along the house's axes: the ridge runs between the gable ends. Floors under
 * the roof sit inside it; without them the roof gets a usual pitch.
 */
interface RoofFrame {
  readonly shape: RoofShape;
  /** Along the ridge, and across it. */
  readonly u: Point;
  readonly v: Point;
  readonly u0: number;
  readonly u1: number;
  readonly v0: number;
  readonly v1: number;
  /** Height of the eaves above the ground floor, and of the ridge above the eaves. */
  readonly base: number;
  readonly rise: number;
}

function roofFrame(site: Site, floors: readonly SceneFloor[]): RoofFrame | undefined {
  const shape = roofShapeOf(site.roof) ?? "gabled";
  const outline = site.outline;
  if (outline.length < 3) return undefined;
  const above = floors.filter((f) => f.level >= 0);
  const inRoof = above.filter((f) => f.underRoof);
  const firstInRoof = inRoof[0];
  const top = above[above.length - 1];
  const base = firstInRoof
    ? firstInRoof.elevation + KNEE_WALL
    : (top?.elevation ?? 0) + STOREY_HEIGHT;

  // The ridge direction: from one gable end to the other.
  const sides = (site.facades ?? []).filter((f) => f.length >= 2);
  const ends = site.gables
    ? sides.filter((f) => site.gables?.includes(f.index))
    : (gableChoices(outline, sides)?.[0] ?? []);
  const endNormal = ends[0] ? sideNormal(outline, ends[0]) : undefined;
  const u = endNormal ?? longestEdge(outline);
  const v = { x: -u.y, y: u.x };
  const us = outline.map((p) => p.x * u.x + p.y * u.y);
  const vs = outline.map((p) => p.x * v.x + p.y * v.y);
  const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  const half = (v1 - v0) / 2;
  const rise =
    shape === "flat"
      ? 0.3
      : inRoof.length > 0
        ? inRoof.length * STOREY_HEIGHT - KNEE_WALL + 0.6
        : Math.max(1.5, half * PITCH);
  return { shape, u, v, u0, u1, v0, v1, base, rise };
}

/**
 * The part of an outline that fits under the roof at a height above the
 * ground floor: floors high up in a pitched roof are narrower than the house.
 */
export function underRoof(outline: readonly Point[], frame: RoofFrame, height: number): Point[] {
  const { shape, u, v, u0, u1, v0, v1, base, rise } = frame;
  const f = Math.min(1, Math.max(0, (height - base) / rise));
  if (shape === "flat" || f === 0) return [...outline];
  const vm = (v0 + v1) / 2;
  const half = (v1 - v0) / 2;
  const inset = Math.min(half, (u1 - u0) / 2);
  // Limits along u and v at this height, by roof shape.
  let [ua, ub] = [u0, u1];
  const va = shape === "skillion" ? v0 : vm - half * (1 - f);
  const vb = shape === "skillion" ? v1 - (v1 - v0) * f : vm + half * (1 - f);
  if (shape === "hipped") {
    ua = u0 + inset * f;
    ub = u1 - inset * f;
  } else if (shape === "pyramidal") {
    const um = (u0 + u1) / 2;
    ua = u0 + (um - u0) * f;
    ub = u1 - (u1 - um) * f;
  }
  let clipped: Point[] = [...outline];
  const keep = (axis: Point, limit: number, below: boolean) => {
    const side = (p: Point) => (p.x * axis.x + p.y * axis.y - limit) * (below ? -1 : 1);
    const result: Point[] = [];
    clipped.forEach((p, i) => {
      const q = clipped[(i + 1) % clipped.length] ?? p;
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) result.push(p);
      if (sp * sq < 0) {
        const t = sp / (sp - sq);
        result.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      }
    });
    clipped = result;
  };
  keep(v, va, false);
  keep(v, vb, true);
  keep(u, ua, false);
  keep(u, ub, true);
  return clipped;
}

export function roofMesh(site: Site, floors: readonly SceneFloor[]): RoofMesh | undefined {
  const frame = roofFrame(site, floors);
  if (!frame) return undefined;
  const { shape, u, v, u0, u1, v0, v1, base, rise } = frame;
  const half = (v1 - v0) / 2;
  const at = (a: number, b: number, height: number): Vertex => ({
    x: a * u.x + b * v.x,
    y: base + height,
    z: a * u.y + b * v.y,
  });
  const vm = (v0 + v1) / 2;
  const um = (u0 + u1) / 2;
  const quad = (a: Vertex, b: Vertex, c: Vertex, d: Vertex): [Vertex, Vertex, Vertex][] => [
    [a, b, c],
    [a, c, d],
  ];
  const corners = [at(u0, v0, 0), at(u1, v0, 0), at(u1, v1, 0), at(u0, v1, 0)] as const;
  const [a, b, c, d] = corners;
  let triangles: [Vertex, Vertex, Vertex][];
  switch (shape) {
    case "flat":
      triangles = quad(at(u0, v0, rise), at(u1, v0, rise), at(u1, v1, rise), at(u0, v1, rise));
      break;
    case "pyramidal": {
      const apex = at(um, vm, rise);
      triangles = [
        [a, b, apex],
        [b, c, apex],
        [c, d, apex],
        [d, a, apex],
      ];
      break;
    }
    case "hipped": {
      const inset = Math.min(half, (u1 - u0) / 2);
      const r0 = at(u0 + inset, vm, rise);
      const r1 = at(u1 - inset, vm, rise);
      triangles = [...quad(a, b, r1, r0), ...quad(c, d, r0, r1), [b, c, r1], [d, a, r0]];
      break;
    }
    case "skillion": {
      const high0 = at(u0, v0, rise);
      const high1 = at(u1, v0, rise);
      triangles = [
        ...quad(high0, high1, c, d),
        ...quad(a, b, high1, high0),
        [a, high0, d],
        [b, c, high1],
      ];
      break;
    }
    default: {
      // Gabled; half-hipped and mansard roofs are drawn like it for now.
      const r0 = at(u0, vm, rise);
      const r1 = at(u1, vm, rise);
      triangles = [...quad(a, b, r1, r0), ...quad(c, d, r0, r1), [d, a, r0], [b, c, r1]];
    }
  }
  return { shape, triangles };
}

function longestEdge(outline: readonly Point[]): Point {
  let best = { x: 1, y: 0 };
  let length = 0;
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length] ?? p;
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    if (l > length) {
      length = l;
      best = { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
    }
  });
  return best;
}

/** The part of an outline along its long axis, from one end: a basement under part of the house. */
export function partOf(outline: readonly Point[], share: number): Point[] {
  const axis = longestEdge(outline);
  const along = outline.map((p) => p.x * axis.x + p.y * axis.y);
  const start = Math.min(...along);
  const limit = start + (Math.max(...along) - start) * share;
  const result: Point[] = [];
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length] ?? p;
    const sp = limit - (p.x * axis.x + p.y * axis.y);
    const sq = limit - (q.x * axis.x + q.y * axis.y);
    if (sp >= 0) result.push(p);
    if (sp * sq < 0) {
      const t = sp / (sp - sq);
      result.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  });
  return result;
}

/** A square of ground around the house, a few metres wider on every side. */
function groundAround(
  shell: readonly Point[],
  plot: readonly PlotBlock[] = [],
): { outline: Point[]; hole: Point[] } {
  const box = boundingRect([...shell, ...plot.flatMap((b) => b.outline)]);
  const margin = Math.max(6, Math.max(box.width, box.depth) * 0.6);
  const [x0, y0] = [box.x - margin, box.y - margin];
  const [x1, y1] = [box.x + box.width + margin, box.y + box.depth + margin];
  return {
    outline: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
    hole: [...shell],
  };
}
