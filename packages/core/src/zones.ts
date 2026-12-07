/**
 * Flats and other zones (#499, D69): rooms grouped into a flat, also across
 * floors, and the parts that several flats share (stairwell, cellar, garden).
 *
 * A zone is IFC's IfcZone: a named group of spaces. DomusVox knows three kinds:
 *
 * - "flat": one home in a house with several (German „Wohnung“). A room
 *   belongs to at most one flat or shared zone.
 * - "shared": what the flats use together (German „Gemeinschaft“).
 * - "other": a small extra group, e.g. a single guest room that one tablet
 *   may see. Its rooms may also be in a flat.
 *
 * A house without zones is one zone, the whole house, and nothing changes:
 * a detached house never sees the word. Rights per zone (#500) are given as
 * an allow list: what is in none of a tablet's zones, it does not see, so a
 * new room or device stays hidden until someone adds it to a zone.
 */
import type { Device, House, LocalizedName, Room } from "./model.ts";
import { WHOLE_HOUSE } from "./memory.ts";

export const ZONE_KINDS = ["flat", "shared", "other"] as const;
export type ZoneKind = (typeof ZONE_KINDS)[number];

/** The zone that stands for the whole house; it is never stored. */
export const WHOLE_HOUSE_ZONE = WHOLE_HOUSE;

export interface Zone {
  readonly id: string;
  readonly name: LocalizedName;
  readonly kind: ZoneKind;
  /** The rooms of the zone, from any floor. */
  readonly roomIds: readonly string[];
  /** Outside areas of the site (garden, terrace, parking) that belong to it. */
  readonly outdoorIds?: readonly string[];
}

/** The zones a house keeps, in their order; none for a detached house. */
export function zonesOf(house: House): readonly Zone[] {
  return house.zones ?? [];
}

/** Flats and shared zones exclude each other; "other" zones may overlap them. */
const isPartition = (zone: { kind?: unknown }) => zone.kind === "flat" || zone.kind === "shared";

/** The zones a room is in, flat or shared zone first. */
export function zonesOfRoom(house: House, roomId: string): Zone[] {
  return zonesOf(house)
    .filter((zone) => zone.roomIds.includes(roomId))
    .sort((a, b) => Number(isPartition(b)) - Number(isPartition(a)));
}

/**
 * Rooms that are in no flat and no shared zone yet. Empty for a house without
 * zones, where every room belongs to the one whole-house zone.
 */
export function roomsWithoutZone(house: House): Room[] {
  const zones = zonesOf(house).filter(isPartition);
  if (zones.length === 0) return [];
  const placed = new Set(zones.flatMap((zone) => zone.roomIds));
  return house.apartment.rooms.filter((room) => !placed.has(room.id));
}

/** A free id for a new zone, e.g. "flat-2". */
export function newZoneId(house: House, kind: ZoneKind): string {
  const taken = new Set<string>([
    ...zonesOf(house).map((z) => z.id),
    ...house.apartment.rooms.map((r) => r.id),
  ]);
  for (let n = 1; ; n++) {
    const id = `${kind}-${n}`;
    if (!taken.has(id)) return id;
  }
}

/**
 * Puts a room into a zone, or takes it out. A room put into a flat or shared
 * zone leaves the flat or shared zone it was in before.
 */
export function setRoomZone(house: House, zoneId: string, roomId: string, inZone: boolean): House {
  const target = zonesOf(house).find((z) => z.id === zoneId);
  if (!target) return house;
  const zones = zonesOf(house).map((zone) => {
    const without = zone.roomIds.filter((id) => id !== roomId);
    if (zone.id === zoneId) return { ...zone, roomIds: inZone ? [...without, roomId] : without };
    if (inZone && isPartition(target) && isPartition(zone)) return { ...zone, roomIds: without };
    return zone;
  });
  return { ...house, zones };
}

/** Adds, changes or (with undefined) removes a zone; an empty list removes the field. */
export function putZone(house: House, zoneId: string, zone: Zone | undefined): House {
  const others = zonesOf(house).filter((z) => z.id !== zoneId);
  const exists = others.length < zonesOf(house).length;
  const zones = zone
    ? exists
      ? zonesOf(house).map((z) => (z.id === zoneId ? zone : z))
      : [...others, zone]
    : others;
  return zones.length > 0 ? { ...house, zones } : without(house, "zones");
}

/**
 * The rooms the given zones cover, as an allow list: the whole-house zone
 * covers every room, a zone the house does not have covers nothing (also in
 * a house without zones, whose only zone is the whole house).
 */
export function roomsInZones(house: House, zoneIds: Iterable<string>): Set<string> {
  const wanted = new Set(zoneIds);
  if (wanted.has(WHOLE_HOUSE_ZONE)) return new Set(house.apartment.rooms.map((r) => r.id));
  return new Set(
    zonesOf(house)
      .filter((zone) => wanted.has(zone.id))
      .flatMap((zone) => zone.roomIds),
  );
}

/** The device with this id, if the house places it in one of these rooms. */
export function deviceInRooms(
  house: House,
  deviceId: string,
  roomIds: ReadonlySet<string>,
): Device | undefined {
  const device = house.household.devices.find((d) => d.id === deviceId);
  return device && roomIds.has(device.roomId) ? device : undefined;
}

/**
 * The house as a tablet with rights for only some rooms may see it (#500):
 * the building shell and floors, and of the apartment only these rooms with
 * their walls, doors, windows, furniture and devices. The house memory keeps
 * only entries about what is left. Everything else (fuse box, network,
 * heating, water, gas, drawn lines …) belongs to the whole house and stays out. Zones are cut down to the visible rooms; zones without
 * a visible room are left out, so their names are not seen either.
 */
