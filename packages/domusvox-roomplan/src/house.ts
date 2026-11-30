/**
 * Brings scanned rooms into a DomusVox house: one room, or a whole flat from a
 * multi-room scan. Rescans are in rescan.ts, rooms scanned one by one in combine.ts.
 */
import {
  boundingRect,
  floorExtent,
  type Furniture,
  type House,
  type LocalizedName,
  type Opening,
  type Point,
  type Room,
  type RoomUse,
  type Wall,
} from "@domusvox/core";
import { mm, rotate } from "./geometry.ts";
import type { RoomPlanImport, ScanRoom } from "./roomplan.ts";

export interface PlaceOptions {
  /** Top left corner of the scan on the floor plan. */
  readonly at: Point;
  /** Turns the scan clockwise in steps of 90 degrees. */
  readonly quarterTurns?: number;
}

/** Turns points by quarter turns and moves them so their top left corner lands on `at`. */
function placement(points: readonly Point[], { at, quarterTurns = 0 }: PlaceOptions) {
  const turns = ((Math.round(quarterTurns) % 4) + 4) % 4;
  const turn = (p: Point) => rotate(p, (turns * Math.PI) / 2);
  const box = boundingRect(points.length > 0 ? points.map(turn) : [{ x: 0, y: 0 }]);
  return (p: Point): Point => {
    const q = turn(p);
    return { x: mm(q.x - box.x + at.x), y: mm(q.y - box.y + at.y) };
  };
}

/** The room's turn from its scan frame after `quarterTurns` more, in degrees clockwise. */
export function turnAfter(turn: number | undefined, degrees: number): { scanTurn?: number } {
  if (turn === undefined) return {};
  return { scanTurn: mm((((turn + degrees) % 360) + 360) % 360) };
}

function mapRoom(room: ScanRoom, move: (p: Point) => Point): ScanRoom {
  return {
    ...room,
    outline: room.outline.map(move),
    walls: room.walls.map((w) => ({ ...w, start: move(w.start), end: move(w.end) })),
    openings: room.openings.map((o) => ({ ...o, start: move(o.start), end: move(o.end) })),
    objects: room.objects.map((o) => ({ ...o, footprint: o.footprint.map(move) })),
  };
}

/** Turns and moves all points of a scanned room. */
export function placeScanRoom(room: ScanRoom, options: PlaceOptions): ScanRoom {
  return mapRoom(room, placement(room.outline, options));
}

/** The walls and openings of a placed scan as house parts, with ids prefixed by the room id. */
export function scanParts(room: ScanRoom, roomId: string, floorId: string) {
  const id = (scanId: string) => `${roomId}-${scanId}`;
  const walls: Wall[] = room.walls.map((w) => ({
    id: id(w.id),
    floorId,
    roomIds: [roomId],
    start: w.start,
    end: w.end,
    ...(w.thickness > 0 ? { thickness: w.thickness } : {}),
    height: w.height,
  }));
  const openings: Opening[] = room.openings.map((o) => ({
    id: id(o.id),
    floorId,
    kind: o.kind,
    ...(o.wallId ? { wallId: id(o.wallId) } : {}),
    roomIds: [roomId],
    start: o.start,
    end: o.end,
    height: o.height,
    ...(o.kind === "door" ? {} : { sillHeight: o.sillHeight }),
  }));
  return { walls, openings };
}

/** What a room is used for, from the room type RoomPlan recognised (#115). */
export const ROOM_LABEL_USES: Readonly<Record<string, RoomUse>> = {
  bathroom: "bathroom",
  bedroom: "bedroom",
  diningRoom: "dining",
  hallway: "hallway",
  kitchen: "kitchen",
  livingRoom: "living",
  office: "office",
};

/** "Washer dryer", "WasherDryer" or "washer_dryer" → "washerDryer". */
export function furnitureCategory(category: string): string {
  const words = category
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
  const [first = "object", ...rest] = words;
  const word = first + rest.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("");
  return /^[a-z]/.test(word) ? word : `object${word}`;
}

const slug = (id: string) =>
  id
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "object";

/** The furniture of a placed scan as blocks of the house, with ids prefixed by the room id. */
export function scanFurniture(
  room: ScanRoom,
  roomId: string,
  idFor: (scanId: string) => string = (scanId) => `${roomId}-${slug(scanId)}`,
): Furniture[] {
  return room.objects
    .filter((o) => o.footprint.length >= 3 && o.height > 0)
    .map((o) => ({
      id: idFor(o.id),
      roomId,
      category: furnitureCategory(o.category),
      footprint: o.footprint,
      height: o.height,
    }));
}

export interface AddScannedRoom {
  readonly floorId: string;
  readonly roomId: string;
  readonly name: LocalizedName;
  /** Where to put it; by default to the right of the rooms on that floor. */
  readonly at?: Point;
  readonly quarterTurns?: number;
}

/** Adds a scanned room with its walls, doors and windows to the house. */
export function addScannedRoom(house: House, scan: ScanRoom, options: AddScannedRoom): House {
  if (house.apartment.rooms.some((r) => r.id === options.roomId)) {
    throw new Error(`A room with the id "${options.roomId}" already exists.`);
  }
  const extent = floorExtent(house, options.floorId);
  const at = options.at ?? { x: extent.width > 0 ? extent.width + 1 : 0, y: 0 };
  const placed = placeScanRoom(scan, { at, quarterTurns: options.quarterTurns ?? 0 });
  const room: Room = {
    id: options.roomId,
    floorId: options.floorId,
    name: options.name,
    ...(scan.label && ROOM_LABEL_USES[scan.label] ? { use: ROOM_LABEL_USES[scan.label] } : {}),
    area: boundingRect(placed.outline),
    outline: placed.outline,
    ...turnAfter(scan.turn, 90 * Math.round(options.quarterTurns ?? 0)),
  };
  const { walls, openings } = scanParts(placed, room.id, room.floorId);
  const furniture = scanFurniture(placed, room.id);
  return {
    ...house,
    apartment: {
      ...house.apartment,
      rooms: [...house.apartment.rooms, room],
      walls: [...(house.apartment.walls ?? []), ...walls],
      openings: [...(house.apartment.openings ?? []), ...openings],
      ...(furniture.length > 0 || house.apartment.furniture
        ? { furniture: [...(house.apartment.furniture ?? []), ...furniture] }
        : {}),
    },
  };
}

