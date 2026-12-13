import { batteryLowAt, isBatteryWeak } from "./battery.ts";
import type { DeviceStates } from "./integration.ts";
import { isOutside, partById, type Device, type Furniture, type House } from "./model.ts";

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
  /** Electric door locks that are not locked, or jammed (#236). */
  readonly unlocked: readonly Device[];
  /** Smoke, CO, gas, heat and water alarms sounding now (#244). */
  readonly alarms: readonly Device[];
  /** Devices whose battery should be changed soon: alarms (#244) and every other battery device (#735). */
  readonly lowBattery: readonly Device[];
  /**
   * Smart plugs that are on with a portable heater plugged in (#230): a fan
   * heater or an oil radiator is worth a look before leaving.
   */
  readonly heatersOn: readonly Device[];
  /** The plugs among heatersOn whose room has a window open: heating out of the window. */
  readonly heatingOutside: readonly Device[];
  /** Devices that do not answer; never shown as a guessed state. */
  readonly unavailable: readonly Device[];
}

/** A fan heater, oil radiator or other heater that is plugged in (#230), by its words. */
export function isPortableHeater(furniture: Furniture): boolean {
  const words = `${furniture.category} ${furniture.element ?? ""} ${furniture.name ?? ""}`;
  return /heater|radiator|heizl|heizer|ölradiator/iu.test(words);
}

/** The heater a smart plug feeds, if it is attached to one (#230). */
export function heaterOf(house: House, plug: Device): Furniture | undefined {
  if (plug.kind !== "plug" || !plug.attachedTo) return undefined;
  const part = partById(house, plug.attachedTo);
  return part?.type === "furniture" && isPortableHeater(part.furniture)
    ? part.furniture
    : undefined;
}

export function summarize(house: House, states: DeviceStates): StatusSummary {
  const openWindows: Device[] = [];
  const openDoors: Device[] = [];
  const openGates: Device[] = [];
  const tilted: Device[] = [];
  const lightsOn: Device[] = [];
  const unlocked: Device[] = [];
  const alarms: Device[] = [];
  const lowBattery: Device[] = [];
  const heatersOn: Device[] = [];
  const unavailable: Device[] = [];
  const lowAt = batteryLowAt(house);

  for (const device of house.household.devices) {
    // A camera only shows where it looks; it has nothing to report before leaving.
    // Nor has a doorbell: a ring shows on its own (#264).
    if (device.kind === "camera" || device.kind === "doorbell") continue;
    // Outside (#614) only what closes the house counts: a gate, door or lock left
    // open, and an alarm. A garden light or a sensor out of reach is no reason to stay.
    if (
      isOutside(house, device) &&
      device.kind !== "gate" &&
      device.kind !== "door" &&
      device.kind !== "lock" &&
      device.kind !== "alarm"
    )
      continue;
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
    if (state.kind === "alarm" && state.alarm) alarms.push(device);
    if (isBatteryWeak(state, lowAt)) lowBattery.push(device);
    if (state.kind === "plug" && state.on && heaterOf(house, device)) heatersOn.push(device);
  }
  const openRooms = new Set(openWindows.map((w) => w.roomId));
  const heatingOutside = heatersOn.filter((d) => openRooms.has(d.roomId));

  const level =
    openWindows.length +
      openDoors.length +
      openGates.length +
      lightsOn.length +
      unlocked.length +
      alarms.length +
      lowBattery.length +
      heatersOn.length +
      unavailable.length ===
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
    unlocked,
    alarms,
    lowBattery,
    heatersOn,
    heatingOutside,
    unavailable,
  };
}
