/**
 * A rough estimate of Wi-Fi coverage (#469): how strong the signal of the
 * access points is at a point of a floor and in each room.
 *
 * The model is COST-231 multi-wall, as Wi-Fi planners use it: the loss in the
 * first metre, a distance term, and a loss for every wall, door, window and
 * slab on the straight line between the access point and the point. Wall loss
 * depends on the material (values after ITU-R P.2040 as used by open planners)
 * and grows with the band. The strongest access point counts.
 *
 * DECT (#531) uses the same model at 1.9 GHz, with its own levels: a handset
 * hears far weaker signals than a Wi-Fi client needs.
 *
 * What it leaves out: reflections, furniture, people, the antenna pattern. It
 * is good enough to compare places for an access point, not to promise a
 * speed; every view says "rough estimate, not a measurement".
 */
import {
  roomOutline,
  type Floor,
  type House,
  type Opening,
  type Point,
  type SlabMaterial,
  type Wall,
  type WallMaterial,
} from "./model.ts";
import { networkDevicePosition, networkOf, type RadioBand } from "./network.ts";
import { wallsFromRooms } from "./plan-edit.ts";

/** Loss in dB when the signal goes through a wall, at 5 GHz. */
export const WALL_LOSS_5GHZ: Record<WallMaterial, number> = {
  drywall: 4,
  wood: 5,
  glass: 3,
  aerated_concrete: 8,
  brick: 10,
  sand_lime: 12,
  concrete: 15,
  metal: 30,
};

/** Loss in dB through a slab between floors, at 5 GHz. */
export const SLAB_LOSS_5GHZ: Record<SlabMaterial, number> = { concrete: 18, wood: 7 };

/** Loss in dB through a door (wooden leaf) or window, at 5 GHz; a bare opening has none. */
export const OPENING_LOSS_5GHZ: Record<Opening["kind"], number> = {
  door: 3,
  window: 3,
  opening: 0,
};

/** Walls hurt less at 2.4 GHz (and at DECT's 1.9 GHz) and more at 6 GHz. */
export const BAND_FACTOR: Record<RadioBand, number> = { 2.4: 0.6, 5: 1, 6: 1.3, dect: 0.55 };

/** Free-space loss in the first metre, in dB. */
export const FIRST_METRE_LOSS: Record<RadioBand, number> = { 2.4: 40, 5: 46.4, 6: 48, dect: 38 };

/** Distance exponent inside a house (walls are counted on their own). */
export const DISTANCE_EXPONENT = 2.5;

/** Transmit power when nobody entered one, in dBm. */
export const DEFAULT_TX_POWER = 20;

/** A DECT base sends with 250 mW (24 dBm) peak. */
export const DECT_TX_POWER = 24;

/** Transmit power of a band when nobody entered one, in dBm. */
export const defaultTxPower = (band: RadioBand): number =>
  band === "dect" ? DECT_TX_POWER : DEFAULT_TX_POWER;

/** Height from one floor to the next, for the distance between floors. */
const STOREY_HEIGHT = 2.8;

/** Coverage levels, best first. */
export const COVERAGE_LEVELS = ["good", "enough", "weak", "none"] as const;
export type CoverageLevel = (typeof COVERAGE_LEVELS)[number];

/** Lowest signal in dBm for each level: good is enough for video calls, weak drops now and then. */
export const LEVEL_FLOOR: Record<Exclude<CoverageLevel, "none">, number> = {
  good: -62,
  enough: -70,
  weak: -78,
};

/** The same for DECT: good is clear speech, weak crackles, below that calls drop (sensitivity about −93 dBm). */
export const DECT_LEVEL_FLOOR: Record<Exclude<CoverageLevel, "none">, number> = {
  good: -75,
  enough: -82,
  weak: -88,
};

export function coverageLevel(dbm: number, band: RadioBand = 5): CoverageLevel {
  const floor = band === "dect" ? DECT_LEVEL_FLOOR : LEVEL_FLOOR;
  if (dbm >= floor.good) return "good";
  if (dbm >= floor.enough) return "enough";
  if (dbm >= floor.weak) return "weak";
  return "none";
}

/** A Wi-Fi radio somewhere in the house. */
export interface Transmitter {
  /** The network device, or any id for a trial one. */
  readonly id: string;
  readonly floorId: string;
  readonly position: Point;
  /** dBm */
  readonly txPower: number;
}

/**
 * The radios on a band, where they are: devices with a radio on that band and a
 * place on the plan. A device's floor is the floor of its room.
 */
