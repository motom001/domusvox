/**
 * Rooms in everyday words (#62): "the bedroom upstairs with two windows to the
 * street" instead of "the northern room" or a room number. This module picks
 * what tells a room apart best; the words themselves come from the
 * presentation layer, so every language can build its own sentence.
 */

import { roomOutline, type House, type Opening, type Room, type RoomUse } from "./model.ts";
import { hasGarden, type FacadeKind } from "./facade.ts";
import { COMPASS, compassOf, pointInPolygon, type Compass } from "./site.ts";

/**
 * Which side of the house a window looks out to: the street, the garden or the
 * back (the side opposite the street, "garden" when the house has one), or a
 * compass direction when nothing else is known.
 */
export type RoomSide = "street" | "garden" | "back" | Compass;

/** What can be said about a room without a name or a number. */
export interface RoomTraits {
  readonly roomId: string;
  readonly use?: RoomUse;
  readonly floorId: string;
  readonly windows: number;
  /** The side most of the room's windows face; missing for rooms without windows. */
  readonly side?: RoomSide;
  /** A door from this room straight to the outside (front door, terrace door). */
  readonly outsideDoor: boolean;
}

/** The clues that are enough to tell a room apart, in the order people usually say them. */
export const ROOM_CLUES = ["floor", "side", "windows", "outsideDoor"] as const;
export type RoomClue = (typeof ROOM_CLUES)[number];

export interface RoomDescription extends RoomTraits {
  /** The clues worth saying; empty when the use alone is clear (the only kitchen). */
  readonly clues: readonly RoomClue[];
  /** False when even all clues together fit another room as well. */
  readonly unique: boolean;
}

/**
 * Direction an opening faces outwards, in degrees (0 north, 90 east, 180 south),
 * seen from the room it belongs to. The plan is taken as north up.
 */
export function openingBearing(opening: Opening, room: Room): number {
  const dx = opening.end.x - opening.start.x;
  const dy = opening.end.y - opening.start.y;
  const length = Math.hypot(dx, dy) || 1;
  const mid = {
    x: (opening.start.x + opening.end.x) / 2,
    y: (opening.start.y + opening.end.y) / 2,
  };
  let n = { x: -dy / length, y: dx / length };
  // Outwards is the side away from the room.
  if (pointInPolygon({ x: mid.x + n.x * 0.3, y: mid.y + n.y * 0.3 }, roomOutline(room))) {
    n = { x: -n.x, y: -n.y };
  }
  // Plan y grows to the south, so north is -y.
  return ((Math.atan2(n.x, -n.y) * 180) / Math.PI + 360) % 360;
}

const bearingOf = (compass: Compass) => COMPASS.indexOf(compass) * 45;
const angle = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/** The side of the house a bearing looks out to, using the street side where it is known. */
export function sideOf(house: House, bearing: number): RoomSide {
  const facades = house.building.site?.facades ?? [];
  const facing = (kind: FacadeKind) =>
    facades.filter((f) => f.kind === kind).map((f) => bearingOf(f.facing));
  const streets = facing("street");
  if (streets.some((s) => angle(s, bearing) < 45)) return "street";
  if (streets.some((s) => angle(s, bearing) > 135)) {
    return hasGarden(house.building.site?.outdoor) ? "garden" : "back";
  }
  return compassOf(bearing);
}

/** What is known about each room of the apartment, from its use, floor, windows and doors. */
export function roomTraits(house: House): RoomTraits[] {
  const openings = house.apartment.openings ?? [];
  return house.apartment.rooms.map((room) => {
    const own = openings.filter((o) => o.roomIds.includes(room.id));
    const windows = own.filter((o) => o.kind === "window");
    const sides = new Map<RoomSide, number>();
    for (const w of windows) {
      const side = sideOf(house, openingBearing(w, room));
      sides.set(side, (sides.get(side) ?? 0) + 1);
    }
    const side = [...sides.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return {
      roomId: room.id,
      ...(room.use ? { use: room.use } : {}),
      floorId: room.floorId,
      windows: windows.length,
      ...(side ? { side } : {}),
      outsideDoor: own.some((o) => o.kind === "door" && o.roomIds.length === 1),
    };
  });
}

const sameOn = (a: RoomTraits, b: RoomTraits, clue: RoomClue): boolean => {
  switch (clue) {
    case "floor":
      return a.floorId === b.floorId;
    case "side":
      return a.side === b.side;
    case "windows":
      return a.windows === b.windows;
    case "outsideDoor":
      return a.outsideDoor === b.outsideDoor;
  }
};

/** Every set of clues, fewest first, and within one size in the order people say them. */
const CLUE_SETS: readonly (readonly RoomClue[])[] = (() => {
  const sets: RoomClue[][] = [];
  for (let mask = 0; mask < 1 << ROOM_CLUES.length; mask++) {
    sets.push(ROOM_CLUES.filter((_, i) => (mask & (1 << i)) !== 0));
  }
  return sets.sort((a, b) => a.length - b.length);
})();

/**
 * How to describe each room so that it cannot be mixed up: the room's use
 * plus as few clues as needed among the rooms of the same use (or among all
 * rooms without a use). "The kitchen" alone when there is one kitchen;
 * "the bedroom upstairs to the street" when there are two bedrooms.
 */
export function describeRooms(house: House): RoomDescription[] {
  const all = roomTraits(house);
  const floors = new Set(all.map((r) => r.floorId));
  return all.map((room) => {
    const others = all.filter((r) => r !== room && r.use === room.use);
    const usable = (clue: RoomClue) =>
      (clue !== "floor" || floors.size > 1) &&
      (clue !== "side" || room.side !== undefined) &&
      (clue !== "outsideDoor" || room.outsideDoor);
    const fits = (clues: readonly RoomClue[]) =>
      clues.every(usable) && others.every((o) => !clues.every((c) => sameOn(room, o, c)));
    const clues = CLUE_SETS.find(fits);
    return {
      ...room,
      clues: clues ?? ROOM_CLUES.filter(usable),
      unique: clues !== undefined,
    };
  });
}
