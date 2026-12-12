/**
 * Risers between openPlan3D and the house (#753, fork #340): openPlan3D keeps
 * a riser on its lowest floor, in cm, with the highest floor it reaches and
 * where it comes out per floor. The house keeps it in metres, in its own
 * coordinates, with floors matched by level.
 */
import {
  ROUTE_KINDS,
  ROUTE_MEDIA,
  type House,
  type Riser,
  type RouteKind,
  type RouteMedium,
} from "@domusvox/core";
import { houseFloors } from "./routes.ts";
import { reverseTurn, turnPoints, type PlanTurn } from "./rotate.ts";

type Rec = Readonly<Record<string, unknown>>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec) : []);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const mm = (n: number) => Math.round(n * 1000) / 1000;
const cm = (m: number) => Math.round(m * 1000) / 10;
const turnOne = (x: number, y: number, turn: PlanTurn | undefined): readonly [number, number] =>
  turnPoints([[x, y]], turn)[0] ?? [x, y];

/** The risers of openPlan3D's project as risers of the house; broken ones and other floors are left out. */
export function risersFromProject(
  project: unknown,
  house: House,
  turn: PlanTurn | undefined,
): Riser[] {
  if (!isRec(project)) return [];
  const floors = houseFloors(project);
  const own = new Map(
    floors.flatMap((f) => {
      const match = house.building.floors.find((h) => h.level === f.level);
      return match && typeof f.id === "string" ? [[f.id, match.id] as const] : [];
    }),
  );
  const risers: Riser[] = [];
  const seen = new Set<string>();
  for (const floor of floors) {
    const from = typeof floor.id === "string" ? own.get(floor.id) : undefined;
    if (!from) continue;
    for (const r of list(floor.risers)) {
      const id = typeof r.id === "string" && r.id !== "" ? r.id : undefined;
      const kind = (ROUTE_KINDS as readonly unknown[]).includes(r.kind)
        ? (r.kind as RouteKind)
        : undefined;
      const p =
        isRec(r.position) && isNum(r.position.x) && isNum(r.position.y) ? r.position : undefined;
      if (!id || !kind || !p || seen.has(id)) continue;
      seen.add(id);
      const [x, y] = turnOne(
        (p.x as number) / 100,
        (p.y as number) / 100,
        turn && reverseTurn(turn),
      );
      const medium =
        kind === "water" && (ROUTE_MEDIA as readonly unknown[]).includes(r.medium)
          ? (r.medium as RouteMedium)
          : undefined;
      const outlets = Object.fromEntries(
        Object.entries(isRec(r.outlets) ? r.outlets : {}).flatMap(([floorId, h]) => {
          const to = own.get(floorId);
          return to && isNum(h) ? [[to, mm(h / 100)] as const] : [];
        }),
      );
      risers.push({
        id,
        kind,
        ...(medium && { medium }),
        position: { x: mm(x), y: mm(y) },
        fromFloorId: from,
        toFloorId: (typeof r.toFloorId === "string" ? own.get(r.toFloorId) : undefined) ?? from,
        ...(isNum(r.diameter) && r.diameter > 0 && { diameter: mm(r.diameter / 100) }),
        ...(Object.keys(outlets).length > 0 && { outlets }),
      });
    }
  }
  return risers;
}

/**
 * openPlan3D's project with the house's risers on their lowest floors, so
 * risers kept in the house come back into the editor. Each house floor of
 * the project gets exactly the risers starting on the house floor of its level.
 */
export function withProjectRisers(
  project: unknown,
  house: House,
  turn: PlanTurn | undefined,
): unknown {
  if (!isRec(project) || !Array.isArray(project.floors)) return project;
  const floors = houseFloors(project);
  const own = new Set(floors);
  const projectFloor = new Map(
    house.building.floors.flatMap((h) => {
      const match = floors.find((f) => f.level === h.level);
      return match && typeof match.id === "string" ? [[h.id, match.id] as const] : [];
    }),
  );
  const risers = house.risers ?? [];
  return {
    ...project,
    floors: project.floors.map((floor: unknown) => {
      if (!isRec(floor) || !own.has(floor)) return floor;
      const level = house.building.floors.find((f) => f.level === floor.level);
      const here = level ? risers.filter((r) => r.fromFloorId === level.id) : [];
      if (here.length === 0 && !Array.isArray(floor.risers)) return floor;
      return {
        ...floor,
        risers: here.map((r) => {
          const [x, y] = turnOne(r.position.x, r.position.y, turn);
          const outlets = Object.fromEntries(
            Object.entries(r.outlets ?? {}).flatMap(([f, h]) => {
              const to = projectFloor.get(f);
              return to ? [[to, cm(h)] as const] : [];
            }),
          );
          return {
            id: r.id,
            kind: r.kind,
            ...(r.medium && { medium: r.medium }),
            position: { x: cm(x), y: cm(y) },
            toFloorId: projectFloor.get(r.toFloorId) ?? floor.id,
            ...(r.diameter !== undefined && { diameter: cm(r.diameter) }),
            ...(Object.keys(outlets).length > 0 && { outlets }),
          };
        }),
      };
    }),
  };
}