/** Names for the room types RoomPlan and Polycam recognise (plus hallway), in English and German. */
export const ROOM_LABEL_NAMES: Readonly<Record<string, { en: string; de: string }>> = {
  bathroom: { en: "Bathroom", de: "Bad" },
  bedroom: { en: "Bedroom", de: "Schlafzimmer" },
  diningRoom: { en: "Dining room", de: "Esszimmer" },
  hallway: { en: "Hallway", de: "Flur" },
  kitchen: { en: "Kitchen", de: "Küche" },
  livingRoom: { en: "Living room", de: "Wohnzimmer" },
  office: { en: "Office", de: "Arbeitszimmer" },
};

export interface AddScan {
  readonly floorId: string;
  /** Where to put the scan's top left corner; by default to the right of the rooms on that floor. */
  readonly at?: Point;
  readonly quarterTurns?: number;
}

/**
 * Adds every room of a scan to the house (e.g. a whole flat from a multi-room
 * export). Walls and doors between two rooms appear once, with both rooms.
 * Rooms are named after their RoomPlan label; unknown ones are numbered.
 */
export function addScan(house: House, scan: RoomPlanImport, options: AddScan): House {
  const extent = floorExtent(house, options.floorId);
  const at = options.at ?? { x: extent.width > 0 ? extent.width + 1 : 0, y: 0 };
  // One transform for all rooms, so they keep their positions to each other.
  const move = placement(
    scan.rooms.flatMap((r) => r.outline),
    { at, quarterTurns: options.quarterTurns ?? 0 },
  );
  const taken = new Set([
    ...house.apartment.rooms.map((r) => r.id),
    ...(house.apartment.walls ?? []).map((w) => w.id),
    ...(house.apartment.openings ?? []).map((o) => o.id),
    ...house.household.devices.map((d) => d.id),
    ...(house.apartment.furniture ?? []).map((f) => f.id),
  ]);
  const fresh = (base: string): string => {
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    taken.add(id);
    return id;
  };
  let unnamed = 0;
  const rooms: Room[] = [];
  const furniture: Furniture[] = [];
  const walls = new Map<string, Wall>();
  const openings = new Map<string, Opening>();
  const partId = new Map<string, string>();
  const idFor = (scanId: string) => {
    const known = partId.get(scanId);
    if (known) return known;
    const id = fresh(scanId);
    partId.set(scanId, id);
    return id;
  };
  for (const original of scan.rooms) {
    const placed = mapRoom(original, move);
    const id = fresh(original.id);
    const label = original.label ? ROOM_LABEL_NAMES[original.label] : undefined;
    unnamed += label ? 0 : 1;
    rooms.push({
      id,
      floorId: options.floorId,
      name: label ?? { en: `Room ${unnamed}`, de: `Raum ${unnamed}` },
      ...(original.label && ROOM_LABEL_USES[original.label]
        ? { use: ROOM_LABEL_USES[original.label] }
        : {}),
      area: boundingRect(placed.outline),
      outline: placed.outline,
      ...turnAfter(original.turn, 90 * Math.round(options.quarterTurns ?? 0)),
    });
    furniture.push(...scanFurniture(placed, id, (scanId) => fresh(`${id}-${slug(scanId)}`)));
    for (const w of placed.walls) {
      const wallId = idFor(w.id);
      const existing = walls.get(wallId);
      walls.set(wallId, {
        id: wallId,
        floorId: options.floorId,
        roomIds: [...(existing?.roomIds ?? []), id],
        start: w.start,
        end: w.end,
        ...(w.thickness > 0 ? { thickness: w.thickness } : {}),
        height: w.height,
      });
    }
    for (const o of placed.openings) {
      const openingId = idFor(o.id);
      const existing = openings.get(openingId);
      openings.set(openingId, {
        id: openingId,
        floorId: options.floorId,
        kind: o.kind,
        ...(o.wallId ? { wallId: idFor(o.wallId) } : {}),
        roomIds: [...(existing?.roomIds ?? []), id],
        start: o.start,
        end: o.end,
        height: o.height,
        ...(o.kind === "door" ? {} : { sillHeight: o.sillHeight }),
      });
    }
  }
  // An opening may name a wall that bounds none of the rooms; keep the reference valid.
  const finalOpenings = [...openings.values()].map((o): Opening => {
    if (!o.wallId || walls.has(o.wallId)) return o;
    const rest: { -readonly [K in keyof Opening]?: Opening[K] } = { ...o };
    delete rest.wallId;
    return rest as Opening;
  });
  return {
    ...house,
    apartment: {
      ...house.apartment,
      rooms: [...house.apartment.rooms, ...rooms],
      walls: [...(house.apartment.walls ?? []), ...walls.values()],
      openings: [...(house.apartment.openings ?? []), ...finalOpenings],
      ...(furniture.length > 0 || house.apartment.furniture
        ? { furniture: [...(house.apartment.furniture ?? []), ...furniture] }
        : {}),
    },
  };
}
