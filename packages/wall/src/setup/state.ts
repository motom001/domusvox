import type {
  FacadeOpening,
  FacadeOpeningKind,
  GeoPoint,
  House,
  OutdoorUse,
  RankedBuilding,
  ScratchHouse,
} from "@domusvox/core";

export const STEPS = ["address", "house", "area", "sides", "done"] as const;
export type Step = (typeof STEPS)[number];

export type AreaChoice = "house" | "apartment";
export type GardenChoice = OutdoorUse | "none";

/**
 * Progress of the setup assistant. It lives only in this browser so the
 * person can stop and continue later (R1). The typed address is never kept.
 */
export interface SetupState {
  readonly step: Step;
  /** Using the built-in example instead of real map services. */
  readonly example: boolean;
  /** The person's own answers instead of an address (#78); nothing is looked up then. */
  readonly scratch?: ScratchHouse | undefined;
  /** Buildings around the address (step 2); dropped once the house is confirmed. */
  readonly buildings?: readonly RankedBuilding[];
  /** Roads around the address, to find the street side; dropped with the buildings. */
  readonly roads?: readonly (readonly GeoPoint[])[];
  readonly used?: readonly string[];
  readonly failed?: readonly string[];
  /** What went wrong per failed source, for support (no address in it). */
  readonly failedDetail?: Readonly<Record<string, string>>;
  readonly chosenId?: string | undefined;
  /** Further buildings on the same plot, by id, with the names the person gave them (#77). */
  readonly plot?: Readonly<Record<string, string>>;
  /** The street sides as the person corrected them, by outline corner index; overrides the guess. */
  readonly streetSides?: readonly number[] | undefined;
  readonly levels?: number;
  readonly basement?: boolean;
  readonly area?: AreaChoice;
  readonly apartmentLevels?: readonly number[];
  /** Where on the floor the apartment lies (#54). */
  readonly extentChoice?: "whole" | "back" | "front" | "custom";
  readonly extentFrom?: number;
  readonly extentTo?: number;
  readonly garden?: GardenChoice;
  /** Windows, doors and balconies per side, by outline corner index (#67). */
  readonly openings?: Readonly<Record<string, readonly FacadeOpening[]>>;
  /** Which side is shown, and what a tap adds. */
  readonly sideIndex?: number;
  readonly drawKind?: FacadeOpeningKind;
  /** The first house model, once the house is confirmed. */
  readonly house?: House;
}

export const INITIAL: SetupState = { step: "address", example: false };

const KEY = "domusvox.setup";

export function loadSetup(): SetupState {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (typeof stored !== "object" || stored === null) return INITIAL;
    const step = (stored as { step?: unknown }).step;
    if (!(STEPS as readonly unknown[]).includes(step)) return INITIAL;
    return { ...INITIAL, ...(stored as Partial<SetupState>) };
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
