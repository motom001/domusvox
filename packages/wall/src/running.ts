import type { DeviceStates, House } from "@domusvox/core";

/** Up to this an appliance only waits: a washing machine that is done, say. */
export const STANDBY_WATTS = 5;

/**
 * The furniture that runs right now (#226): an appliance whose smart plug is
 * on, and draws more than standby if the plug measures it. The plan outlines
 * it; the plug's own marker says "On" in words.
 */
export function runningParts(house: House, states: DeviceStates): ReadonlySet<string> {
  const running = new Set<string>();
  for (const device of house.household.devices) {
    const state = states.get(device.id);
    if (
      device.kind === "plug" &&
      device.attachedTo &&
      state?.kind === "plug" &&
      state.on &&
      (state.watts === undefined || state.watts > STANDBY_WATTS)
    ) {
      running.add(device.attachedTo);
    }
  }
  return running;
}
