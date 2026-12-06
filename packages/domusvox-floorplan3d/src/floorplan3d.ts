/**
 * Reads the floor plan file of 3D Floorplan, the floor planner for Home
 * Assistant (issue #401), so people can bring the house they drew there into
 * DomusVox without drawing it again.
 *
 * Only the file format is read, as its public import reference describes it
 * (schemaVersion 1): metres, x to the east, z to the south, the top left
 * corner at [0, 0]. 3D Floorplan is GPL-3.0 and DomusVox Apache-2.0, so no
 * code, models or texts of it are used here.
 *
 * Nothing is guessed silently: what DomusVox takes over is counted, what it
 * leaves out is listed with the reason, so the check before the import can
 * show both.
 */
import {
  floorId,
  HOUSE_SCHEMA,
  parseHouse,
  type Device,
  type DeviceKind,
  type Floor,
  type FloorKind,
  type House,
  type Opening,
  type OpeningKind,
  type Point,
  type Provenance,
  type Room,
  type Wall,
} from "@domusvox/core";
import { domusvoxId } from "@domusvox/homeassistant";
import { useOfName } from "@domusvox/homey";

/** The newest version of the format this reader knows. */
export const KNOWN_SCHEMA_VERSION = 1;

/** Why the file cannot be read at all. */
export type ReadError = "not-json" | "no-building" | "no-floors" | "newer-version" | "no-rooms";

/** Things DomusVox does not take over (yet), each with how many and which. */
export type LeftOutKind =
  "plot" | "roof" | "stairs" | "furniture" | "device" | "opening" | "room" | "walls";

export interface LeftOut {
  readonly kind: LeftOutKind;
  readonly count: number;
  /** Names or types, for the list in the check ("sofa2", "Kitchen window"). */
  readonly names: readonly string[];
}

export interface FloorSummary {
  readonly name: string;
  readonly rooms: number;
  readonly walls: number;
  readonly doors: number;
  readonly windows: number;
  readonly devices: number;
}

export type Floorplan3dResult =
  | { readonly ok: false; readonly error: ReadError }
  | {
      readonly ok: true;
      readonly house: House;
      readonly floors: readonly FloorSummary[];
      readonly leftOut: readonly LeftOut[];
      /** The file had no schemaVersion: read as version 1. */
      readonly unversioned: boolean;
    };

/** A drawn plan from another app: good to a few centimetres, not to the millimetre (D59). */
const PROVENANCE: Provenance = { origin: "estimated", accuracy: 0.1 };

/** Sizes of the opening presets in metres: width, height, sill. */
const PRESETS: Readonly<
  Record<string, { kind: OpeningKind; width: number; height: number; sill: number }>
> = {
  door: { kind: "door", width: 0.9, height: 2.05, sill: 0 },
  doorEntry: { kind: "door", width: 1.1, height: 2.15, sill: 0 },
  doorGlass: { kind: "door", width: 0.9, height: 2.05, sill: 0 },
  doorDouble: { kind: "door", width: 1.6, height: 2.05, sill: 0 },
  doorSlide: { kind: "door", width: 1.8, height: 2.1, sill: 0 },
  doorOpen: { kind: "opening", width: 1, height: 2.05, sill: 0 },
  doorGap: { kind: "opening", width: 1, height: 2.1, sill: 0 },
  doorGarage: { kind: "door", width: 2.5, height: 2.1, sill: 0 },
  window: { kind: "window", width: 1, height: 1.2, sill: 0.9 },
  window2: { kind: "window", width: 1.8, height: 1.2, sill: 0.9 },
  window3: { kind: "window", width: 2.4, height: 1.2, sill: 0.9 },
  windowTall: { kind: "window", width: 1.8, height: 2.1, sill: 0 },
  windowBath: { kind: "window", width: 0.6, height: 0.6, sill: 1.5 },
  windowFixed: { kind: "window", width: 1.6, height: 1.4, sill: 0.6 },
};

/** Device types that are lamps in 3D Floorplan. */
const LIGHT_TYPES = new Set(["light", "spot", "strip", "pendant", "nanoleaf", "tv_led"]);

/** How far an opening may be from a wall to sit in it, in metres. */
const SNAP = 0.5;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const text = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** [x, z] as a plan point (plan y grows to the south, as z does). */
function pointOf(v: unknown): Point | undefined {
  if (!Array.isArray(v)) return undefined;
  const x = num(v[0]);
  const y = num(v[1]);
  return x === undefined || y === undefined ? undefined : { x, y };
}

