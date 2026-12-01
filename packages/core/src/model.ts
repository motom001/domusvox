/**
 * The DomusVox house model, version 0.1.
 *
 * The model has three levels with separate ownership (decision D25):
 * - building: the structure that stays (floors)
 * - apartment: the rooms of one home
 * - household: what belongs to the people living there (devices)
 *
 * Coordinates are in metres, measured from the top left corner of a floor
 * as seen on the floor plan (x to the right, y downwards).
 */

import type { ApartmentExtent } from "./extent.ts";
import type { Site } from "./site.ts";

export const HOUSE_SCHEMA = "domusvox.house/0.1";

/** A plain name, or a name per language code (e.g. { en: "Kitchen", de: "Küche" }). */
export type LocalizedName = string | Readonly<Record<string, string>>;

/**
 * What a floor is: a basement, a full floor, an attic under the roof (lived
 * in or not), or the small top loft in the roof ridge ("Spitzboden"), which is
 * a level of its own but not for living.
 */
export const FLOOR_KINDS = ["basement", "full", "attic", "attic-unused", "top-loft"] as const;
export type FloorKind = (typeof FLOOR_KINDS)[number];

export interface Floor {
  readonly id: string;
  readonly name: LocalizedName;
  /** 0 is the ground floor, negative numbers are basements. */
  readonly level: number;
  /** What the floor is; a full floor (or a basement below ground) if missing. */
  readonly kind?: FloorKind;
}

/** Whether people live on a floor: not in a basement, an unused attic or the top loft. */
export function isLivingFloor(floor: Floor): boolean {
  const kind = floor.kind ?? (floor.level < 0 ? "basement" : "full");
  return kind === "full" || kind === "attic";
}

/** Floors that sit inside the roof. */
export function isRoofFloor(floor: Floor): boolean {
  return floor.kind === "attic" || floor.kind === "attic-unused" || floor.kind === "top-loft";
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
}

/**
 * What a room is used for (#115), e.g. from the room type a scan app recognised.
 * It picks the floor (wood, tiles) in the 3D view and helps to describe the home.
 */
export const ROOM_USES = [
  "living",
  "dining",
  "kitchen",
  "bedroom",
  "children",
  "office",
  "bathroom",
  "toilet",
  "hallway",
  "laundry",
  "storage",
  "other",
] as const;
export type RoomUse = (typeof ROOM_USES)[number];

export interface Room {
  readonly id: string;
  readonly floorId: string;
  readonly name: LocalizedName;
  /** What the room is used for, if known. */
  readonly use?: RoomUse;
  /** The room as a rectangle; for other shapes the rectangle around the outline. */
  readonly area: Rect;
  /** The real floor outline, one point per corner (e.g. from a room scan). */
  readonly outline?: readonly Point[];
  /**
   * For a scanned room: how far the plan is turned from the scan app's own frame,
   * in degrees clockwise. Lets a compass direction from the scan app be checked
   * against the house outline later.
   */
  readonly scanTurn?: number;
}

/** A wall on the floor plan as its centre line. */
/**
 * A piece of furniture or a built-in appliance as a simple block: its footprint
 * on the floor plan and its height. No product, brand or colour (#115).
 */
export interface Furniture {
  readonly id: string;
  readonly roomId: string;
  /** What it is, in RoomPlan's words in lower camel case, e.g. "sofa", "bed", "storage", "washerDryer". */
  readonly category: string;
  /** Footprint corners on the floor plan, in metres. */
  readonly footprint: readonly Point[];
  /** Height in metres. */
  readonly height: number;
  /**
   * Optional: the element type from a package it shows, as "package:key", e.g.
   * "basis:sofa" (D50). Footprint and height stay the truth, so without the
   * package it is still drawn as a block.
   */
  readonly element?: string;
  /** Optional: the chosen variant of that element, e.g. "mirror" fronts (#203). */
  readonly variant?: string;
  /** Optional: chosen colour per slot of that element, slot → option key, e.g. { front: "oak" }. */
  readonly colours?: Readonly<Record<string, string>>;
}

export function furnitureInRoom(house: House, roomId: string): Furniture[] {
  return (house.apartment.furniture ?? []).filter((f) => f.roomId === roomId);
}

export interface Wall {
  readonly id: string;
  readonly floorId: string;
  /** The rooms this wall bounds (one, or two for a wall between rooms). */
  readonly roomIds: readonly string[];
  readonly start: Point;
  readonly end: Point;
  /** In metres; 0 or missing if unknown (room scans often do not measure it). */
  readonly thickness?: number;
  readonly height?: number;
}

