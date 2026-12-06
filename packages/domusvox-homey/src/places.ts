/**
 * A house started from the places a smart home system keeps (#366): its floors
 * and rooms, so nobody types them twice. Homey zones first; any system whose
 * places form a tree (Home Assistant floors and areas) fits.
 *
 * Rooms get a typical size for their use, side by side, marked as estimated
 * (D59); the floor plan then puts them where they belong.
 */
import {
  floorId,
  TYPICAL_ROOM_SIZE,
  type Floor,
  type FloorKind,
  type House,
  type Room,
  type RoomUse,
} from "@domusvox/core";
import { normalizeName, useOfName } from "./homey.ts";

export interface Place {
  readonly id: string;
  readonly name: string;
  readonly parent?: string | undefined;
}

export interface PlannedFloor {
  readonly name: string;
  readonly level: number;
  readonly kind?: FloorKind;
  readonly rooms: readonly { readonly name: string; readonly use?: RoomUse }[];
}

export interface PlacePlan {
  readonly floors: readonly PlannedFloor[];
  /** Places outside the house (garden, terrace …), left out. */
  readonly outside: readonly string[];
}

const OUTSIDE = new Set([
  "garten",
  "garden",
  "aussen",
  "draussen",
  "outside",
  "outdoor",
  "terrasse",
  "terrace",
  "balkon",
  "balcony",
  "hof",
  "yard",
  "einfahrt",
  "driveway",
  "carport",
]);

/** Which floor a name says, if any: a level, or the attic and loft above the top floor. */
export function floorOf(name: string): number | "attic" | "loft" | undefined {
  const words = normalizeName(name).split(" ");
  const has = (...wanted: string[]) => wanted.some((w) => words.includes(w));
  const number = words.map((w) => Number.parseInt(w, 10)).find((n) => Number.isInteger(n));
  if (has("spitzboden", "sb", "loft")) return "loft";
  if (has("dachgeschoss", "dg", "attic", "dachboden")) return "attic";
  if (has("keller", "kellergeschoss", "untergeschoss", "ug", "kg", "basement", "cellar")) return -1;
  if (has("erdgeschoss", "eg", "parterre", "ground")) return 0;
  if (has("obergeschoss", "og", "upper", "stock", "stockwerk", "etage")) return number ?? 1;
  if (has("first") && has("floor")) return 1;
  if (has("second") && has("floor")) return 2;
  return undefined;
}

const isOutside = (name: string) =>
  normalizeName(name)
    .split(" ")
    .some((w) => OUTSIDE.has(w));

/**
 * The floors and rooms in a tree of places. A single top place ("Home") is
 * skipped; places named like a floor become floors with the rooms below them,
 * other places become rooms on the ground floor.
 */
