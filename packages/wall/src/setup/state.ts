import { parseHouse } from "@domusvox/core";
import type {
  FloorKind,
  GeoPoint,
  Ground,
  House,
  OutdoorUse,
  RankedBuilding,
  RoofShape,
  ScratchHouse,
  VersionSource,
} from "@domusvox/core";
import {
  currentHome,
  ensureHome,
  setupKey,
  touch,
  versionStore,
  type HomeSnapshot,
} from "../homes/store.ts";
import { mirrorToServer } from "../homes/server-versions.ts";

/**
 * The steps of the setup assistant. "done" is the floor plan frame (#206), from
 * where openPlan3D takes over windows, doors and rooms (#207).
 */
export const STEPS = ["address", "house", "area", "done"] as const;
export type Step = (typeof STEPS)[number];

export type AreaChoice = "house" | "apartment";
export type GardenChoice = OutdoorUse | "none";

/**
 * Progress of the setup assistant. It lives only in this browser so the
 * person can stop and continue later (R1). The typed address is never kept.
 */
export interface SetupState {
  readonly step: Step;
  /** The furthest step reached; every step up to it can be opened again from the step list. */
  readonly reached?: Step;
  /** Later steps to look at again after an earlier one changed. */
  readonly toCheck?: readonly Step[] | undefined;
  /** Using the built-in example instead of real map services. */
  readonly example: boolean;
  /** The person's own answers instead of an address (#78); nothing is looked up then. */
  readonly scratch?: ScratchHouse | undefined;
  /** The person's own answers while the address is looked up later, to compare (#78). */
  readonly compareWith?: (ScratchHouse & { readonly levels: number }) | undefined;
  /** Buildings around the address (step 2); dropped once the house is confirmed. */
  readonly buildings?: readonly RankedBuilding[];
  /** Roads around the address, to find the street side; dropped with the buildings. */
  readonly roads?: readonly (readonly GeoPoint[])[];
  readonly used?: readonly string[];
  readonly failed?: readonly string[];
  /** What went wrong per failed source, for support (no address in it). */
  readonly failedDetail?: Readonly<Record<string, string>>;
  /** The short name of each failed source, e.g. "GeoSN", to say which one failed. */
  readonly failedNames?: Readonly<Record<string, string>>;
  readonly chosenId?: string | undefined;
  /** The aerial photo behind the map; on unless switched off (#265). */
  readonly aerial?: boolean;
  /** Country and state of the address, to ask the sources that cover it; no address. */
  readonly place?: { readonly country?: string; readonly region?: string } | undefined;
  /**
   * The parcels around the chosen building, from the land register (#77): the
   * one it stands on first. `chosen` are those that make up the plot, by index.
   */
  readonly parcels?:
    | {
        readonly buildingId: string;
        readonly all: readonly (readonly GeoPoint[])[];
        readonly chosen: readonly number[];
        /** Their numbers in the land register, e.g. "123/4" ("" where unknown). */
        readonly numbers?: readonly string[];
      }
    | undefined;
  /** The ground at the chosen building (#302): height above sea level and slope. */
  readonly ground?: (Ground & { readonly buildingId: string }) | undefined;
  /** Further buildings on the same plot, by id, with the names the person gave them (#77). */
  readonly plot?: Readonly<Record<string, string>> | undefined;
  /** Floors above ground of further buildings on the plot, by id, where the person set them (#77). */
  readonly plotLevels?: Readonly<Record<string, number>> | undefined;
  /** The data source whose outline is used, when several know the house (#59). */
  readonly outlineSource?: string | undefined;
  /** The street sides as the person corrected them, by outline corner index; overrides the guess. */
  readonly streetSides?: readonly number[] | undefined;
  readonly levels?: number;
  readonly basement?: boolean;
  /** How much of the house has a basement (0 to 1); not known if missing. */
  readonly basementShare?: number | undefined;
  /** What each floor above ground is, from the ground floor up (#101); suggested until changed. */
  readonly floorKinds?: readonly FloorKind[] | undefined;
  /** The roof shape and its gable ends by facade index, as the person confirmed them. */
  readonly roof?: RoofShape | undefined;
  readonly gables?: readonly number[] | undefined;
  readonly area?: AreaChoice;
  readonly apartmentLevels?: readonly number[];
  /** Where on the floor the apartment lies (#54). */
  readonly extentChoice?: "whole" | "back" | "front" | "crossBack" | "crossFront" | "custom";
  readonly extentFrom?: number;
  readonly extentTo?: number;
  readonly garden?: GardenChoice;
  /** The first house model, once the house is confirmed. */
  readonly house?: House;
}

