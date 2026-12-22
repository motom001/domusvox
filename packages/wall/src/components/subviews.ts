import { frontDoorOf, localize, roomInsideOf, type Floor, type House } from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { STEPS, type Step } from "../setup/state.ts";

/** One entry under a view in the views tree: a floor. */
export interface SubView {
  readonly id: string;
  readonly label: string;
  /** Where it leads; without an address it is not reachable yet and shown as plain text. */
  readonly href?: string;
  readonly current?: boolean;
  /** A short addition after the name, e.g. "please check". */
  readonly note?: string;
}

/** The entries under each view that has some. */
export type SubViews = Partial<Record<"plan" | "3d", readonly SubView[]>>;

/** Top floor first, basements last: the order a house stands in. */
export function floorsTopDown(house: House): Floor[] {
  return [...house.building.floors].sort((a, b) => b.level - a.level);
}

/** The floor shown on the Hallway View, from "#plan/<floor id>" or "#glance/<floor id>". */
export function floorFromHash(hash: string): string | undefined {
  const match = /^#(?:plan|glance)\/(.+)$/.exec(hash);
  return match?.[1] ? decodeURIComponent(match[1]) : undefined;
}

/** The floor shown in 3D, from "#floor=<floor id>"; "all" or none shows the whole house. */
export function floor3dFromHash(hash: string): string | undefined {
  const match = /^#floor=(.+)$/.exec(hash);
  const id = match?.[1] ? decodeURIComponent(match[1]) : undefined;
  return id === "all" ? undefined : id;
}

/**
 * The floor 3D shows for an address, by its level; null for all floors stacked.
 * Without a floor in the address the floor plan editor's view opens on the
 * floor with the front door: open from above, every room can be seen there.
 */
export function level3dFromHash(hash: string, house: House, openFromAbove: boolean): number | null {
  const { floors } = house.building;
  if (openFromAbove && !hash.startsWith("#floor=")) {
    const front = frontDoorOf(house);
    const room = front && roomInsideOf(house, front);
    const floor = floors.find((f) => f.id === room?.floorId) ?? floors.find((f) => f.level === 0);
    return floor?.level ?? null;
  }
  const id = floor3dFromHash(hash);
  return floors.find((f) => f.id === id)?.level ?? null;
}

export interface HomePlace {
  /** The page the tree is shown on. */
  readonly page: "hallway" | "3d" | "other";
  /** The floor shown in the floor plan (Hallway View) or in 3D; none means all floors in 3D. */
  readonly floorId?: string | undefined;
  /** Whether the Hallway View shows the floor plan right now (and not the list). */
  readonly planShown?: boolean;
}

/** Floor plan and 3D with one entry per floor (and "All floors" in 3D). */
export function homeSubViews(
  house: House,
  language: Language,
  t: Translate,
  place: HomePlace,
): SubViews {
  const floors = floorsTopDown(house);
  if (floors.length < 2) return {};
  const onHallway = place.page === "hallway";
  const on3d = place.page === "3d";
  return {
    plan: floors.map((f) => ({
      id: f.id,
      label: localize(f.name, language),
      href: `${onHallway ? "" : "./"}#plan/${encodeURIComponent(f.id)}`,
      current: onHallway && place.planShown === true && place.floorId === f.id,
    })),
    "3d": [
      {
        id: "all",
        label: t("house3d.allFloors"),
        href: `${on3d ? "" : "./house-3d.html"}#floor=all`,
        current: on3d && place.floorId === undefined,
      },
      ...floors.map((f) => ({
        id: f.id,
        label: localize(f.name, language),
        href: `${on3d ? "" : "./house-3d.html"}#floor=${encodeURIComponent(f.id)}`,
        current: on3d && place.floorId === f.id,
      })),
    ],
  };
}

/** The setup step a "#<step>" address names, if any. */
export function stepFromHash(hash: string): Step | undefined {
  const name = hash.slice(1);
  return (STEPS as readonly string[]).includes(name) ? (name as Step) : undefined;
}
