/**
 * Mould risk at cold outside walls (#485): a rough estimate, never an expert
 * opinion (D28). For every outside wall of a room, and for every piece of
 * furniture standing right in front of one, it works out how warm the inner
 * surface gets on a cold day and how humid the air right at that surface is.
 *
 * Method after DIN 4108-2 / EN ISO 13788: steady heat flow through the wall,
 *   θsi = θi − Rsi / RT · (θi − θe),  RT = 1/U − 0.13 + Rsi,
 * with the inner surface resistance Rsi 0.25 m²K/W for a free wall, 0.5 behind
 * furniture with a small gap and 1.0 right behind it. The air keeps its water,
 * so the surface humidity is φsi = φi · psat(θi) / psat(θsi) with the Magnus
 * formula. Mould needs about 80 % at the surface over several days.
 *
 * Every result carries what it is based on, so the view can say it plainly.
 */
import type { DeviceStates } from "./integration.ts";
import type { Furniture, House, Point, Wall } from "./model.ts";
import { type ClimateHistory, roomClimate } from "./room-climate.ts";
import { layersOf, uValueOfLayers } from "./wall-buildup.ts";

/** Inner surface resistance in m²K/W (DIN 4108-2, DIN EN ISO 13788). */
export const RSI = { free: 0.25, gap: 0.5, direct: 1.0 } as const;
export type WallCover = keyof typeof RSI;

/** Furniture counts as "in front of the wall" when its back is this close, in metres. */
export const IN_FRONT = 0.1;
/** Closer than this, the furniture stands right at the wall. */
export const RIGHT_AT = 0.03;

/** Surface humidity from which mould can grow if it lasts for days (DIN 4108-2). */
export const MOULD = 80;
/** Surface humidity worth watching. */
export const WATCH = 70;

/** Standard inside climate when nothing is measured (DIN 4108-2). */
export const ASSUMED_INSIDE = { celsius: 20, humidity: 50 } as const;
/** A typical cold winter day when no outdoor value is known. */
export const ASSUMED_OUTSIDE = 0;

/** A measured humidity counts as lasting when the room has this much history. */
const LASTING_MS = 12 * 60 * 60 * 1000;

/** Saturation vapour pressure over water in Pa (Magnus formula). */
export function saturation(celsius: number): number {
  return 611.2 * Math.exp((17.62 * celsius) / (243.12 + celsius));
}

/** Dew point in °C of air with this temperature and relative humidity. */
export function dewPoint(celsius: number, humidity: number): number {
  const g = Math.log(Math.max(humidity, 0.1) / 100) + (17.62 * celsius) / (243.12 + celsius);
  return (243.12 * g) / (17.62 - g);
}

/** Inner surface temperature of a wall in steady state. */
export function surfaceTemperature(
  uValue: number,
  rsi: number,
  inside: number,
  outside: number,
): number {
  const total = 1 / uValue - 0.13 + rsi;
  return inside - (rsi / total) * (inside - outside);
}

/** Relative humidity right at a surface of this temperature, capped at 100 %. */
export function surfaceHumidity(inside: number, humidity: number, surface: number): number {
  return Math.min(100, (humidity * saturation(inside)) / saturation(surface));
}

/**
 * U-value of an outside wall in W/m²K assumed from the year of construction,
 * after the German building typology (IWU, rounded). Rough on purpose: a
 * renovated house is better, the energy certificate knows more.
 */
const BY_YEAR: readonly (readonly [number, number])[] = [
  [1918, 1.7],
  [1948, 1.5],
  [1957, 1.4],
  [1968, 1.2],
  [1978, 1.0],
  [1983, 0.8],
  [1994, 0.6],
  [2001, 0.45],
  [2008, 0.35],
  [2015, 0.28],
];
export function assumedUValue(year: number): number {
  return BY_YEAR.find(([until]) => year <= until)?.[1] ?? 0.23;
}

/** Where a value comes from, so the view can name it. */
export type UValueSource = "wall" | "layers" | "year";
export type HumiditySource = "lasting" | "short" | "assumed";

/** A stretch of outside wall of a room, from a drawn wall or the room's own outline. */
export interface OutsideSide {
  readonly start: Point;
  readonly end: Point;
  readonly wall?: Wall;
}

