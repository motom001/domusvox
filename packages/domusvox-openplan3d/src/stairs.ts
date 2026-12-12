/**
 * Stairs from openPlan3D into the house (#772). openPlan3D draws a stair on
 * one floor, going up to the next or down to the one below, as a turned box
 * in cm with its flights inside. The house keeps only its walking line: foot,
 * head and length, in metres in the house's own coordinates, enough to walk
 * from floor to floor. How the stair looks stays in openPlan3D's project.
 */
import { STAIR_SHAPES, type House, type Point, type Stair, type StairShape } from "@domusvox/core";
import { reverseTurn, turnPoints, type PlanTurn } from "./rotate.ts";

type Rec = Readonly<Record<string, unknown>>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec) : []);
const num = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;
const mm = (n: number) => Math.round(n * 1000) / 1000;

/** Usual tread depth along the walking line, for a spiral stair, in metres. */
const TREAD = 0.25;

/** The floors of openPlan3D's project that belong to the house, not to the plot or a shed. */
function houseFloors(project: Rec): Rec[] {
  const buildings = list(project.buildings).map((b) => b.id);
  const house = buildings[0];
  const site = isRec(project.site) ? project.site.id : undefined;
  return list(project.floors).filter(
    (f) =>
      (site === undefined || f.buildingId !== site) &&
      (house === undefined || !buildings.includes(f.buildingId) || f.buildingId === house),
  );
}

/**
 * The walking line of a stair in its own frame, in cm, from where an up stair
 * starts to where it arrives: along the middle of each flight, as openPlan3D
 * lays them out (its stairPlanGeometry). Empty for a spiral.
 */
function walkingLine(type: string, w: number, d: number): [number, number][] {
  switch (type) {
    case "l-shaped":
      return [
        [0, d / 2],
        [0, 0],
        [w / 2, 0],
        [w / 2 + d / 2, 0],
      ];
    case "winder":
      return [
        [0, d / 2],
        [0, 0],
        [w / 2, -w / 2],
        [w / 2 + d / 2, -w / 2],
      ];
    case "u-shaped": {
      const x = w / 2 - (w * 0.425) / 2;
      return [
        [-x, d / 2],
        [-x, -d / 2],
        [x, -d / 2],
        [x, d / 2],
      ];
    }
    case "spiral":
      return [];
    default:
      return [
        [0, d / 2],
        [0, -d / 2],
      ];
  }
}

const lengthOf = (points: readonly (readonly [number, number])[]) =>
  points.reduce((sum, p, i) => {
    const q = points[i - 1];
    return q ? sum + Math.hypot(p[0] - q[0], p[1] - q[1]) : sum;
  }, 0);

/** An id the house accepts: lowercase letters, digits and dashes. */
function idOf(raw: string): string {
  // Cut first and split without a regular expression, so a long id cannot slow the save down.
  const parts = raw
    .slice(0, 58)
    .toLowerCase()
    .split(/[^a-z0-9]/)
    .filter((part) => part !== "");
  const id = parts.join("-") || "x";
  // A stair DomusVox handed over already carries its house id; it comes back unchanged.
  return id.startsWith("stair-") ? id : `stair-${id}`;
}

/**
 * The stairs of openPlan3D's project as stairs of the house, on the house's
 * floors matched by level. `turn` is how the plan was laid straight for the
 * editor; the points are turned back. A stair to a floor the house does not
 * have, or a broken one, is left out.
 */
