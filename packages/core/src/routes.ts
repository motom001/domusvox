/**
 * Routes: stage 2 of every installation (#464, #555, D63).
 *
 * A route is a service line drawn in the plan editor: a cable, pipe, duct or
 * conduit from point to point on one floor, with where it lies (wall, floor,
 * ceiling, ground, surface) and how high. It may name the connection it
 * carries (stage 1, see connections.ts); that link may dangle when the
 * connection goes away, as links to the smart home do, and nothing breaks.
 *
 * Kinds are the editor's line kinds (openPlan3D fork #83). In IFC 4.3 a route
 * is an IfcCableSegment, IfcPipeSegment, IfcDuctSegment or
 * IfcCableCarrierSegment (conduit), placed in its storey.
 */
import type { Trade } from "./connections.ts";
import type { House, Point } from "./model.ts";

/** What a line carries, as the editor names it. */
export const ROUTE_KINDS = [
  "electrical",
  "water",
  "heating",
  "gas",
  "air",
  "ventilation",
  "conduit",
  "network",
  "other",
] as const;
export type RouteKind = (typeof ROUTE_KINDS)[number];

/** Where a line lies; "eave" is a gutter along the eaves (openPlan3D fork #343). */
export const ROUTE_RUNS = ["wall", "floor", "ceiling", "ground", "surface", "eave"] as const;
export type RouteRun = (typeof ROUTE_RUNS)[number];

/**
 * What a water line carries (openPlan3D fork #340): cold or hot drinking water, waste water, or
 * rainwater in gutters and downpipes (fork #343).
 */
export const ROUTE_MEDIA = ["cold", "hot", "waste", "rain"] as const;
export type RouteMedium = (typeof ROUTE_MEDIA)[number];

/** A gutter's profile (fork #343). */
export const GUTTER_PROFILES = ["halfRound", "box"] as const;
export type GutterProfile = (typeof GUTTER_PROFILES)[number];

/** The trade each kind belongs to; compressed air and empty conduits count as other. */
export const ROUTE_TRADE: Record<RouteKind, Trade> = {
  electrical: "electrical",
  water: "water",
  heating: "heating",
  gas: "gas",
  air: "other",
  ventilation: "ventilation",
  conduit: "other",
  network: "network",
  other: "other",
};

/** IFC 4.3 class and predefined type per kind. */
export const ROUTE_IFC: Record<RouteKind, { readonly code: string; readonly type: string }> = {
  electrical: { code: "IfcCableSegment", type: "CABLESEGMENT" },
  network: { code: "IfcCableSegment", type: "CABLESEGMENT" },
  water: { code: "IfcPipeSegment", type: "RIGIDSEGMENT" },
  heating: { code: "IfcPipeSegment", type: "RIGIDSEGMENT" },
  gas: { code: "IfcPipeSegment", type: "RIGIDSEGMENT" },
  air: { code: "IfcPipeSegment", type: "RIGIDSEGMENT" },
  ventilation: { code: "IfcDuctSegment", type: "RIGIDSEGMENT" },
  conduit: { code: "IfcCableCarrierSegment", type: "CONDUITSEGMENT" },
  other: { code: "IfcPipeSegment", type: "NOTDEFINED" },
};

export interface Route {
  readonly id: string;
  readonly kind: RouteKind;
  readonly floorId: string;
  /** Plan points in metres, in the house's coordinates; at least two. */
  readonly points: readonly Point[];
  /** Height above the floor surface in metres; below zero under the floor or in the ground. */
  readonly height: number;
  readonly run?: RouteRun;
  /** For water lines: cold, hot or waste water. */
  readonly medium?: RouteMedium;
  /** Outer diameter in metres; missing means the usual size of the kind. */
  readonly diameter?: number;
  /** For gutters and drains: the end the water runs to, the first or the last point. */
  readonly fall?: "start" | "end";
  /** For gutters: half-round or box. */
  readonly profile?: GutterProfile;
  /** What runs through it, e.g. "speaker cable" in a conduit, or "empty". */
  readonly content?: string;
  readonly note?: string;
  /** Indices of points marked as a junction box. */
  readonly junctions?: readonly number[];
  /** Indices of points where the line is interrupted or blocked. */
  readonly breaks?: readonly number[];
  /** The id of the connection it carries (connectionsOf), e.g. "circuit-kitchen>kitchen". */
  readonly connection?: string;
  /** Suggested and not yet confirmed (#465): a first guess, drawn lighter. */
  readonly suggested?: boolean;
}

