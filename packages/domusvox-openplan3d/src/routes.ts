/**
 * Service lines between openPlan3D and the house (#555): the lines drawn in
 * the editor (fork #83) become the house's routes, and go back on the next
 * load. openPlan3D keeps them per floor in cm, on the plan laid straight for
 * it; the house keeps them in metres, in its own coordinates.
 */
import {
  ROUTE_KINDS,
  GUTTER_PROFILES,
  ROUTE_MEDIA,
  ROUTE_RUNS,
  type House,
  type Point,
  type Route,
  type RouteKind,
  type GutterProfile,
  type RouteMedium,
  type RouteRun,
} from "@domusvox/core";
import { reverseTurn, turnPoints, type PlanTurn } from "./rotate.ts";

type Rec = Readonly<Record<string, unknown>>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec) : []);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const text = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() !== "" ? v : undefined;
const mm = (n: number) => Math.round(n * 1000) / 1000;
const tenthMm = (n: number) => Math.round(n * 10000) / 10000;

/** The floors of openPlan3D's project that belong to the house, not to the plot or a shed. */
export function houseFloors(project: Rec): Rec[] {
  const buildings = list(project.buildings).map((b) => b.id);
  const house = buildings[0];
  const site = isRec(project.site) ? project.site.id : undefined;
  return list(project.floors).filter(
    (f) =>
      (site === undefined || f.buildingId !== site) &&
      (house === undefined || !buildings.includes(f.buildingId) || f.buildingId === house),
  );
}

const marks = (v: unknown, count: number): number[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const ok = v.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < count);
  return ok.length > 0 ? [...new Set(ok)].sort((a, b) => a - b) : undefined;
};

/** One of openPlan3D's service lines as a route of the house, or undefined when broken. */
function routeOf(line: Rec, floorId: string, turn: PlanTurn | undefined): Route | undefined {
  const id = text(line.id);
  const kind = (ROUTE_KINDS as readonly unknown[]).includes(line.kind)
    ? (line.kind as RouteKind)
    : undefined;
  const raw = list(line.points).filter((p) => isNum(p.x) && isNum(p.y));
  if (!id || !kind || raw.length < 2) return undefined;
  const back = turnPoints(
    raw.map((p) => [(p.x as number) / 100, (p.y as number) / 100] as const),
    turn && reverseTurn(turn),
  );
  const points: Point[] = back.map(([x, y]) => ({ x: mm(x), y: mm(y) }));
  const run = (ROUTE_RUNS as readonly unknown[]).includes(line.run)
    ? (line.run as RouteRun)
    : undefined;
  const medium =
    kind === "water" && (ROUTE_MEDIA as readonly unknown[]).includes(line.medium)
      ? (line.medium as RouteMedium)
      : undefined;
  const junctions = marks(line.junctions, points.length);
  const breaks = marks(line.breaks, points.length);
  const content = text(line.content);
  const note = text(line.note);
  const connection = text(line.connection);
  return {
    id,
    kind,
    floorId,
    points,
    height: mm(isNum(line.height) ? line.height / 100 : 0),
    ...(run && { run }),
    ...(medium && { medium }),
    ...(isNum(line.diameter) && line.diameter > 0 && { diameter: tenthMm(line.diameter / 100) }),
    ...((line.fall === "start" || line.fall === "end") && { fall: line.fall }),
    ...((GUTTER_PROFILES as readonly unknown[]).includes(line.profile) && {
      profile: line.profile as GutterProfile,
    }),
    ...(content !== undefined && { content }),
    ...(note !== undefined && { note }),
    ...(junctions && { junctions }),
    ...(breaks && { breaks }),
    ...(connection !== undefined && { connection }),
    ...(line.suggested === true && { suggested: true }),
  };
}

/**
 * The service lines of openPlan3D's project as routes of the house, on the
 * house's floors matched by level. `turn` is how the plan was laid straight
 * for the editor; the points are turned back. Lines on floors the house does
 * not have, or broken ones, are left out.
 */
export function routesFromProject(
  project: unknown,
  house: House,
  turn: PlanTurn | undefined,
): Route[] {
  if (!isRec(project)) return [];
  const routes: Route[] = [];
  const seen = new Set<string>();
  for (const floor of houseFloors(project)) {
    const own = house.building.floors.find((f) => f.level === floor.level);
    if (!own) continue;
    for (const line of list(floor.serviceLines)) {
      const route = routeOf(line, own.id, turn);
      if (!route || seen.has(route.id)) continue;
      seen.add(route.id);
      routes.push(route);
    }
  }
  return routes;
}

/** A route as openPlan3D's service line, in cm on the plan laid straight by `turn`. */
export function lineOf(route: Route, turn: PlanTurn | undefined): Rec {
  const cm = (m: number) => Math.round(m * 1000) / 10;
  const points = turnPoints(
    route.points.map((p) => [p.x, p.y] as const),
    turn,
  ).map(([x, y]) => ({ x: cm(x), y: cm(y) }));
  return {
    id: route.id,
    kind: route.kind,
    points,
    height: cm(route.height),
    ...(route.run && { run: route.run }),
    ...(route.medium && { medium: route.medium }),
    ...(route.diameter !== undefined && { diameter: Math.round(route.diameter * 10000) / 100 }),
    ...(route.fall && { fall: route.fall }),
    ...(route.profile && { profile: route.profile }),
    ...(route.content !== undefined && { content: route.content }),
    ...(route.note !== undefined && { note: route.note }),
    ...(route.junctions && { junctions: [...route.junctions] }),
    ...(route.breaks && { breaks: [...route.breaks] }),
    ...(route.connection !== undefined && { connection: route.connection }),
    ...(route.suggested === true && { suggested: true }),
  };
}

/**
 * openPlan3D's project with the house's routes as the service lines of its
 * floors, so lines kept in the house come back into the editor (on another
 * device, after a restore). Each house floor of the project gets exactly the
 * routes of the house floor on its level; other floors stay as they are.
 */
export function withProjectRoutes(
  project: unknown,
  house: House,
  turn: PlanTurn | undefined,
): unknown {
  if (!isRec(project) || !Array.isArray(project.floors)) return project;
  const own = new Set(houseFloors(project));
  const routes = house.routes ?? [];
  return {
    ...project,
    floors: project.floors.map((floor: unknown) => {
      if (!isRec(floor) || !own.has(floor)) return floor;
      const level = house.building.floors.find((f) => f.level === floor.level);
      const lines = level ? routes.filter((r) => r.floorId === level.id) : [];
      if (lines.length === 0 && !Array.isArray(floor.serviceLines)) return floor;
      return { ...floor, serviceLines: lines.map((r) => lineOf(r, turn)) };
    }),
  };
}
