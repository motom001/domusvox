import { localize, type Floor, type House } from "@domusvox/core";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import { STEPS, type SetupState, type Step } from "../setup/state.ts";

/** One entry under a view in the views tree: a floor, a setup step. */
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
export type SubViews = Partial<Record<"plan" | "3d" | "setup", readonly SubView[]>>;

/** Top floor first, basements last: the order a house stands in. */
export function floorsTopDown(house: House): Floor[] {
  return [...house.building.floors].sort((a, b) => b.level - a.level);
}

/** The floor shown on the Hallway View, from "#plan/<floor id>". */
export function floorFromHash(hash: string): string | undefined {
  const match = /^#plan\/(.+)$/.exec(hash);
  return match?.[1] ? decodeURIComponent(match[1]) : undefined;
}

/** The floor shown in 3D, from "#floor=<floor id>"; "all" or none shows the whole house. */
export function floor3dFromHash(hash: string): string | undefined {
  const match = /^#floor=(.+)$/.exec(hash);
  const id = match?.[1] ? decodeURIComponent(match[1]) : undefined;
  return id === "all" ? undefined : id;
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

const STEP_TITLE: Record<Step, MessageKey> = {
  address: "setup.step.address",
  house: "setup.step.house",
  area: "setup.step.area",
  sides: "setup.step.sides",
  done: "setup.step.rooms",
};

/** The setup step a "#<step>" address names, if any. */
export function stepFromHash(hash: string): Step | undefined {
  const name = hash.slice(1);
  return (STEPS as readonly string[]).includes(name) ? (name as Step) : undefined;
}

/**
 * The steps of the setup assistant under "Set up the home": steps reached can
 * be opened again, later ones wait for the earlier answers (plain text).
 */
export function setupSubViews(state: SetupState, t: Translate, onSetup: boolean): SubViews {
  const reached = Math.max(STEPS.indexOf(state.step), STEPS.indexOf(state.reached ?? "address"));
  return {
    setup: STEPS.map((step, i) => ({
      id: step,
      label: t(step === "house" && state.scratch ? "setup.step.describe" : STEP_TITLE[step]),
      ...(i <= reached ? { href: `${onSetup ? "" : "./setup.html"}#${step}` } : {}),
      current: onSetup && step === state.step,
      ...(state.toCheck?.includes(step) ? { note: t("setup.checkAgain") } : {}),
    })),
  };
}