export function routesOf(house: House, trade?: Trade): Route[] {
  const all = house.routes ?? [];
  return trade ? all.filter((r) => ROUTE_TRADE[r.kind] === trade) : [...all];
}

export function routesOnFloor(house: House, floorId: string): Route[] {
  return (house.routes ?? []).filter((r) => r.floorId === floorId);
}

/** The lines that carry a connection: from a socket, see where its cable runs. */
export function routesFor(house: House, connectionId: string): Route[] {
  return (house.routes ?? []).filter((r) => r.connection === connectionId);
}

/** Length along the points in metres, without the way up or down at the ends. */
export function routeLength(route: Route): number {
  let total = 0;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1];
    const b = route.points[i];
    if (a && b) total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

/** The house with these routes on its floors; an empty list drops the field. */
export function withRoutes(house: House, routes: readonly Route[]): House {
  if (routes.length > 0) return { ...house, routes };
  if (house.routes === undefined) return house;
  return Object.fromEntries(Object.entries(house).filter(([key]) => key !== "routes")) as House;
}

/** What is wrong with the routes part of a house, for validate(). */
export function routeProblems(
  input: unknown,
  floorIds: ReadonlySet<unknown>,
  used: ReadonlySet<unknown>,
): string[] {
  const problems: string[] = [];
  const problem = (text: string) => problems.push(text);
  if (!Array.isArray(input)) return ["routes must be a list"];
  const isObj = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const ids = new Set<unknown>();
  input.forEach((r: unknown, i) => {
    const path = `routes[${String(i)}]`;
    if (!isObj(r)) {
      problem(`${path} must be an object`);
      return;
    }
    if (typeof r.id !== "string" || r.id === "") problem(`${path}.id is missing`);
    else if (ids.has(r.id) || used.has(r.id)) problem(`${path}.id "${r.id}" is used twice`);
    else ids.add(r.id);
    if (!(ROUTE_KINDS as readonly unknown[]).includes(r.kind))
      problem(`${path}.kind must be one of ${ROUTE_KINDS.join(", ")}`);
    if (!floorIds.has(r.floorId)) problem(`${path}.floorId must name a floor`);
    const points = Array.isArray(r.points) ? r.points : undefined;
    if (!points || points.length < 2) problem(`${path}.points needs at least two points`);
    else if (!points.every((p: unknown) => isObj(p) && isNum(p.x) && isNum(p.y)))
      problem(`${path}.points need x and y`);
    if (!isNum(r.height)) problem(`${path}.height must be a number`);
    if (r.run !== undefined && !(ROUTE_RUNS as readonly unknown[]).includes(r.run))
      problem(`${path}.run must be one of ${ROUTE_RUNS.join(", ")}`);
    if (r.medium !== undefined && !(ROUTE_MEDIA as readonly unknown[]).includes(r.medium))
      problem(`${path}.medium must be one of ${ROUTE_MEDIA.join(", ")}`);
    if (r.diameter !== undefined && !(isNum(r.diameter) && r.diameter > 0))
      problem(`${path}.diameter must be above zero`);
    if (r.fall !== undefined && r.fall !== "start" && r.fall !== "end")
      problem(`${path}.fall must be start or end`);
    if (r.profile !== undefined && !(GUTTER_PROFILES as readonly unknown[]).includes(r.profile))
      problem(`${path}.profile must be one of ${GUTTER_PROFILES.join(", ")}`);
    for (const key of ["content", "note", "connection"] as const) {
      if (r[key] !== undefined && typeof r[key] !== "string")
        problem(`${path}.${key} must be text`);
    }
    if (r.suggested !== undefined && typeof r.suggested !== "boolean")
      problem(`${path}.suggested must be true or false`);
    for (const key of ["junctions", "breaks"] as const) {
      const marks = r[key];
      if (marks === undefined) continue;
      const count = points?.length ?? 0;
      if (
        !Array.isArray(marks) ||
        !marks.every(
          (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) < count,
        )
      )
        problem(`${path}.${key} must be point numbers`);
    }
  });
  return problems;
}