export const OPENING_KINDS = ["door", "window", "opening"] as const;
/** A building part in a wall. Sensors on it are devices of kind "window" or "door". */
export type OpeningKind = (typeof OPENING_KINDS)[number];

export interface Opening {
  readonly id: string;
  readonly floorId: string;
  readonly kind: OpeningKind;
  /** The wall the opening sits in. */
  readonly wallId?: string;
  readonly roomIds: readonly string[];
  /** Both ends of the opening along its wall. */
  readonly start: Point;
  readonly end: Point;
  readonly height?: number;
  /** Height of the lower edge above the floor (windows). */
  readonly sillHeight?: number;
  /** Doors and windows: which end the hinge is at; the start if missing. */
  readonly hinge?: "start" | "end";
  /** Doors and windows: the side the leaf opens to, looking from start to end; left if missing. */
  readonly swing?: "left" | "right";
}

/**
 * What a device is. Windows and doors stand for their contact sensors,
 * shutters for roller shutters or blinds that move up and down.
 */
export const DEVICE_KINDS = ["light", "window", "door", "shutter", "temperature"] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

export interface Device {
  readonly id: string;
  readonly roomId: string;
  readonly kind: DeviceKind;
  readonly name: LocalizedName;
  /** Position on the floor plan in metres. Defaults to the room centre. */
  readonly position?: Point;
}

export interface House {
  readonly schema: typeof HOUSE_SCHEMA;
  readonly building: {
    readonly name: LocalizedName;
    readonly floors: readonly Floor[];
    /** Where the house stands and its outline, from public data (optional). */
    readonly site?: Site;
  };
  readonly apartment: {
    /** The floors this home spans; all floors of the building if missing (a whole house). */
    readonly floorIds?: readonly string[];
    /** Where on those floors the apartment lies, roughly; the whole floor if missing. */
    readonly extent?: ApartmentExtent;
    readonly rooms: readonly Room[];
    /** Walls and openings are optional; without them the plan shows rooms as shapes. */
    readonly walls?: readonly Wall[];
    readonly openings?: readonly Opening[];
    /** Furniture and built-in appliances, e.g. from a room scan; drawn as simple blocks. */
    readonly furniture?: readonly Furniture[];
  };
  readonly household: {
    readonly devices: readonly Device[];
  };
}

/** Returns the name in the requested language, falling back to English, then to any name. */
export function localize(name: LocalizedName, language: string): string {
  if (typeof name === "string") return name;
  return name[language] ?? name.en ?? Object.values(name)[0] ?? "";
}

export function roomsOnFloor(house: House, floorId: string): Room[] {
  return house.apartment.rooms.filter((room) => room.floorId === floorId);
}

export function devicesInRoom(house: House, roomId: string): Device[] {
  return house.household.devices.filter((device) => device.roomId === roomId);
}

/** Floors sorted from the top down, as people read a house. */
export function floorsTopDown(house: House): Floor[] {
  return [...house.building.floors].sort((a, b) => b.level - a.level);
}

/** The extent of all rooms on a floor, used to scale the floor plan. */
export function floorExtent(house: House, floorId: string): { width: number; depth: number } {
  let width = 0;
  let depth = 0;
  for (const room of roomsOnFloor(house, floorId)) {
    width = Math.max(width, room.area.x + room.area.width);
    depth = Math.max(depth, room.area.y + room.area.depth);
  }
  return { width, depth };
}

/** Position of a device on the floor plan; the room centre if none is set. */
export function devicePosition(house: House, device: Device): Point {
  if (device.position) return device.position;
  const room = house.apartment.rooms.find((r) => r.id === device.roomId);
  if (!room) return { x: 0, y: 0 };
  return { x: room.area.x + room.area.width / 2, y: room.area.y + room.area.depth / 2 };
}

/** The outline of a room: its real shape, or the corners of its rectangle. */
export function roomOutline(room: Room): readonly Point[] {
  if (room.outline && room.outline.length >= 3) return room.outline;
  const { x, y, width, depth } = room.area;
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + depth },
    { x, y: y + depth },
  ];
}

/** The rectangle around a set of points, e.g. to derive Room.area from an outline. */
export function boundingRect(points: readonly Point[]): Rect {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, depth: Math.max(...ys) - y };
}

export function wallsOnFloor(house: House, floorId: string): Wall[] {
  return (house.apartment.walls ?? []).filter((wall) => wall.floorId === floorId);
}

export function openingsOnFloor(house: House, floorId: string): Opening[] {
  return (house.apartment.openings ?? []).filter((opening) => opening.floorId === floorId);
}
