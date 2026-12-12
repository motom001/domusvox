/**
 * Enough fall for the waste water (#753): from each drain of a sink, toilet,
 * shower, bathtub or washing machine to the waste water riser it runs to.
 *
 * The rule package holds the numbers, each with its source. Values of a
 * standard are taken from it, never from memory; usual heights that no
 * standard fixes are marked as such and can be changed per device
 * (Furniture.drainHeight).
 *
 * The way is the waste water line drawn from the device to the riser. Without
 * one it is estimated along the walls, as two legs at a right angle, and the
 * finding says so.
 */
import type { Furniture, House, Point } from "./model.ts";
import { risersOnFloor, type Riser } from "./risers.ts";
import { routeLength, routesOnFloor, type Route } from "./routes.ts";

/**
 * Limits of an unventilated single connection pipe (unbelüftete
 * Einzelanschlussleitung), the usual pipe from one device to the stack in a
 * home. Source: DIN EN 12056-2:2001-01, Table 5 (system I), applied in
 * Germany together with DIN 1986-100:2016-12. Beyond them the pipe needs a
 * vent or a larger size, which a plumber designs.
 *
 * Cited after the teaching notes "Gebäudeentwässerung – Auslegung von
 * Abwasseranlagen" (Jade Hochschule, chapter IV.1.3.1) and "Bemessung von
 * Schmutzwasserleitungen" (SBZ Monteur, Table 2).
 */
export const DRAIN_RULES = {
  /** Least fall as a ratio: 1 cm per metre. */
  minFall: 0.01,
  /** Longest pipe in metres. */
  maxLength: 4,
  /** Largest drop from the trap to the stack in metres. */
  maxDrop: 1,
  /** Most 90° bends; not checked yet, since a drawn line does not tell bends from fittings. */
  maxBends: 3,
  source: "DIN EN 12056-2:2001-01 Table 5 with DIN 1986-100:2016-12",
} as const;

/** Devices with a drain, by furniture category. */
export const DRAIN_FIXTURE_CATEGORIES = [
  "sink",
  "toilet",
  "shower",
  "bathtub",
  "washerDryer",
  "washer",
  "dishwasher",
] as const;
export type DrainFixtureCategory = (typeof DRAIN_FIXTURE_CATEGORIES)[number];

/**
 * Usual height of the drain outlet above the finished floor, in metres. No
 * standard fixes these; they are common installation heights and depend on
 * the product, so each device can carry its own (Furniture.drainHeight).
 * Shower and bathtub drain at the floor; the trap lies in the screed.
 */
export const DRAIN_FIXTURES: Record<DrainFixtureCategory, { readonly height: number }> = {
  sink: { height: 0.55 },
  toilet: { height: 0.22 },
  shower: { height: 0 },
  bathtub: { height: 0.05 },
  washerDryer: { height: 0.6 },
  washer: { height: 0.6 },
  dishwasher: { height: 0.5 },
};

/** How far the end of a drawn line may lie from a device or riser and still join it, in metres. */
const JOIN = 0.3;

export type DrainCode = "drain-fall-low" | "drain-long" | "drain-drop-high";

export interface DrainCheck {
  readonly code: DrainCode;
  /** Always "unusual": with a lifting unit even a drain below the riser outlet is meant, so it can be accepted. */
  readonly level: "unusual";
  readonly floorId: string;
  readonly fixtureId: string;
  readonly riserId: string;
  /** The drawn line used as the way, if there is one. */
  readonly routeId?: string;
  /** Length of the way in metres. */
  readonly length: number;
  /** Height difference from the drain to the riser outlet in metres. */
  readonly drop: number;
  /** Fall as a ratio, drop / length. */
  readonly fall: number;
  /** True when the way is estimated along the walls, not drawn. */
  readonly estimated: boolean;
  /** The measured value and the limit of the rule: fall ratio, length or drop in metres. */
  readonly value: number;
  readonly limit: number;
}

const isFixture = (f: Furniture): f is Furniture & { category: DrainFixtureCategory } =>
  (DRAIN_FIXTURE_CATEGORIES as readonly string[]).includes(f.category);