export function planFromPlaces(places: readonly Place[], groundName: string): PlacePlan {
  const children = new Map<string | undefined, Place[]>();
  const known = new Set(places.map((p) => p.id));
  for (const place of places) {
    const parent = place.parent && known.has(place.parent) ? place.parent : undefined;
    children.set(parent, [...(children.get(parent) ?? []), place]);
  }
  const below = (id: string) => children.get(id) ?? [];
  const tops = children.get(undefined) ?? [];
  const [only] = tops;
  const roots = tops.length === 1 && only && below(only.id).length > 0 ? below(only.id) : tops;

  /** The rooms under a floor: the places without places below them. */
  const leaves = (place: Place, seen = new Set<string>()): Place[] => {
    if (seen.has(place.id)) return [];
    seen.add(place.id);
    const inner = below(place.id);
    return inner.length === 0 ? [place] : inner.flatMap((p) => leaves(p, seen));
  };

  const floors = new Map<number | "attic" | "loft", { name: string; rooms: Place[] }>();
  const outside: string[] = [];
  const add = (key: number | "attic" | "loft", name: string, rooms: Place[]) => {
    const floor = floors.get(key) ?? { name, rooms: [] };
    for (const room of rooms) {
      if (isOutside(room.name)) outside.push(room.name);
      else floor.rooms.push(room);
    }
    floors.set(key, floor);
  };
  for (const root of roots) {
    const level = floorOf(root.name);
    if (level !== undefined && below(root.id).length > 0) add(level, root.name, leaves(root));
    else if (level !== undefined) add(level, root.name, []);
    else add(0, floors.get(0)?.name ?? groundName, leaves(root));
  }

  const levels = [...floors.keys()].filter((k): k is number => typeof k === "number");
  const top = levels.length > 0 ? Math.max(...levels) : 0;
  const levelOf = (key: number | "attic" | "loft") =>
    key === "attic" ? top + 1 : key === "loft" ? top + (floors.has("attic") ? 2 : 1) : key;
  const kindOf = (key: number | "attic" | "loft"): FloorKind | undefined =>
    key === "attic" ? "attic" : key === "loft" ? "top-loft" : key < 0 ? "basement" : undefined;
  return {
    floors: [...floors.entries()]
      .filter(([, floor]) => floor.rooms.length > 0)
      .map(([key, floor]) => {
        const kind = kindOf(key);
        return {
          name: floor.name,
          level: levelOf(key),
          ...(kind ? { kind } : {}),
          rooms: floor.rooms.map((room) => {
            const use = useOfName(room.name);
            return { name: room.name, ...(use ? { use } : {}) };
          }),
        };
      })
      .sort((a, b) => a.level - b.level),
    outside,
  };
}

const slug = (text: string) =>
  normalizeName(text)
    .replace(/ /gu, "-")
    .replace(/[^a-z0-9-]/gu, "") || "room";

function freeId(base: string, taken: Set<string>): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

/** How many rooms a plan would add to this house: rooms with a name already there are kept. */
export function newRooms(house: House, plan: PlacePlan): number {
  return takeOverPlaces(house, plan).added;
}

/**
 * Adds the plan's floors and rooms to the house. A floor on the same level is
 * reused; a room whose name is already on that floor is left as it is. New
 * rooms have a typical size for their use and stand in a row behind the
 * rooms already there.
 */
export function takeOverPlaces(house: House, plan: PlacePlan): { house: House; added: number } {
  const floors: Floor[] = [...house.building.floors];
  const rooms: Room[] = [...house.apartment.rooms];
  const taken = new Set([...floors.map((f) => f.id), ...rooms.map((r) => r.id)]);
  let added = 0;
  for (const planned of plan.floors) {
    let floor = floors.find((f) => f.level === planned.level);
    if (!floor) {
      floor = {
        // The ids the Workbench uses for floors, so its later steps keep these rooms.
        id: freeId(floorId(planned.level), taken),
        name: planned.name,
        level: planned.level,
        ...(planned.kind ? { kind: planned.kind } : {}),
      };
      floors.push(floor);
    }
    const onFloor = floor.id;
    const here = rooms.filter((r) => r.floorId === onFloor);
    const names = new Set(
      here
        .flatMap((r) => (typeof r.name === "string" ? [r.name] : Object.values(r.name)))
        .map(normalizeName),
    );
    let x =
      here.reduce((end, r) => Math.max(end, r.area.x + r.area.width), 0) +
      (here.length > 0 ? 1 : 0);
    for (const room of planned.rooms) {
      if (names.has(normalizeName(room.name))) continue;
      names.add(normalizeName(room.name));
      const size = TYPICAL_ROOM_SIZE[room.use ?? "other"];
      rooms.push({
        id: freeId(`room-${slug(room.name)}`, taken),
        floorId: onFloor,
        name: room.name,
        ...(room.use ? { use: room.use } : {}),
        area: { x, y: 0, width: size.width, depth: size.depth },
        provenance: { origin: "estimated" },
      });
      x += size.width;
      added += 1;
    }
  }
  return {
    house: {
      ...house,
      building: { ...house.building, floors: floors.sort((a, b) => a.level - b.level) },
      apartment: { ...house.apartment, rooms },
    },
    added,
  };
}