export function transmittersOf(house: House, band: RadioBand): Transmitter[] {
  const floorOfRoom = new Map(house.apartment.rooms.map((r) => [r.id, r.floorId]));
  return networkOf(house).devices.flatMap((device) => {
    const radio = device.radios?.find((r) => r.band === band);
    const position = networkDevicePosition(house, device);
    const floorId = device.roomId ? floorOfRoom.get(device.roomId) : undefined;
    if (!radio || !position || !floorId) return [];
    return [{ id: device.id, floorId, position, txPower: radio.txPower ?? defaultTxPower(band) }];
  });
}

/** The material a wall is taken to be: its own, else guessed from its thickness and whether it is outside. */
export function wallMaterialOf(wall: Wall): WallMaterial {
  if (wall.material) return wall.material;
  const outside = wall.roomIds.length < 2;
  const t = wall.thickness ?? 0;
  if (outside) return t > 0 && t < 0.15 ? "wood" : "brick";
  if (t >= 0.15) return "sand_lime";
  if (t >= 0.12) return "brick";
  return "drywall";
}

/** What a floor's straight lines cross: its walls (drawn, else along the rooms) and their openings. */
interface Obstacle {
  readonly a: Point;
  readonly b: Point;
  readonly loss: number;
  /** Stretches along the wall (0..1) where an opening is, with its loss. */
  readonly gaps: readonly { readonly from: number; readonly to: number; readonly loss: number }[];
}

/** Everything about a floor the estimate needs, prepared once. */
export interface CoverageScene {
  readonly floorId: string;
  readonly band: RadioBand;
  readonly obstacles: readonly Obstacle[];
  readonly levelOf: ReadonlyMap<string, number>;
  readonly slabs: readonly Floor[];
}

const along = (p: Point, a: Point, b: Point) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return { t: 0, d: Math.hypot(p.x - a.x, p.y - a.y) };
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  const c = Math.max(0, Math.min(1, t));
  return { t, d: Math.hypot(p.x - (a.x + dx * c), p.y - (a.y + dy * c)) };
};

export function coverageScene(house: House, floorId: string, band: RadioBand): CoverageScene {
  const drawn = (house.apartment.walls ?? []).filter((w) => w.floorId === floorId);
  const walls =
    drawn.length > 0
      ? drawn
      : (wallsFromRooms(house, floorId).apartment.walls ?? []).filter((w) => w.floorId === floorId);
  const openings = (house.apartment.openings ?? []).filter((o) => o.floorId === floorId);
  const factor = BAND_FACTOR[band];
  const obstacles = walls.map((wall) => {
    const half = Math.max(wall.thickness ?? 0, 0.1);
    const gaps = openings.flatMap((o) => {
      if (o.wallId !== undefined && o.wallId !== wall.id) return [];
      const s = along(o.start, wall.start, wall.end);
      const e = along(o.end, wall.start, wall.end);
      if (s.d > half || e.d > half) return [];
      return [
        {
          from: Math.min(s.t, e.t),
          to: Math.max(s.t, e.t),
          loss: OPENING_LOSS_5GHZ[o.kind] * factor,
        },
      ];
    });
    return {
      a: wall.start,
      b: wall.end,
      loss: WALL_LOSS_5GHZ[wallMaterialOf(wall)] * factor,
      gaps,
    };
  });
  const floors = house.building.floors;
  return {
    floorId,
    band,
    obstacles,
    levelOf: new Map(floors.map((f) => [f.id, f.level])),
    slabs: floors,
  };
}

/** Where segment p→q crosses segment a→b, as the share along a→b; undefined if it does not. */
function crossing(p: Point, q: Point, a: Point, b: Point): number | undefined {
  const rx = q.x - p.x;
  const ry = q.y - p.y;
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-12) return undefined;
  const t = ((a.x - p.x) * sy - (a.y - p.y) * sx) / denom;
  const u = ((a.x - p.x) * ry - (a.y - p.y) * rx) / denom;
  return t > 0 && t < 1 && u >= 0 && u <= 1 ? u : undefined;
}

/** Signal in dBm from one transmitter at a point of the scene's floor. */
export function signalFrom(scene: CoverageScene, tx: Transmitter, point: Point): number {
  const band = scene.band;
  const from = scene.levelOf.get(tx.floorId) ?? 0;
  const to = scene.levelOf.get(scene.floorId) ?? 0;
  const dz = (to - from) * STOREY_HEIGHT;
  const d = Math.max(0.5, Math.hypot(point.x - tx.position.x, point.y - tx.position.y, dz));
  let loss = FIRST_METRE_LOSS[band] + 10 * DISTANCE_EXPONENT * Math.log10(d);
  for (const o of scene.obstacles) {
    const u = crossing(tx.position, point, o.a, o.b);
    if (u === undefined) continue;
    const gap = o.gaps.find((g) => u >= g.from && u <= g.to);
    loss += gap ? gap.loss : o.loss;
  }
  // Each slab between the two floors: the one under every floor above the lower one.
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  for (const floor of scene.slabs) {
    if (floor.level > low && floor.level <= high)
      loss += SLAB_LOSS_5GHZ[floor.slabMaterial ?? "concrete"] * BAND_FACTOR[band];
  }
  return tx.txPower - loss;
}

