/**
 * Turns the answers of the setup assistant ("Start from the address") into a
 * first house model: the building with its floors and site, the part that is
 * the person's own home, and no rooms yet.
 */

import {
  HOUSE_SCHEMA,
  type Floor,
  type FloorKind,
  type House,
  type LocalizedName,
  type Point,
} from "./model.ts";
import type { RoofShape } from "./roof.ts";
import { extentOutline, type ApartmentExtent } from "./extent.ts";
import { wallsFromOutline } from "./plan-edit.ts";
import { openRing, type OutdoorUse, type Site } from "./site.ts";

export type OwnArea =
  | { readonly kind: "house" }
  /** An apartment on one or more floors, by level (0 = ground floor). */
  | {
      readonly kind: "apartment";
      readonly levels: readonly number[];
      /** Where on those floors, roughly; the whole floor if missing. */
      readonly extent?: ApartmentExtent;
    };

export interface SetupAnswers {
  readonly site: Site;
  /** Floors above ground, as confirmed by the person (at least 1). */
  readonly levels: number;
  /** Whether the house has a basement. */
  readonly basement?: boolean;
  /** How much of the house has a basement below it (0 to 1); unknown if missing. */
  readonly basementShare?: number;
  /** What each floor above ground is, from the ground floor up; full floors if missing. */
  readonly floorKinds?: readonly FloorKind[];
  /** The roof as the person confirmed it, and its gable ends by facade index. */
  readonly roof?: RoofShape;
  readonly gables?: readonly number[];
  readonly area: OwnArea;
  /** The garden: the person's own, shared with others, or none. */
  readonly garden?: OutdoorUse | "none";
}

const ORDINAL_EN = (n: number) =>
  `${String(n)}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/** The usual name of a floor by level and kind, in English and German. */
export function floorName(level: number, kind?: FloorKind): LocalizedName {
  if (kind === "attic") return { en: "Attic", de: "Dachgeschoss" };
  if (kind === "attic-unused") return { en: "Attic (not converted)", de: "Dachboden" };
  if (kind === "top-loft") return { en: "Top loft", de: "Spitzboden" };
  if (level === 0) return { en: "Ground floor", de: "Erdgeschoss" };
  if (level === -1) return { en: "Basement", de: "Keller" };
  if (level < 0)
    return { en: `Basement ${String(-level)}`, de: `${String(-level)}. Untergeschoss` };
  return { en: `${ORDINAL_EN(level)} floor`, de: `${String(level)}. Obergeschoss` };
}

export function floorId(level: number): string {
  return level < 0
    ? `basement-${String(-level)}`
    : level === 0
      ? "ground"
      : `floor-${String(level)}`;
}

/** The first house model from the setup answers. */
export function houseFromSetup(
  answers: SetupAnswers,
  name: LocalizedName = { en: "My home", de: "Mein Zuhause" },
): House {
  const count = Math.max(1, Math.round(answers.levels));
  const floors: Floor[] = [];
  if (answers.basement) {
    floors.push({ id: floorId(-1), name: floorName(-1), level: -1, kind: "basement" });
  }
  for (let level = 0; level < count; level++) {
    const kind = answers.floorKinds?.[level] ?? "full";
    floors.push({ id: floorId(level), name: floorName(level, kind), level, kind });
  }
  const area = answers.area;
  const own = area.kind === "apartment" ? floors.filter((f) => area.levels.includes(f.level)) : [];
  const garden = answers.garden;
  const site: Site = {
    ...answers.site,
    levels: count,
    ...(answers.roof ? { roof: answers.roof } : {}),
    ...(answers.basement && answers.basementShare !== undefined
      ? { basementShare: answers.basementShare }
      : {}),
    ...(answers.gables && answers.gables.length > 0 ? { gables: answers.gables } : {}),
    outdoor: garden && garden !== "none" ? [{ id: "garden", kind: "garden", use: garden }] : [],
  };
  return {
    schema: HOUSE_SCHEMA,
    building: { name, floors, site },
    apartment: {
      ...(own.length > 0 ? { floorIds: own.map((f) => f.id) } : {}),
      ...(area.kind === "apartment" && area.extent ? { extent: area.extent } : {}),
      rooms: [],
    },
    household: { devices: [] },
  };
}

/**
 * Floors of other households that get the building's outer walls as a shell
 * (#298): full floors and basements, so the home does not float in the air in
 * 3D. Not the attic or the loft: there the roof shapes the space, with sloping
 * ceilings that straight walls of full height would get wrong.
 */
export function isShellFloor(floor: Floor): boolean {
  return floor.kind === undefined || floor.kind === "full" || floor.kind === "basement";
}

/**
 * The outline the outer walls of a floor stand in, as `withOuterWalls` draws
 * them: the person's part of the house on their own floors, the whole house
 * on the others. Empty without an outline.
 */
export function outerRing(house: House, floorId: string): Point[] {
  const site = house.building.site;
  const outline = site ? openRing(site.outline) : [];
  if (outline.length < 3) return [];
  const own = house.apartment.floorIds;
  const extent = house.apartment.extent;
  if (extent && (!own || own.includes(floorId))) {
    const ring = openRing(extentOutline(outline, extent));
    return ring.length >= 3 ? ring : [];
  }
  return outline;
}

/**
 * The floor plan frame (#206): the outer walls along the outline found for
 * the address, on every floor that is the person's own (all floors of a
 * house; for an apartment only its floors and its part of the outline).
 * Other households' full floors and basements get the whole outline as a
 * locked shell (#298). Floors that already have walls keep them as they are.
 */
export function withOuterWalls(house: House): House {
  const site = house.building.site;
  const outline = site ? openRing(site.outline) : [];
  if (outline.length < 3) return house;
  const extent = house.apartment.extent;
  const ring = extent ? openRing(extentOutline(outline, extent)) : outline;
  if (ring.length < 3) return house;
  const own = house.apartment.floorIds;
  const floors = own
    ? house.building.floors.filter((f) => own.includes(f.id))
    : house.building.floors;
  const shell = own
    ? house.building.floors.filter((f) => !own.includes(f.id) && isShellFloor(f))
    : [];
  let next = house;
  for (const [floor, walls] of [
    ...floors.map((f) => [f, ring] as const),
    ...shell.map((f) => [f, outline] as const),
  ]) {
    if ((next.apartment.walls ?? []).some((w) => w.floorId === floor.id)) continue;
    next = wallsFromOutline(next, floor.id, walls);
  }
  return next;
}
