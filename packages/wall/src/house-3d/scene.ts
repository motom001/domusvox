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
  boundingRect,
  devicePosition,
  openingsOnFloor,
  polygonArea,
  roomOutline,
  roomsOnFloor,
  wallsOnFloor,
  type DeviceKind,
  type DeviceStates,
  type Floor,
  type House,
  type OpeningKind,
  type Point,
} from "@domusvox/core";

/** Height of one storey from floor to floor, if the model does not say otherwise. */
export const STOREY_HEIGHT = 3;
/** Clear room height, as RoomPlan usually measures it. */
export const ROOM_HEIGHT = 2.5;
/** Inner walls drawn from room outlines (half a wall on each side). */
export const ROOM_WALL = 0.1;
/** Outer walls of the building outline from public data. */
export const SHELL_WALL = 0.3;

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
  /** Whether the building outline comes from public data (otherwise from the rooms). */
  readonly hasShell: boolean;
  readonly bounds: Bounds;
}

const MARKER_HEIGHT: Readonly<Record<DeviceKind, number>> = {
  light: 2.3,
  window: 1.4,
  door: 1.1,
  shutter: 2.1,
  temperature: 1.5,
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
      return "on";
    default:
      return "unknown";
  }
}

function floorsBottomUp(house: House): Floor[] {
  return [...house.building.floors].sort((a, b) => a.level - b.level);
}

/** Turns the house model and the current device states into what the 3D preview draws. */
export function buildHouseScene(house: House, states: DeviceStates): HouseScene {
  const floors = floorsBottomUp(house).map((floor) => ({
    id: floor.id,
    level: floor.level,
    elevation: floor.level * STOREY_HEIGHT,
  }));
  const shell = house.building.site?.outline;
  const hasShell = !!shell && shell.length >= 3;
  const areas: FloorArea[] = [];
  const walls: WallBlock[] = [];
  const markers: Marker[] = [];
  const labels: RoomLabel[] = [];

  const lightOn = (roomId: string) =>
    house.household.devices.some(
      (d) => d.roomId === roomId && d.kind === "light" && markerState(states, d.id) === "on",
    );

  for (const floor of floors) {
    const rooms = roomsOnFloor(house, floor.id);
    const base = floor.elevation;

    if (hasShell) {
      areas.push({
        id: `${floor.id}:slab`,
        floorId: floor.id,
        outline: shell,
        top: base,
        lit: false,
      });
      wallsAlong(shell, SHELL_WALL).forEach(([start, end], i) => {
        walls.push({
          id: `${floor.id}:shell-${String(i)}`,
          floorId: floor.id,
          kind: "shell",
          start,
          end,
          bottom: base,
          height: STOREY_HEIGHT,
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
      });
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

  return { floors, areas, walls, markers, labels, hasShell, bounds: boundsOf(floors, areas) };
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