export const INITIAL: SetupState = { step: "address", example: false };

/** The house last kept as a version on this page, per home, so moving between steps adds none. */
const lastHouse = new Map<string, string>();

/** The setup progress of the open home (#214); a fresh start if there is none. */
export function loadSetup(): SetupState {
  const home = currentHome();
  if (!home) return INITIAL;
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(setupKey(home.id)) ?? "null");
    if (typeof stored !== "object" || stored === null) return INITIAL;
    // The step "sides" (windows and doors) is gone (#207): it continues at the frame.
    const known = (step: unknown) => (step === "sides" ? "done" : step);
    const { step, reached, toCheck, ...rest } = stored as Record<string, unknown>;
    if (!(STEPS as readonly unknown[]).includes(known(step))) return INITIAL;
    const valid = (s: unknown): s is SetupState["step"] =>
      (STEPS as readonly unknown[]).includes(s);
    const checks = Array.isArray(toCheck) ? toCheck.map(known).filter(valid) : [];
    const state: SetupState = {
      ...INITIAL,
      ...(rest as Partial<SetupState>),
      step: known(step) as SetupState["step"],
      ...(valid(known(reached)) ? { reached: known(reached) as SetupState["step"] } : {}),
      ...(checks.length > 0 ? { toCheck: [...new Set(checks)] } : {}),
    };
    if (!lastHouse.has(home.id)) {
      lastHouse.set(home.id, JSON.stringify(state.house ?? null));
      if (state.house) keepFirstVersion(home.id, state);
    }
    return state;
  } catch {
    return INITIAL;
  }
}

/**
 * The own house of the open home, if there is one (#289). "unreadable" means a
 * house is stored but does not pass the checks: pages then say so and point to
 * the versions, and never show the demo house or start an empty one in its
 * place, because saving that would replace the person's house.
 */
export type OwnHouse =
  | { readonly kind: "none" }
  | { readonly kind: "mine"; readonly house: House }
  | { readonly kind: "unreadable"; readonly problems: readonly string[] };

export function loadOwnHouse(): OwnHouse {
  const stored = loadSetup().house;
  if (stored === undefined) return { kind: "none" };
  try {
    return { kind: "mine", house: parseHouse(stored) };
  } catch (error) {
    const problems = (error as { problems?: readonly string[] }).problems;
    return { kind: "unreadable", problems: problems ?? [String(error)] };
  }
}

/**
 * Keeps the progress of the open home, creating a home first if there is
 * none. Whenever the house itself changed, a version is kept too (#215), with
 * where it came from; quick saves from the same place make one version.
 */
export function saveSetup(state: SetupState, source: VersionSource = "setup"): void {
  const home = ensureHome();
  try {
    localStorage.setItem(setupKey(home.id), JSON.stringify(state));
  } catch {
    // Private mode or storage blocked: progress then lasts for this visit only.
  }
  const house = JSON.stringify(state.house ?? null);
  if (state.house === undefined || lastHouse.get(home.id) === house) return;
  lastHouse.set(home.id, house);
  touch(home.id);
  void versionStore()
    .save(home.id, state as unknown as HomeSnapshot, { source })
    .catch(() => undefined);
  mirrorToServer(home.id, state.house, source);
}

/** A house saved before there were versions gets one, so there is a state to go back to. */
function keepFirstVersion(homeId: string, state: SetupState): void {
  const versions = versionStore();
  void versions
    .list(homeId)
    .then((list) =>
      list.length === 0
        ? versions.save(homeId, state as unknown as HomeSnapshot, { source: "setup" })
        : undefined,
    )
    .catch(() => undefined);
}

/** Starts the open home over; its versions stay, so the old state can come back. */
export function clearSetup(): void {
  const home = currentHome();
  if (!home) return;
  try {
    localStorage.removeItem(setupKey(home.id));
  } catch {
    // Nothing stored.
  }
  lastHouse.delete(home.id);
}
