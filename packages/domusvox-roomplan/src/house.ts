/**
 * Brings a scanned room into a DomusVox house: as a new room, or as a rescan
 * that replaces one room and keeps its id, name and devices (issue #40).
 */
import {
  boundingRect,
  floorExtent,
  roomOutline,
  type House,
  type LocalizedName,
  type Opening,
  type Point,
  type Room,
  type Wall,
} from "@domusvox/core";
import { distance, mm, rotate } from "./geometry.ts";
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

function partsOf(room: ScanRoom, roomId: string, floorId: string) {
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
    area: boundingRect(placed.outline),
    outline: placed.outline,
  };
  const { walls, openings } = partsOf(placed, room.id, room.floorId);
  return {
    ...house,
    apartment: {
      ...house.apartment,
      rooms: [...house.apartment.rooms, room],
      walls: [...(house.apartment.walls ?? []), ...walls],
      openings: [...(house.apartment.openings ?? []), ...openings],
    },
  };
}

const centre = (points: readonly Point[]): Point => {
  const box = boundingRect(points);
  return { x: box.x + box.width / 2, y: box.y + box.depth / 2 };
};

/** How far apart two outlines are: each corner to the nearest corner of the other, both ways. */
function outlineGap(a: readonly Point[], b: readonly Point[]): number {
  const oneWay = (from: readonly Point[], to: readonly Point[]) =>
    from.reduce((sum, p) => sum + Math.min(...to.map((q) => distance(p, q))), 0) / from.length;
  return oneWay(a, b) + oneWay(b, a);
}

/**
 * Finds where a new scan of a room fits best onto the old room: tries the four
 * quarter turns and centres the outlines on each other.
 */
export function fitScanToRoom(scan: ScanRoom, old: readonly Point[]): PlaceOptions {
  const target = centre(old);
  let best: { options: PlaceOptions; gap: number } | undefined;
  for (let quarterTurns = 0; quarterTurns < 4; quarterTurns++) {
    const probe = placeScanRoom(scan, { at: { x: 0, y: 0 }, quarterTurns });
    const c = centre(probe.outline);
    const at = { x: mm(target.x - c.x), y: mm(target.y - c.y) };
    const moved = probe.outline.map((p) => ({ x: p.x + at.x, y: p.y + at.y }));
    const gap = outlineGap(moved, old);
    if (!best || gap < best.gap - 1e-9) best = { options: { at, quarterTurns }, gap };
  }
  return best?.options ?? { at: { x: 0, y: 0 } };
}

export interface RescanChanges {
  readonly areaBefore: number;
  readonly areaAfter: number;
  /** Difference in the number of doors, windows and openings (new minus old). */
  readonly doors: number;
  readonly windows: number;
  readonly openings: number;
  /** How far the new outline is from the old one on average, in metres. */
  readonly fit: number;
}

const polygonArea = (points: readonly Point[]): number =>
  Math.abs(
    points.reduce((sum, p, i) => {
      const q = points[(i + 1) % points.length] ?? p;
      return sum + p.x * q.y - q.x * p.y;
    }, 0),
  ) / 2;

/**
 * Replaces one room with a new scan of it. The room keeps its id, name and
 * devices; its outline, walls, doors and windows come from the new scan.
 * Walls shared with other rooms stay. Returns what changed, for the person to confirm.
 */
export function rescanRoom(
  house: House,
  roomId: string,
  scan: ScanRoom,
  placement?: PlaceOptions,
): { house: House; changes: RescanChanges } {
  const old = house.apartment.rooms.find((r) => r.id === roomId);
  if (!old) throw new Error(`There is no room with the id "${roomId}".`);
  const oldOutline = roomOutline(old);
  const placed = placeScanRoom(scan, placement ?? fitScanToRoom(scan, oldOutline));
  const room: Room = { ...old, area: boundingRect(placed.outline), outline: placed.outline };
  const own = (part: { roomIds: readonly string[] }) =>
    part.roomIds.length === 1 && part.roomIds[0] === roomId;
  const oldOpenings = (house.apartment.openings ?? []).filter(own);
  const { walls, openings } = partsOf(placed, roomId, old.floorId);
  const count = (list: readonly Opening[], kind: Opening["kind"]) =>
    list.filter((o) => o.kind === kind).length;
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    house: {
      ...house,
      apartment: {
        ...house.apartment,
        rooms: house.apartment.rooms.map((r) => (r.id === roomId ? room : r)),
        walls: [...(house.apartment.walls ?? []).filter((w) => !own(w)), ...walls],
        openings: [...(house.apartment.openings ?? []).filter((o) => !own(o)), ...openings],
      },
    },
    changes: {
      areaBefore: round(polygonArea(oldOutline)),
      areaAfter: round(polygonArea(placed.outline)),
      doors: count(openings, "door") - count(oldOpenings, "door"),
      windows: count(openings, "window") - count(oldOpenings, "window"),
      openings: count(openings, "opening") - count(oldOpenings, "opening"),
      fit: round(outlineGap(placed.outline, oldOutline) / 2),
    },
  };
}

/** Names for the room types RoomPlan recognises, in English and German. */
export const ROOM_LABEL_NAMES: Readonly<Record<string, { en: string; de: string }>> = {
  bathroom: { en: "Bathroom", de: "Bad" },
  bedroom: { en: "Bedroom", de: "Schlafzimmer" },
  diningRoom: { en: "Dining room", de: "Esszimmer" },
  kitchen: { en: "Kitchen", de: "Küche" },
  livingRoom: { en: "Living room", de: "Wohnzimmer" },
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
  ]);
  const fresh = (base: string): string => {
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    taken.add(id);
    return id;
  };
  let unnamed = 0;
  const rooms: Room[] = [];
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
      area: boundingRect(placed.outline),
      outline: placed.outline,
    });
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
    },
  };
}