/** The best signal in dBm at a point, -Infinity without transmitters. */
export function signalAt(
  scene: CoverageScene,
  transmitters: readonly Transmitter[],
  point: Point,
): number {
  let best = -Infinity;
  for (const tx of transmitters) best = Math.max(best, signalFrom(scene, tx, point));
  return best;
}

const SMOOTH = 0.25;

/**
 * Like signalAt, averaged over a small cross around the point (in milliwatts),
 * so the straight-line model draws no sharp beams through door openings.
 */
export function smoothSignalAt(
  scene: CoverageScene,
  transmitters: readonly Transmitter[],
  point: Point,
): number {
  if (transmitters.length === 0) return -Infinity;
  const offsets = [
    [0, 0],
    [SMOOTH, 0],
    [-SMOOTH, 0],
    [0, SMOOTH],
    [0, -SMOOTH],
  ] as const;
  let mw = 0;
  for (const [dx, dy] of offsets)
    mw += 10 ** (signalAt(scene, transmitters, { x: point.x + dx, y: point.y + dy }) / 10);
  return 10 * Math.log10(mw / offsets.length);
}

/** Signal on a regular grid over a rectangle, row by row from the top left; cell centres. */
export interface CoverageGrid {
  readonly x: number;
  readonly y: number;
  readonly step: number;
  readonly columns: number;
  readonly rows: number;
  /** dBm per cell */
  readonly values: Float32Array;
}

/** The signal over the floor's rooms, every `step` metres (10 cm unless said). */
export function coverageGrid(
  scene: CoverageScene,
  house: House,
  transmitters: readonly Transmitter[],
  step = 0.1,
): CoverageGrid {
  const corners = house.apartment.rooms
    .filter((r) => r.floorId === scene.floorId)
    .flatMap((r) => roomOutline(r));
  if (corners.length === 0)
    return { x: 0, y: 0, step, columns: 0, rows: 0, values: new Float32Array() };
  const x = Math.min(...corners.map((p) => p.x));
  const y = Math.min(...corners.map((p) => p.y));
  const columns = Math.ceil((Math.max(...corners.map((p) => p.x)) - x) / step);
  const rows = Math.ceil((Math.max(...corners.map((p) => p.y)) - y) / step);
  const values = new Float32Array(columns * rows);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++)
      values[r * columns + c] = smoothSignalAt(scene, transmitters, {
        x: x + (c + 0.5) * step,
        y: y + (r + 0.5) * step,
      });
  return { x, y, step, columns, rows, values };
}

const inside = (p: Point, outline: readonly Point[]) => {
  let hit = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[i];
    const b = outline[j];
    if (!a || !b) continue;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      hit = !hit;
  }
  return hit;
};

export interface RoomCoverage {
  readonly roomId: string;
  /** The level at least 80 % of the room reaches. */
  readonly level: CoverageLevel;
  /** Share of the room per level, 0..1. */
  readonly share: Readonly<Record<CoverageLevel, number>>;
}

/** How well each room of the scene's floor is covered, sampled every 30 cm. */
export function roomCoverage(
  scene: CoverageScene,
  house: House,
  transmitters: readonly Transmitter[],
  step = 0.3,
): RoomCoverage[] {
  return house.apartment.rooms
    .filter((r) => r.floorId === scene.floorId)
    .map((room) => {
      const outline = roomOutline(room);
      const counts: Record<CoverageLevel, number> = { good: 0, enough: 0, weak: 0, none: 0 };
      let total = 0;
      const xs = outline.map((p) => p.x);
      const ys = outline.map((p) => p.y);
      for (let x = Math.min(...xs) + step / 2; x < Math.max(...xs); x += step)
        for (let y = Math.min(...ys) + step / 2; y < Math.max(...ys); y += step) {
          if (!inside({ x, y }, outline)) continue;
          counts[coverageLevel(smoothSignalAt(scene, transmitters, { x, y }), scene.band)]++;
          total++;
        }
      const share = Object.fromEntries(
        COVERAGE_LEVELS.map((l) => [l, total > 0 ? counts[l] / total : 0]),
      ) as Record<CoverageLevel, number>;
      let reached = 0;
      let level: CoverageLevel = "none";
      for (const l of COVERAGE_LEVELS) {
        reached += share[l];
        if (reached >= 0.8) {
          level = l;
          break;
        }
      }
      return { roomId: room.id, level, share };
    });
}
