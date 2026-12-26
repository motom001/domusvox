import type { House } from "@domusvox/core";

/** The steps from an empty outline to the home on the tablet (#855). */
export const FIRST_STEPS = ["walls", "openings", "tablet"] as const;
export type FirstStep = (typeof FIRST_STEPS)[number];

/**
 * Which steps are done, read from the plan itself, so a tick comes and goes with what is
 * drawn. The outline from the setup is locked and does not count as drawn.
 */
export function stepDone(house: House, step: FirstStep): boolean {
  switch (step) {
    case "walls":
      return (
        house.apartment.rooms.length > 0 &&
        (house.apartment.walls ?? []).some((wall) => wall.locked !== true)
      );
    case "openings": {
      const kinds = new Set((house.apartment.openings ?? []).map((opening) => opening.kind));
      return kinds.has("door") && kinds.has("window");
    }
    case "tablet":
      // Looking at the home ends the steps, so this one is never left behind with a tick.
      return false;
  }
}

/** The first step still open. */
export function currentStep(house: House): FirstStep {
  return FIRST_STEPS.find((step) => !stepDone(house, step)) ?? "tablet";
}

const KEY = "domusvox.firstSteps";

/** Whether the steps show: from the choice on the start page until the end, also after a reload. */
export function firstStepsOpen(): boolean {
  try {
    return localStorage.getItem(KEY) === "open";
  } catch {
    return false;
  }
}

/** Remembers in this browser whether the steps show. */
export function keepFirstSteps(open: boolean): void {
  try {
    if (open) localStorage.setItem(KEY, "open");
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the steps last for this visit.
  }
}
