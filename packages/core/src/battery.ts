/**
 * Batteries of every device (#735): door and window contacts, thermostats,
 * motion sensors and buttons say in time that their battery gets weak, not
 * only the smoke alarms. Calm: one line in the status, never an alarm.
 */
import type { Battery, DeviceState } from "./integration.ts";
import type { House } from "./model.ts";

/** Below or at this percentage a battery counts as weak, unless Ben sets another. */
export const BATTERY_LOW_AT = 20;
/** The range Ben can set the threshold in. */
export const BATTERY_LOW_RANGE = { min: 5, max: 50 } as const;

/** The percentage at or below which a battery counts as weak in this house. */
export function batteryLowAt(house: House): number {
  return house.household.batteryLowAt ?? BATTERY_LOW_AT;
}

/**
 * True if a device's battery should be changed soon: the system says "low"
 * where it has its own threshold, otherwise the percentage decides.
 */
export function isBatteryWeak(state: DeviceState, lowAt = BATTERY_LOW_AT): boolean {
  if (state.kind === "alarm" && state.lowBattery) return true;
  const battery = state.battery;
  if (!battery) return false;
  if (battery.low !== undefined) return battery.low;
  return battery.percent !== undefined && battery.percent <= lowAt;
}

/**
 * The state with the battery the system reported, for the integrations. An
 * empty battery (0 %) makes the device "not answering": its last value is
 * not to be trusted, so a contact never shows as closed (#735).
 */
export function withBattery(state: DeviceState, battery: Battery | undefined): DeviceState {
  if (!battery || (battery.percent === undefined && battery.low === undefined)) return state;
  if (state.kind === "unavailable") return state;
  if (battery.percent === 0) return { kind: "unavailable" };
  const percent =
    battery.percent === undefined
      ? {}
      : { percent: Math.min(100, Math.max(0, Math.round(battery.percent))) };
  return {
    ...state,
    battery: { ...percent, ...(battery.low !== undefined && { low: battery.low }) },
  };
}
