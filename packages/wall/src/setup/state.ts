import type {
  FloorKind,
  GeoPoint,
  House,
  OutdoorUse,
  RankedBuilding,
  RoofShape,
  ScratchHouse,
} from "@domusvox/core";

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
  readonly chosenId?: string | undefined;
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
  /** Further buildings on the same plot, by id, with the names the person gave them (#77). */
  readonly plot?: Readonly<Record<string, string>> | undefined;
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
  readonly extentChoice?: "whole" | "back" | "front" | "custom";
  readonly extentFrom?: number;
  readonly extentTo?: number;
  readonly garden?: GardenChoice;
  /** The first house model, once the house is confirmed. */
  readonly house?: House;
}

export const INITIAL: SetupState = { step: "address", example: false };

const KEY = "domusvox.setup";

export function loadSetup(): SetupState {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (typeof stored !== "object" || stored === null) return INITIAL;
    // The step "sides" (windows and doors) is gone (#207): it continues at the frame.
    const known = (step: unknown) => (step === "sides" ? "done" : step);
    const { step, reached, toCheck, ...rest } = stored as Record<string, unknown>;
    if (!(STEPS as readonly unknown[]).includes(known(step))) return INITIAL;
    const valid = (s: unknown): s is SetupState["step"] =>
      (STEPS as readonly unknown[]).includes(s);
    const checks = Array.isArray(toCheck) ? toCheck.map(known).filter(valid) : [];
    return {
      ...INITIAL,
      ...(rest as Partial<SetupState>),
      step: known(step) as SetupState["step"],
      ...(valid(known(reached)) ? { reached: known(reached) as SetupState["step"] } : {}),
      ...(checks.length > 0 ? { toCheck: [...new Set(checks)] } : {}),
    };
  } catch {
    return INITIAL;
  }
}

export function saveSetup(state: SetupState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Private mode or storage blocked: progress then lasts for this visit only.
  }
}

export function clearSetup(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing stored.
  }
}