/** The usual or given drain height of a device. */
export function drainHeight(f: Furniture): number | undefined {
  if (!isFixture(f)) return undefined;
  return f.drainHeight ?? DRAIN_FIXTURES[f.category].height;
}

function centre(points: readonly Point[]): Point {
  const n = points.length || 1;
  return {
    x: points.reduce((s, p) => s + p.x, 0) / n,
    y: points.reduce((s, p) => s + p.y, 0) / n,
  };
}

/** Whether a point lies on or near a footprint: inside its box grown by JOIN. */
function nearFootprint(p: Point, footprint: readonly Point[]): boolean {
  const xs = footprint.map((q) => q.x);
  const ys = footprint.map((q) => q.y);
  return (
    p.x >= Math.min(...xs) - JOIN &&
    p.x <= Math.max(...xs) + JOIN &&
    p.y >= Math.min(...ys) - JOIN &&
    p.y <= Math.max(...ys) + JOIN
  );
}

const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) <= JOIN;

const isWasteRiser = (r: Riser) => r.kind === "water" && r.medium === "waste";
const isWasteRoute = (r: Route) => r.kind === "water" && r.medium === "waste";

interface Way {
  readonly riser: Riser;
  readonly length: number;
  readonly route?: Route;
}

/** The way from a device to a riser: a drawn waste line joining both, else the shortest estimate. */
function wayOf(
  fixture: Furniture,
  risers: readonly Riser[],
  routes: readonly Route[],
): Way | undefined {
  for (const route of routes) {
    const first = route.points[0];
    const last = route.points[route.points.length - 1];
    if (!first || !last) continue;
    for (const [a, b] of [
      [first, last],
      [last, first],
    ] as const) {
      const riser = risers.find((r) => near(b, r.position));
      if (riser && nearFootprint(a, fixture.footprint))
        return { riser, length: routeLength(route), route };
    }
  }
  const from = centre(fixture.footprint);
  let best: Way | undefined;
  for (const riser of risers) {
    const length = Math.abs(riser.position.x - from.x) + Math.abs(riser.position.y - from.y);
    if (!best || length < best.length) best = { riser, length };
  }
  return best;
}

/** Every device whose drain lacks fall, runs too far or drops too deep to its riser, per floor. */
export function drainChecks(house: House): DrainCheck[] {
  const out: DrainCheck[] = [];
  const roomFloor = new Map(house.apartment.rooms.map((r) => [r.id, r.floorId]));
  for (const floor of house.building.floors) {
    const risers = risersOnFloor(house, floor.id).filter(isWasteRiser);
    if (risers.length === 0) continue;
    const routes = routesOnFloor(house, floor.id).filter(isWasteRoute);
    for (const fixture of house.apartment.furniture ?? []) {
      if (roomFloor.get(fixture.roomId) !== floor.id) continue;
      const height = drainHeight(fixture);
      if (height === undefined || fixture.footprint.length === 0) continue;
      const way = wayOf(fixture, risers, routes);
      if (!way) continue;
      const outlet = way.riser.outlets?.[floor.id] ?? 0;
      const length = Math.max(way.length, 0.01);
      const drop = height - outlet;
      const fall = drop / length;
      const base = {
        floorId: floor.id,
        fixtureId: fixture.id,
        riserId: way.riser.id,
        ...(way.route && { routeId: way.route.id }),
        length,
        drop,
        fall,
        estimated: !way.route,
      };
      if (fall < DRAIN_RULES.minFall)
        out.push({
          ...base,
          code: "drain-fall-low",
          level: "unusual",
          value: fall,
          limit: DRAIN_RULES.minFall,
        });
      if (length > DRAIN_RULES.maxLength)
        out.push({
          ...base,
          code: "drain-long",
          level: "unusual",
          value: length,
          limit: DRAIN_RULES.maxLength,
        });
      if (drop > DRAIN_RULES.maxDrop)
        out.push({
          ...base,
          code: "drain-drop-high",
          level: "unusual",
          value: drop,
          limit: DRAIN_RULES.maxDrop,
        });
    }
  }
  return out;
}
