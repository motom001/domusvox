/**
 * Risers (openPlan3D fork #340): an upright pipe or duct through the floors of
 * the house, such as a waste water stack or a cable shaft. It stands at one
 * place of the plan from its lowest floor up to its highest, and may come out
 * of the wall on a floor at a height, where the lines of that floor join it.
 *
 * In IFC 4.3 a riser is an IfcPipeSegment (or IfcDuctSegment) standing
 * upright through the storeys it spans.
 */
import { buildingFloors, type House, type Point } from "./model.ts";
import { ROUTE_KINDS, ROUTE_MEDIA, type RouteKind, type RouteMedium } from "./routes.ts";

export interface Riser {
  readonly id: string;
  readonly kind: RouteKind;
  /** For water risers: cold, hot or waste water. */
  readonly medium?: RouteMedium;
  /** Where it stands on the plan, in metres, in the house's coordinates. */
  readonly position: Point;
  /** The lowest floor it starts on. */
  readonly fromFloorId: string;
  /** The highest floor it reaches; the same floor for a riser on one floor only. */
  readonly toFloorId: string;
  /** Outer diameter in metres; missing means the usual size of the kind. */
  readonly diameter?: number;
  /** Where lines join it, per floor: height above that floor's surface in metres. */
  readonly outlets?: Readonly<Record<string, number>>;
}

/** The storeys a riser passes, from the lowest up, by level (never the plot round the house). */
export function riserFloorIds(house: House, riser: Riser): string[] {
  const floors = buildingFloors(house).sort((a, b) => a.level - b.level);
  const from = floors.find((f) => f.id === riser.fromFloorId)?.level;
  const to = floors.find((f) => f.id === riser.toFloorId)?.level ?? from;
  if (from === undefined || to === undefined) return [];
  const [low, high] = from <= to ? [from, to] : [to, from];
  return floors.filter((f) => f.level >= low && f.level <= high).map((f) => f.id);
}

/** The risers that pass through a floor. */
export function risersOnFloor(house: House, floorId: string): Riser[] {
  return (house.risers ?? []).filter((r) => riserFloorIds(house, r).includes(floorId));
}

/** The house with these risers; an empty list drops the field. */
export function withRisers(house: House, risers: readonly Riser[]): House {
  if (risers.length > 0) return { ...house, risers };
  if (house.risers === undefined) return house;
  return Object.fromEntries(Object.entries(house).filter(([key]) => key !== "risers")) as House;
}

/** What is wrong with the risers part of a house, for validate(). */
export function riserProblems(
  input: unknown,
  floorIds: ReadonlySet<unknown>,
  used: ReadonlySet<unknown>,
): string[] {
  const problems: string[] = [];
  const problem = (text: string) => problems.push(text);
  if (!Array.isArray(input)) return ["risers must be a list"];
  const isObj = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const ids = new Set<unknown>();
  input.forEach((r: unknown, i) => {
    const path = `risers[${String(i)}]`;
    if (!isObj(r)) {
      problem(`${path} must be an object`);
      return;
    }
    if (typeof r.id !== "string" || r.id === "") problem(`${path}.id is missing`);
    else if (ids.has(r.id) || used.has(r.id)) problem(`${path}.id "${r.id}" is used twice`);
    else ids.add(r.id);
    if (!(ROUTE_KINDS as readonly unknown[]).includes(r.kind))
      problem(`${path}.kind must be one of ${ROUTE_KINDS.join(", ")}`);
    if (r.medium !== undefined && !(ROUTE_MEDIA as readonly unknown[]).includes(r.medium))
      problem(`${path}.medium must be one of ${ROUTE_MEDIA.join(", ")}`);
    if (!isObj(r.position) || !isNum(r.position.x) || !isNum(r.position.y))
      problem(`${path}.position needs x and y`);
    if (!floorIds.has(r.fromFloorId)) problem(`${path}.fromFloorId must name a floor`);
    if (!floorIds.has(r.toFloorId)) problem(`${path}.toFloorId must name a floor`);
    if (r.diameter !== undefined && !(isNum(r.diameter) && r.diameter > 0))
      problem(`${path}.diameter must be above zero`);
    if (r.outlets !== undefined) {
      if (!isObj(r.outlets)) problem(`${path}.outlets must map floors to heights`);
      else
        for (const [floor, height] of Object.entries(r.outlets)) {
          if (!floorIds.has(floor)) problem(`${path}.outlets.${floor} must name a floor`);
          else if (!isNum(height)) problem(`${path}.outlets.${floor} must be a number`);
        }
    }
  });
  return problems;
}