export interface MouldSpot {
  readonly roomId: string;
  readonly side: OutsideSide;
  /** The furniture in front of the wall, if the spot is behind one. */
  readonly furniture?: Furniture;
  readonly cover: WallCover;
  /** Gap between furniture and wall in metres. */
  readonly gap?: number;
  readonly surfaceCelsius: number;
  readonly surfaceHumidity: number;
  readonly level: "watch" | "risk";
}

export interface MouldBasis {
  readonly uValue: number;
  readonly uSource: UValueSource;
  readonly year?: number;
  readonly insideCelsius: number;
  readonly insideMeasured: boolean;
  readonly humidity: number;
  readonly humiditySource: HumiditySource;
  readonly outsideCelsius: number;
  readonly outsideMeasured: boolean;
}

export interface RoomMould {
  readonly roomId: string;
  readonly spots: readonly MouldSpot[];
  readonly basis: MouldBasis;
}

const EPS = 0.05;

function cornersOf(house: House, roomId: string): Point[] {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  if (!room) return [];
  if (room.outline && room.outline.length >= 3) return [...room.outline];
  const { x, y, width, depth } = room.area;
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + depth },
    { x, y: y + depth },
  ];
}

function edgesOf(points: readonly Point[]): [Point, Point][] {
  return points.map((p, i) => [p, points[(i + 1) % points.length] ?? p]);
}

/** Parts [from, to] along a segment (0..1) that another segment lies on. */
function coveredBy(a: Point, b: Point, c: Point, d: Point): [number, number] | undefined {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < EPS) return undefined;
  const off = (p: Point) => ((p.x - a.x) * dy - (p.y - a.y) * dx) / length;
  if (Math.abs(off(c)) > EPS || Math.abs(off(d)) > EPS) return undefined;
  const along = (p: Point) => ((p.x - a.x) * dx + (p.y - a.y) * dy) / (length * length);
  const [s, e] = [along(c), along(d)].sort((m, n) => m - n) as [number, number];
  const from = Math.max(0, s);
  const to = Math.min(1, e);
  return to - from > EPS / length ? [from, to] : undefined;
}

/**
 * The outside walls of a room. With drawn walls: those that bound this room
 * only. Without: the parts of the room's outline that no other room on the
 * same floor shares.
 */
