import type { DeviceStates } from "./integration.ts";
import type { Device, House } from "./model.ts";

/**
 * What the status line says (use case A1: "When leaving, see whether windows
 * and doors are open and lights are on"). The texts are produced by the
 * presentation layer from this structure, so every language can phrase it.
 */
export interface StatusSummary {
  /** "ok" when nothing needs attention before leaving. */
  readonly level: "ok" | "attention";
  readonly openWindows: readonly Device[];
  readonly openDoors: readonly Device[];
  readonly openGates: readonly Device[];
  /** The windows among openWindows that are only tilted. */
  readonly tilted: readonly Device[];
  readonly lightsOn: readonly Device[];
  /** Devices that do not answer; never shown as a guessed state. */
  readonly unavailable: readonly Device[];
  /** Electric door locks that are not locked, or stuck (#236). */
  readonly unlocked: readonly Device[];
  /** Smoke, carbon monoxide and water leak alarms going off right now (#244). */
  readonly alarms: readonly Device[];
  /** Alarms whose battery is low, to change before leaving (#244). */
  readonly lowBattery: readonly Device[];
}

export function summarize(house: House, states: DeviceStates): StatusSummary {
  const openWindows: Device[] = [];
  const openDoors: Device[] = [];
  const openGates: Device[] = [];
  const tilted: Device[] = [];
  const lightsOn: Device[] = [];
  const unavailable: Device[] = [];
  const alarms: Device[] = [];
  const unlocked: Device[] = [];
  const lowBattery: Device[] = [];

  for (const device of house.household.devices) {
    // A camera only shows where it looks; it has nothing to report before leaving.
    // Nor has a doorbell: a ring shows on its own (#264).
    if (device.kind === "camera" || device.kind === "doorbell") continue;
    const state = states.get(device.id);
    if (!state || state.kind === "unavailable") {
      unavailable.push(device);
      continue;
    }
    if (state.kind === "contact" && state.open) {
      if (device.kind === "window") openWindows.push(device);
      if (device.kind === "door") openDoors.push(device);
      if (device.kind === "gate") openGates.push(device);
      if (device.kind === "window" && state.tilted) tilted.push(device);
    }
    if (state.kind === "light" && state.on) lightsOn.push(device);
    if (state.kind === "lock" && (!state.locked || state.jammed)) unlocked.push(device);
    if (state.kind === "alarm") {
      if (state.alarm) alarms.push(device);
      if (state.lowBattery) lowBattery.push(device);
    }
  }

  const level =
    openWindows.length +
      openDoors.length +
      openGates.length +
      lightsOn.length +
      unavailable.length +
      alarms.length +
      unlocked.length +
      lowBattery.length ===
    0
      ? "ok"
      : "attention";
  return {
    level,
    openWindows,
    openDoors,
    openGates,
    tilted,
    lightsOn,
    unavailable,
    unlocked,
    alarms,
    lowBattery,
  };
}
