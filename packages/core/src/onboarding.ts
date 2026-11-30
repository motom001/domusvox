/**
 * Turns the answers of the setup assistant ("Start from the address") into a
 * first house model: the building with its floors and site, the part that is
 * the person's own home, and no rooms yet.
 */

import { HOUSE_SCHEMA, type Floor, type House, type LocalizedName } from "./model.ts";
import type { ApartmentExtent } from "./extent.ts";
import type { OutdoorUse, Site } from "./site.ts";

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
  readonly area: OwnArea;
  /** The garden: the person's own, shared with others, or none. */
  readonly garden?: OutdoorUse | "none";
}

const ORDINAL_EN = (n: number) =>
  `${String(n)}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/** The usual name of a floor by level, in English and German. */
export function floorName(level: number): LocalizedName {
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
  if (answers.basement) floors.push({ id: floorId(-1), name: floorName(-1), level: -1 });
  for (let level = 0; level < count; level++) {
    floors.push({ id: floorId(level), name: floorName(level), level });
  }
  const area = answers.area;
  const own = area.kind === "apartment" ? floors.filter((f) => area.levels.includes(f.level)) : [];
  const garden = answers.garden;
  const site: Site = {
    ...answers.site,
    levels: count,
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