function polygonOf(v: unknown): Point[] | undefined {
  const points = list(v).map(pointOf);
  if (points.length < 3 || points.length > 100) return undefined;
  if (points.some((p) => p === undefined)) return undefined;
  return points as Point[];
}

/** Each corner with the next one, the last with the first. */
function edges(points: readonly Point[]): [Point, Point][] {
  return points.map((p, i) => [p, points[(i + 1) % points.length] ?? p]);
}

function areaOf(points: readonly Point[]): number {
  const sum = edges(points).reduce((s, [p, q]) => s + p.x * q.y - q.x * p.y, 0);
  return Math.abs(sum) / 2;
}

function inside(point: Point, polygon: readonly Point[]): boolean {
  let within = false;
  for (const [a, b] of edges(polygon)) {
    if (a.y > point.y !== b.y > point.y) {
      const x = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
      if (point.x < x) within = !within;
    }
  }
  return within;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const key = (p: Point) => `${String(round(p.x))},${String(round(p.y))}`;

/** Where p lies along a→b (0 to 1) and how far from it, in metres. */
function project(p: Point, a: Point, b: Point): { t: number; distance: number; at: Point } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t =
    length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2));
  const at = { x: a.x + t * dx, y: a.y + t * dy };
  return { t, distance: Math.hypot(p.x - at.x, p.y - at.y), at };
}

/**
 * Walls from room outlines, as 3D Floorplan builds them: every room edge is a
 * wall, an edge two rooms share is one wall between them, and an edge is split
 * where a corner of another room meets it.
 */
export function wallsFromRooms(
  rooms: readonly { readonly id: string; readonly outline: readonly Point[] }[],
): { start: Point; end: Point; roomIds: string[] }[] {
  const corners = rooms.flatMap((r) => r.outline);
  const pieces = new Map<string, { start: Point; end: Point; roomIds: string[] }>();
  for (const room of rooms) {
    for (const [a, b] of edges(room.outline)) {
      const cuts = corners
        .map((c) => ({ c, ...project(c, a, b) }))
        .filter(({ t, distance }) => distance < 0.01 && t > 1e-6 && t < 1 - 1e-6)
        .sort((x, y) => x.t - y.t)
        .map(({ at }) => at);
      const stops = [a, ...cuts, b];
      for (const [start, end] of stops.slice(1).map((e, k): [Point, Point] => [stops[k] ?? e, e])) {
        if (Math.hypot(end.x - start.x, end.y - start.y) < 0.01) continue;
        const id = [key(start), key(end)].sort().join("|");
        const piece = pieces.get(id);
        if (piece) {
          if (!piece.roomIds.includes(room.id)) piece.roomIds.push(room.id);
        } else {
          pieces.set(id, { start, end, roomIds: [room.id] });
        }
      }
    }
  }
  return [...pieces.values()];
}

function slug(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ß/gu, "ss")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  return s || "room";
}

/** Which device kind a Home Assistant entity in the plan stands for, if DomusVox shows it. */
function kindOfEntity(entity: string, type: string): DeviceKind | undefined {
  const domain = entity.slice(0, entity.indexOf("."));
  if (domain === "light") return "light";
  if (domain === "camera") return "camera";
  if (domain === "cover") return "shutter";
  if (domain === "sensor" && /temp|thermo|climate/iu.test(`${type} ${entity}`)) {
    return "temperature";
  }
  if (domain === "switch" && LIGHT_TYPES.has(type)) return "light";
  return undefined;
}

function count(map: Map<LeftOutKind, string[]>, kind: LeftOutKind, name: string) {
  map.set(kind, [...(map.get(kind) ?? []), name]);
}

/**
 * Reads a 3D Floorplan file (its export, or a file written for its import)
 * and makes a DomusVox house of it.
 *
 * - Floors keep their order: basements below the ground floor, "roof" floors
 *   on top as attics.
 * - Rooms keep their outlines; walls come from the rooms as in 3D Floorplan.
 * - Doors and windows sit in the nearest wall, with the preset's size unless
 *   the file gives its own.
 * - Lamps, sensors and windows that name a Home Assistant entity become
 *   DomusVox devices with the same id as through the Home Assistant
 *   connection (#12), so their live states show at once.
 */