export function stairsFromProject(
  project: unknown,
  house: House,
  turn: PlanTurn | undefined,
): Stair[] {
  if (!isRec(project)) return [];
  const byLevel = new Map(house.building.floors.map((f) => [f.level, f.id]));
  const out: Stair[] = [];
  const seen = new Set<string>();
  for (const floor of houseFloors(project)) {
    const level = num(floor.level, Number.NaN);
    for (const s of list(floor.stairs)) {
      if (typeof s.id !== "string" || !isRec(s.position)) continue;
      const down = s.direction === "down";
      const here = byLevel.get(level);
      const there = byLevel.get(down ? level - 1 : level + 1);
      if (!here || !there) continue;
      const w = num(s.width, 100);
      const d = num(s.depth, 300);
      const type = typeof s.stairType === "string" ? s.stairType : "straight";
      const mirrored = s.flipped === true && type !== "straight";
      const px = num(s.position.x, Number.NaN);
      const py = num(s.position.y, Number.NaN);
      if (!Number.isFinite(px) || !Number.isFinite(py) || w <= 0 || d <= 0) continue;
      const a = (num(s.rotation, 0) * Math.PI) / 180;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const local = walkingLine(type, w, d).map(([x, y]) => [mirrored ? -x : x, y] as const);
      const placed = (local.length > 0 ? local : [[0, 0] as const, [0, 0] as const]).map(
        ([x, y]) => [(px + x * c - y * sn) / 100, (py + x * sn + y * c) / 100] as const,
      );
      const back = turnPoints(placed, turn && reverseTurn(turn)).map(([x, y]): Point => ({
        x: mm(x),
        y: mm(y),
      }));
      const [middle] = turnPoints([[px / 100, py / 100]], turn && reverseTurn(turn));
      const centre: Point = { x: mm(middle?.[0] ?? px / 100), y: mm(middle?.[1] ?? py / 100) };
      const start = back[0];
      const end = back[back.length - 1];
      if (!start || !end) continue;
      const run =
        local.length > 0 ? lengthOf(local) / 100 : Math.max(1, num(s.riserCount, 14) * TREAD);
      const id = idOf(s.id);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        // An up stair starts here; a down stair arrives here from the floor below.
        floorId: down ? there : here,
        toFloorId: down ? here : there,
        foot: down ? end : start,
        head: down ? start : end,
        run: mm(run),
        width: mm(w / 100),
        ...(type === "straight"
          ? {}
          : {
              layout: {
                shape: (STAIR_SHAPES as readonly string[]).includes(type)
                  ? (type as StairShape)
                  : "straight",
                center: centre,
                rotation: mm(num(s.rotation, 0) - ((turn?.angle ?? 0) * 180) / Math.PI),
                depth: mm(d / 100),
                ...(mirrored ? { flipped: true } : {}),
              },
            }),
      });
    }
  }
  return out;
}

/** The house with these stairs; without any, the field is left out. */
export function withStairs(house: House, stairs: readonly Stair[]): House {
  if (stairs.length > 0) return { ...house, building: { ...house.building, stairs } };
  if (!house.building.stairs) return house;
  const building: { -readonly [K in keyof House["building"]]: House["building"][K] } = {
    ...house.building,
  };
  delete building.stairs;
  return { ...house, building };
}

/**
 * The house's stairs for openPlan3D's handoff file (its top-level `stairs`),
 * each a straight flight along its walking line, on the floor of its foot,
 * going up. Metres, like the rest of the file. The inverse of
 * {@link stairsFromProject} for a straight stair.
 */
export function stairsToHandoff(house: House): Rec[] {
  const level = new Map(house.building.floors.map((f) => [f.id, f.level]));
  const out: Rec[] = [];
  for (const s of house.building.stairs ?? []) {
    const story = level.get(s.floorId);
    if (story === undefined) continue;
    // A stair taken from the editor with its shape goes back as it was drawn.
    if (s.layout) {
      out.push({
        identifier: s.id,
        story,
        center: [s.layout.center.x, 0, s.layout.center.y],
        rotation: s.layout.rotation,
        width: s.width ?? 1,
        depth: s.layout.depth,
        stairType: s.layout.shape === "winder" ? "l-shaped" : s.layout.shape,
        direction: "up",
        ...(s.layout.flipped ? { flipped: true } : {}),
      });
      continue;
    }
    const dx = s.head.x - s.foot.x;
    const dy = s.head.y - s.foot.y;
    const length = Math.hypot(dx, dy);
    if (length <= 0) continue;
    out.push({
      identifier: s.id,
      story,
      center: [mm((s.foot.x + s.head.x) / 2), 0, mm((s.foot.y + s.head.y) / 2)],
      // The flight climbs along its own -y; a turn of a lays that onto (sin a, -cos a).
      rotation: mm((Math.atan2(dx / length, -dy / length) * 180) / Math.PI),
      width: s.width ?? 1,
      depth: mm(Math.max(length, s.run)),
      stairType: "straight",
      direction: "up",
    });
  }
  return out;
}