export function houseForRooms(house: House, roomIds: ReadonlySet<string>): House {
  const touches = (ids: readonly string[]) => ids.some((id) => roomIds.has(id));
  const rooms = house.apartment.rooms.filter((r) => roomIds.has(r.id));
  const furniture = house.apartment.furniture?.filter((f) => roomIds.has(f.roomId));
  const devices = house.household.devices.filter((d) => roomIds.has(d.roomId));
  // A wall or door between a visible and a hidden room stays, naming only the visible one.
  const keep = <T extends { roomIds: readonly string[] }>(items: readonly T[] | undefined) =>
    items
      ?.filter((item) => touches(item.roomIds))
      .map((item) => ({ ...item, roomIds: item.roomIds.filter((id) => roomIds.has(id)) }));
  const walls = keep(house.apartment.walls);
  const openings = keep(house.apartment.openings);
  const visible = new Set<string>([
    ...rooms.map((r) => r.id),
    ...(furniture ?? []).map((f) => f.id),
    ...devices.map((d) => d.id),
    ...(walls ?? []).map((w) => w.id),
    ...(openings ?? []).map((o) => o.id),
  ]);
  const zones = zonesOf(house)
    .map((zone) => ({ ...zone, roomIds: zone.roomIds.filter((id) => roomIds.has(id)) }))
    .filter((zone) => zone.roomIds.length > 0);
  // A sensor on a part that is not shown keeps its room, not its part.
  const placed = devices.map((d) =>
    d.attachedTo !== undefined && !visible.has(d.attachedTo) ? without(d, "attachedTo") : d,
  );
  const memory = house.memory?.filter((entry) => visible.has(entry.about));
  // An allow list here too: a part added to the house later stays out until
  // someone decides how to cut it down to some rooms.
  return {
    schema: house.schema,
    building: house.building,
    ...(house.topics && { topics: house.topics }),
    apartment: {
      ...house.apartment,
      rooms,
      ...(walls && { walls }),
      ...(openings && { openings }),
      ...(furniture && { furniture }),
    },
    household: { ...house.household, devices: placed },
    ...(memory && memory.length > 0 && { memory }),
    ...(zones.length > 0 && { zones }),
  };
}

/** A copy without these optional parts. */
function without<T extends object>(item: T, ...keys: readonly (keyof T)[]): T {
  const drop = new Set<PropertyKey>(keys);
  return Object.fromEntries(Object.entries(item).filter(([key]) => !drop.has(key))) as T;
}

const isText = (value: unknown) => typeof value === "string" && value.trim() !== "";
const isName = (value: unknown): boolean =>
  isText(value) ||
  (typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).some(isText));

/**
 * What is wrong with the zones of a house, as messages for parseHouse:
 * ids, names, kinds, rooms that exist and a room in two flats.
 */
export function zoneProblems(
  input: unknown,
  roomIds: ReadonlySet<unknown>,
  outdoorIds: ReadonlySet<unknown>,
  takenIds: ReadonlySet<unknown>,
): string[] {
  const problems: string[] = [];
  if (!Array.isArray(input)) return ["zones must be a list"];
  const seen = new Set<string>();
  const flatOf = new Map<string, string>();
  input.forEach((zone: unknown, i) => {
    const path = `zones[${i}]`;
    if (typeof zone !== "object" || zone === null) {
      problems.push(`${path} must be an object`);
      return;
    }
    const z = zone as Record<string, unknown>;
    const id = z.id;
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      problems.push(`${path}.id must be lowercase letters, digits and dashes`);
    } else if (id === WHOLE_HOUSE_ZONE) {
      problems.push(`${path}.id "${WHOLE_HOUSE_ZONE}" stands for the whole house`);
    } else if (seen.has(id) || takenIds.has(id)) {
      problems.push(`${path}.id "${id}" is used more than once`);
    } else seen.add(id);
    if (!isName(z.name)) problems.push(`${path}.name is missing`);
    if (!(ZONE_KINDS as readonly unknown[]).includes(z.kind)) {
      problems.push(`${path}.kind must be one of ${ZONE_KINDS.join(", ")}`);
    }
    if (!Array.isArray(z.roomIds)) {
      problems.push(`${path}.roomIds must be a list`);
    } else {
      const own = new Set<unknown>();
      z.roomIds.forEach((room: unknown, j) => {
        if (!roomIds.has(room)) {
          problems.push(`${path}.roomIds[${j}] must name an existing room`);
          return;
        }
        if (own.has(room)) {
          problems.push(`${path}.roomIds[${j}] is listed twice`);
          return;
        }
        own.add(room);
        if (isPartition(z) && typeof room === "string") {
          const before = flatOf.get(room);
          if (before) {
            problems.push(`${path}.roomIds[${j}] "${room}" is already in zone "${before}"`);
          } else flatOf.set(room, typeof id === "string" ? id : path);
        }
      });
    }
    if (z.outdoorIds !== undefined) {
      if (!Array.isArray(z.outdoorIds)) problems.push(`${path}.outdoorIds must be a list`);
      else
        z.outdoorIds.forEach((area: unknown, j) => {
          if (!outdoorIds.has(area)) {
            problems.push(`${path}.outdoorIds[${j}] must name an outside area of the site`);
          }
        });
    }
  });
  return problems;
}