export function readFloorplan3d(input: unknown, name?: string): Floorplan3dResult {
  let data = input;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data) as unknown;
    } catch {
      return { ok: false, error: "not-json" };
    }
  }
  if (!isObject(data)) return { ok: false, error: "not-json" };
  const version = num(data.schemaVersion);
  if (version !== undefined && version > KNOWN_SCHEMA_VERSION) {
    return { ok: false, error: "newer-version" };
  }
  const building = data.building;
  if (!isObject(building)) return { ok: false, error: "no-building" };
  const sourceFloors = list(building.floors).filter(isObject);
  if (sourceFloors.length === 0) return { ok: false, error: "no-floors" };

  const leftOut = new Map<LeftOutKind, string[]>();
  if (isObject(data.plot)) count(leftOut, "plot", "plot");
  if (isObject(building.roof)) count(leftOut, "roof", text(building.roof.type) ?? "roof");

  // Levels: basements count down from -1, the others up from 0, in file order.
  const basements = sourceFloors.filter((f) => f.kind === "basement");
  let below = -basements.length;
  let above = 0;
  const floorPlan = sourceFloors.map((f, index) => {
    const level = f.kind === "basement" ? below++ : above++;
    const kind: FloorKind =
      f.kind === "basement" ? "basement" : f.kind === "roof" ? "attic" : "full";
    return { source: f, level, kind, name: text(f.name) ?? `Floor ${String(index + 1)}` };
  });

  // The plan is moved so that nothing lies left of or above [0, 0].
  const everyPoint = floorPlan.flatMap(({ source }) =>
    list(source.rooms)
      .filter(isObject)
      .flatMap((r) => polygonOf(r.points) ?? []),
  );
  if (everyPoint.length === 0) return { ok: false, error: "no-rooms" };
  const shiftX = Math.min(0, ...everyPoint.map((p) => p.x));
  const shiftY = Math.min(0, ...everyPoint.map((p) => p.y));
  const moved = (p: Point): Point => ({ x: round(p.x - shiftX), y: round(p.y - shiftY) });

  const wallHeight = num(building.wallHeight);
  const outerWall = num(building.outerWall);
  const innerWall = num(building.innerWall);
  const floors: Floor[] = [];
  const rooms: Room[] = [];
  const walls: Wall[] = [];
  const openings: Opening[] = [];
  const devices: Device[] = [];
  const summaries: FloorSummary[] = [];
  const usedIds = new Set<string>();
  const uniqueId = (wanted: string) => {
    let id = wanted;
    for (let n = 2; usedIds.has(id); n++) id = `${wanted}-${String(n)}`;
    usedIds.add(id);
    return id;
  };

  for (const { source, level, kind, name: floorName } of floorPlan) {
    const fid = floorId(level);
    usedIds.add(fid);
    floors.push({ id: fid, name: floorName, level, kind });
    if (list(source.walls).length > 0) count(leftOut, "walls", floorName);
    for (const stair of list(source.stairs).filter(isObject)) {
      count(leftOut, "stairs", text(stair.type) ?? "stairs");
    }

    const floorRooms: (Room & { outline: readonly Point[] })[] = [];
    for (const r of list(source.rooms).filter(isObject)) {
      const roomName = text(r.name) ?? "Room";
      const outline = polygonOf(r.points)?.map(moved);
      if (!outline || areaOf(outline) < 0.5) {
        count(leftOut, "room", roomName);
        continue;
      }
      const xs = outline.map((p) => p.x);
      const ys = outline.map((p) => p.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      const area = text(r.area)?.replace(/[_-]+/gu, " ");
      const use = (area && useOfName(area)) ?? useOfName(roomName);
      const room = {
        id: uniqueId(`${fid}-${slug(roomName)}`),
        floorId: fid,
        name: roomName,
        ...(use ? { use } : {}),
        area: {
          x,
          y,
          width: round(Math.max(...xs) - x),
          depth: round(Math.max(...ys) - y),
        },
        outline,
        provenance: PROVENANCE,
      };
      floorRooms.push(room);
      rooms.push(room);
    }

    const floorWalls: Wall[] = wallsFromRooms(floorRooms).map((w, i) => {
      const thickness = w.roomIds.length > 1 ? innerWall : outerWall;
      return {
        id: uniqueId(`${fid}-wall-${String(i + 1)}`),
        floorId: fid,
        roomIds: w.roomIds,
        start: w.start,
        end: w.end,
        ...(thickness ? { thickness } : {}),
        ...(wallHeight ? { height: wallHeight } : {}),
        provenance: PROVENANCE,
      };
    });
    walls.push(...floorWalls);

    let doors = 0;
    let windows = 0;
    let floorDevices = 0;
    for (const o of list(source.openings).filter(isObject)) {
      const presetName = text(o.preset);
      const preset = presetName ? PRESETS[presetName] : undefined;
      const type = text(o.type);
      const openingKind: OpeningKind | undefined =
        preset?.kind ?? (type === "door" || type === "window" ? type : undefined);
      const label = text(o.name) ?? presetName ?? type ?? "opening";
      const at = pointOf(o.at);
      if (!openingKind || !at) {
        count(leftOut, "opening", label);
        continue;
      }
      const p = moved(at);
      const nearest = floorWalls
        .map((wall) => ({ wall, ...project(p, wall.start, wall.end) }))
        .sort((a, b) => a.distance - b.distance)[0];
      if (!nearest || nearest.distance > SNAP) {
        count(leftOut, "opening", label);
        continue;
      }
      const { wall } = nearest;
      const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
      const width = Math.min(num(o.width) ?? preset?.width ?? 1, length);
      const half = width / 2 / length;
      const t = Math.min(1 - half, Math.max(half, nearest.t));
      const along = (s: number): Point => ({
        x: round(wall.start.x + s * (wall.end.x - wall.start.x)),
        y: round(wall.start.y + s * (wall.end.y - wall.start.y)),
      });
      const height = num(o.height) ?? preset?.height;
      const sill = num(o.sill) ?? preset?.sill;
      const opening: Opening = {
        id: uniqueId(`${fid}-${openingKind}-${String(openings.length + 1)}`),
        floorId: fid,
        kind: openingKind,
        wallId: wall.id,
        roomIds: wall.roomIds,
        start: along(t - half),
        end: along(t + half),
        ...(height ? { height } : {}),
        ...(openingKind === "window" && sill !== undefined ? { sillHeight: sill } : {}),
        provenance: PROVENANCE,
      };
      openings.push(opening);
      if (openingKind === "window") windows++;
      else doors++;

      // A contact sensor named at the window or door, and a shutter on a window.
      const roomId = wall.roomIds[0];
      const sensor = text(o.entity);
      if (sensor && roomId && (openingKind === "window" || openingKind === "door")) {
        devices.push({
          id: domusvoxId(sensor),
          roomId,
          kind: openingKind,
          name: label,
          attachedTo: opening.id,
        });
        floorDevices++;
      }
      const shutter = text(o.shutterEntity);
      if (shutter && roomId && openingKind === "window") {
        devices.push({
          id: domusvoxId(shutter),
          roomId,
          kind: "shutter",
          name: label,
          attachedTo: opening.id,
        });
        floorDevices++;
      }
    }

    for (const d of list(source.devices).filter(isObject)) {
      const type = text(d.type) ?? "device";
      const entity = text(d.entity);
      const x = num(d.x);
      const z = num(d.z);
      const label = text(d.name) ?? type;
      if (!entity) {
        // Furniture and devices without a smart home entity: drawn in the editor later.
        count(leftOut, LIGHT_TYPES.has(type) ? "device" : "furniture", type);
        continue;
      }
      const deviceKind = kindOfEntity(entity, type);
      const position = x !== undefined && z !== undefined ? moved({ x, y: z }) : undefined;
      const room = position && floorRooms.find((r) => inside(position, r.outline));
      if (!deviceKind || !room) {
        count(leftOut, "device", label);
        continue;
      }
      devices.push({
        id: domusvoxId(entity),
        roomId: room.id,
        kind: deviceKind,
        name: label,
        position,
      });
      floorDevices++;
    }

    summaries.push({
      name: floorName,
      rooms: floorRooms.length,
      walls: floorWalls.length,
      doors,
      windows,
      devices: floorDevices,
    });
  }

  // One device, one place: an entity named twice keeps its first place.
  const seen = new Set<string>();
  const uniqueDevices = devices.filter((d) => {
    if (seen.has(d.id)) {
      count(leftOut, "device", typeof d.name === "string" ? d.name : d.id);
      return false;
    }
    seen.add(d.id);
    return true;
  });

  const house = parseHouse({
    schema: HOUSE_SCHEMA,
    building: {
      name: name ?? text(data.name) ?? "3D Floorplan",
      floors: [...floors].sort((a, b) => a.level - b.level),
    },
    apartment: { rooms, walls, openings },
    household: { devices: uniqueDevices },
  });
  return {
    ok: true,
    house,
    floors: summaries,
    leftOut: [...leftOut.entries()].map(([kind, names]) => ({
      kind,
      count: names.length,
      names: [...new Set(names)],
    })),
    unversioned: version === undefined,
  };
}

/**
 * Takes an imported house into the open one: the drawing (floors, rooms,
 * walls, doors, windows) and the devices come from the file; the name and
 * the site found from the address stay.
 */
export function takeIntoHouse(current: House | undefined, imported: House): House {
  if (!current) return imported;
  return {
    ...imported,
    building: {
      ...imported.building,
      name: current.building.name,
      ...(current.building.site ? { site: current.building.site } : {}),
    },
  };
}