export function outsideSides(house: House, roomId: string): OutsideSide[] {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  if (!room) return [];
  const walls = (house.apartment.walls ?? []).filter((w) => w.floorId === room.floorId);
  if (walls.length > 0) {
    return walls
      .filter((w) => w.roomIds.length === 1 && w.roomIds[0] === roomId)
      .map((wall) => ({ start: wall.start, end: wall.end, wall }));
  }
  const others = house.apartment.rooms.filter((r) => r.id !== roomId && r.floorId === room.floorId);
  const sides: OutsideSide[] = [];
  for (const [a, b] of edgesOf(cornersOf(house, roomId))) {
    const covered = others
      .flatMap((other) => edgesOf(cornersOf(house, other.id)))
      .map(([c, d]) => coveredBy(a, b, c, d))
      .filter((part): part is [number, number] => part !== undefined)
      .sort((m, n) => m[0] - n[0]);
    let at = 0;
    const at01 = (t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    for (const [from, to] of covered) {
      if (from > at + 0.01) sides.push({ start: at01(at), end: at01(from) });
      at = Math.max(at, to);
    }
    if (at < 0.99) sides.push({ start: at01(at), end: at01(1) });
  }
  const length = (s: OutsideSide) => Math.hypot(s.end.x - s.start.x, s.end.y - s.start.y);
  return sides.filter((s) => length(s) >= 0.3);
}

/** How far a piece of furniture stands from a wall side, if it stands along it. */
export function gapToSide(furniture: Furniture, side: OutsideSide): number | undefined {
  const dx = side.end.x - side.start.x;
  const dy = side.end.y - side.start.y;
  const length = Math.hypot(dx, dy);
  if (length < EPS || furniture.footprint.length === 0) return undefined;
  const along = furniture.footprint.map(
    (p) => ((p.x - side.start.x) * dx + (p.y - side.start.y) * dy) / length,
  );
  const overlap = Math.min(length, Math.max(...along)) - Math.max(0, Math.min(...along));
  if (overlap < 0.2) return undefined;
  const gap = Math.min(
    ...furniture.footprint.map(
      (p) => Math.abs((p.x - side.start.x) * dy - (p.y - side.start.y) * dx) / length,
    ),
  );
  return gap <= IN_FRONT + 1e-9 ? gap : undefined;
}

function humidityOf(
  house: House,
  states: DeviceStates,
  history: ClimateHistory | undefined,
  roomId: string,
  now: number,
): { humidity: number; source: HumiditySource } {
  const measured = roomClimate(house, states, roomId).humidity;
  if (measured === undefined) return { humidity: ASSUMED_INSIDE.humidity, source: "assumed" };
  const sensors = house.household.devices.filter(
    (d) => d.roomId === roomId && d.kind === "humidity",
  );
  const samples = sensors.flatMap((d) => history?.samples(d.id) ?? []);
  const first = Math.min(...samples.map((s) => s.at));
  if (samples.length > 0 && now - first >= LASTING_MS) {
    const mean = samples.reduce((sum, s) => sum + s.value, 0) / samples.length;
    return { humidity: Math.round(mean), source: "lasting" };
  }
  return { humidity: measured, source: "short" };
}

export interface MouldOptions {
  /** Outdoor temperature in °C, if a sensor or weather service knows it. */
  readonly outsideCelsius?: number;
  /** The humidity of the last hours: a lasting value beats a moment. */
  readonly history?: ClimateHistory;
  readonly now?: number;
}

/**
 * The mould estimate of one room, or undefined when the room has no outside
 * wall or nothing is known about how the wall is built.
 */
export function roomMould(
  house: House,
  states: DeviceStates,
  roomId: string,
  options: MouldOptions = {},
): RoomMould | undefined {
  const sides = outsideSides(house, roomId);
  if (sides.length === 0) return undefined;
  const year = house.building.built;
  const fromYear = year === undefined ? undefined : assumedUValue(year);
  const climate = roomClimate(house, states, roomId);
  const inside = climate.celsius ?? ASSUMED_INSIDE.celsius;
  const { humidity, source } = humidityOf(
    house,
    states,
    options.history,
    roomId,
    options.now ?? Date.now(),
  );
  const outside = options.outsideCelsius ?? ASSUMED_OUTSIDE;
  const furniture = (house.apartment.furniture ?? []).filter((f) => f.roomId === roomId);

  const levelOf = (surface: number): MouldSpot["level"] | undefined => {
    if (surface >= MOULD) return source === "short" ? "watch" : "risk";
    if (surface >= WATCH && source !== "assumed") return "watch";
    return undefined;
  };

  const spots: MouldSpot[] = [];
  let basisU: { u: number; source: UValueSource } | undefined;
  for (const side of sides) {
    const fromLayers = uValueOfLayers(layersOf(house, side.wall));
    const u = side.wall?.uValue ?? fromLayers ?? fromYear;
    if (u === undefined || u <= 0) continue;
    basisU ??= {
      u,
      source:
        side.wall?.uValue !== undefined ? "wall" : fromLayers !== undefined ? "layers" : "year",
    };
    const spotAt = (cover: WallCover, extra: Partial<MouldSpot>) => {
      const surfaceCelsius = surfaceTemperature(u, RSI[cover], inside, outside);
      const surface = surfaceHumidity(inside, humidity, surfaceCelsius);
      const level = levelOf(surface);
      if (level)
        spots.push({
          roomId,
          side,
          cover,
          surfaceCelsius: Math.round(surfaceCelsius * 10) / 10,
          surfaceHumidity: Math.round(surface),
          level,
          ...extra,
        });
    };
    spotAt("free", {});
    for (const piece of furniture) {
      const gap = gapToSide(piece, side);
      if (gap === undefined) continue;
      spotAt(gap < RIGHT_AT ? "direct" : "gap", { furniture: piece, gap });
    }
  }
  if (!basisU) return undefined;
  const order = (s: MouldSpot) => (s.level === "risk" ? 0 : 1) + (s.furniture ? 0 : 0.5);
  return {
    roomId,
    spots: spots.sort((a, b) => order(a) - order(b)),
    basis: {
      uValue: basisU.u,
      uSource: basisU.source,
      ...(year === undefined ? {} : { year }),
      insideCelsius: inside,
      insideMeasured: climate.celsius !== undefined,
      humidity,
      humiditySource: source,
      outsideCelsius: outside,
      outsideMeasured: options.outsideCelsius !== undefined,
    },
  };
}
