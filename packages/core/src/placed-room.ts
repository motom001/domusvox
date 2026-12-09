import {
  roomOutline,
  type Device,
  type Furniture,
  type House,
  type Point,
  type Room,
} from "./model.ts";
import { pointInPolygon } from "./site.ts";

/**
 * Rooms left behind by the room finder: on a floor whose walls name their
 * rooms, a room no wall names any more. It was found once (a shaft, a cavity,
 * a room whose walls were taken away) and walls no longer close it in.
 * A floor whose walls name no rooms at all (rooms drawn without walls, an old
 * plan) has none.
 */
export function staleRoomIds(house: House): Set<string> {
  const named = new Map<string, Set<string>>();
  for (const wall of house.apartment.walls ?? []) {
    if (wall.roomIds.length === 0) continue;
    const set = named.get(wall.floorId) ?? new Set<string>();
    for (const id of wall.roomIds) set.add(id);
    named.set(wall.floorId, set);
  }
  const stale = new Set<string>();
  for (const room of house.apartment.rooms) {
    const onFloor = named.get(room.floorId);
    if (onFloor && !onFloor.has(room.id)) stale.add(room.id);
  }
  return stale;
}

/** The middle of a piece of furniture's footprint. */
export function furnitureMiddle(furniture: Pick<Furniture, "footprint">): Point {
  const f = furniture.footprint;
  const n = f.length || 1;
  return { x: f.reduce((sum, p) => sum + p.x, 0) / n, y: f.reduce((sum, p) => sum + p.y, 0) / n };
}

/**
 * The room on a floor a point lies in. Of rooms walls still close in and
 * rooms left behind, the first; of several, the smallest (a room drawn
 * inside another).
 */
export function roomAtPoint(
  rooms: readonly Room[],
  floorId: string,
  point: Point,
  stale: ReadonlySet<string> = new Set(),
): Room | undefined {
  const size = (r: Room) => r.area.width * r.area.depth;
  return rooms
    .filter((r) => r.floorId === floorId && pointInPolygon(point, roomOutline(r)))
    .sort((a, b) => Number(stale.has(a.id)) - Number(stale.has(b.id)) || size(a) - size(b))[0];
}

/**
 * Where each piece of furniture and each placed device really is: the room
 * its middle (a device: its position, or the piece it is attached to) lies
 * in on the floor of the room it was saved with. Rooms change when walls
 * change, and a piece keeps the room it was drawn in until then;
 * the plan draws it where it stands, so lists follow the plan. A piece that
 * lies in no room, or whose saved room is outside or unknown, keeps it.
 */
export function placedRooms(house: House): Map<string, string> {
  const rooms = house.apartment.rooms;
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const stale = staleRoomIds(house);
  const result = new Map<string, string>();
  const locate = (savedRoomId: string, point: Point | undefined): string => {
    const saved = byId.get(savedRoomId);
    if (!saved || !point) return savedRoomId;
    if (!stale.has(saved.id) && pointInPolygon(point, roomOutline(saved))) return saved.id;
    return roomAtPoint(rooms, saved.floorId, point, stale)?.id ?? savedRoomId;
  };
  for (const f of house.apartment.furniture ?? [])
    result.set(f.id, locate(f.roomId, f.footprint.length > 0 ? furnitureMiddle(f) : undefined));
  const openings = new Map((house.apartment.openings ?? []).map((o) => [o.id, o]));
  for (const d of house.household.devices) result.set(d.id, deviceRoom(d));
  return result;

  function deviceRoom(d: Device): string {
    if (d.position) return locate(d.roomId, d.position);
    if (!d.attachedTo) return d.roomId;
    // A lamp in a fitting, a sensor on a gate: where that piece is.
    const piece = result.get(d.attachedTo);
    if (piece !== undefined && byId.has(piece)) return piece;
    const opening = openings.get(d.attachedTo);
    if (!opening) return d.roomId;
    const middle = {
      x: (opening.start.x + opening.end.x) / 2,
      y: (opening.start.y + opening.end.y) / 2,
    };
    // A window or door lies between rooms: keep the saved one when it is one of them.
    if (opening.roomIds.includes(d.roomId) && !stale.has(d.roomId)) return d.roomId;
    return opening.roomIds.find((id) => byId.has(id) && !stale.has(id)) ?? locate(d.roomId, middle);
  }
}

/**
 * The house with every piece of furniture and every placed device in the
 * room it stands in (see placedRooms). Unchanged pieces stay the same objects.
 */
export function withPlacedRooms(house: House): House {
  const placed = placedRooms(house);
  const moved = new Set<string>();
  const follow = <T extends { readonly id: string; readonly roomId: string }>(p: T): T => {
    const roomId = placed.get(p.id) ?? p.roomId;
    if (roomId === p.roomId) return p;
    moved.add(p.id);
    return { ...p, roomId };
  };
  const furniture = house.apartment.furniture?.map(follow);
  const devices = house.household.devices.map(follow);
  if (moved.size === 0) return house;
  return {
    ...house,
    apartment: { ...house.apartment, ...(furniture ? { furniture } : {}) },
    household: { ...house.household, devices },
  };
}
