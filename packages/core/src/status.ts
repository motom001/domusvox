import { batteryLowAt, isBatteryWeak } from "./battery.ts";
import type { DeviceStates } from "./integration.ts";
import {
  OUTDOOR_USES_OF_ROOMS,
  isOutside,
  partById,
  type Device,
  type Furniture,
  type House,
  type Opening,
  type Room,
} from "./model.ts";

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
  /** Windows and outside doors nothing reports on (#845): their state is unknown, never "closed". */
  readonly unseen: readonly Opening[];
  /** False when no device reports a window, door, gate, lock or light: nothing can be said (#845). */
  readonly watching: boolean;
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

/** Rooms that are not heated and open to the weather: a garage, a conservatory, a balcony. */
const UNHEATED =
  /garage|carport|wintergarten|conservatory|veranda|loggia|balkon|balcony|terrass|schuppen|shed/iu;

const namesOf = (room: Room): string =>
  typeof room.name === "string" ? room.name : Object.values(room.name).join(" ");

/** True for a room that is outside the warm house: an outdoor area, a garage, a conservatory (#733). */
function isUnheated(room: Room | undefined): boolean {
  if (!room) return true;
  return (
    (room.use !== undefined && OUTDOOR_USES_OF_ROOMS.has(room.use)) || UNHEATED.test(namesOf(room))
  );
}

/**
 * True if this opening leads out of the warm house (#733): it lies in an outer
 * wall (one room only), or in a wall to an unheated room such as a garage or
 * conservatory. The plan knows it; nobody ticks it per door.
 */
export function leadsOutside(house: House, opening: Opening): boolean {
  if (opening.roomIds.length < 2) return true;
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  return opening.roomIds.some((id) => isUnheated(rooms.get(id)));
}

/**
 * True if a door contact counts in the status line and the leaving check
 * (#733): its door leads outside, Ben marked it as important, or DomusVox does
 * not know which door it sits on. A door between two rooms only shows in the plan.
 */
export function countsBeforeLeaving(house: House, device: Device): boolean {
  if (device.kind !== "door" || device.beforeLeaving || !device.attachedTo) return true;
  const part = partById(house, device.attachedTo);
  return part?.type !== "opening" || leadsOutside(house, part.opening);
}

/** The device kinds that tell whether a window or door is closed; a locked door is a closed one. */
const REPORTS_CLOSED: ReadonlySet<string> = new Set(["window", "door", "gate", "lock"]);

/**
 * The windows and outside doors no device reports on (#845). A contact placed
 * in a room without saying which window it sits on stands for one of them.
 * Openings of a garage or garden shed do not count, the house is closed behind them.
 */
export function unseenOpenings(house: House): Opening[] {
  const openings = house.apartment.openings ?? [];
  const ids = new Set(openings.map((o) => o.id));
  const reporting = house.household.devices.filter((d) => REPORTS_CLOSED.has(d.kind));
  const seen = new Set(reporting.map((d) => d.attachedTo));
  const loose = new Map<string, number>();
  for (const d of reporting) {
    if (d.attachedTo !== undefined && ids.has(d.attachedTo)) continue;
    const key = `${d.roomId} ${d.kind === "window" ? "window" : "door"}`;
    loose.set(key, (loose.get(key) ?? 0) + 1);
  }
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  return openings.filter((o) => {
    if (o.kind === "opening" || seen.has(o.id) || !leadsOutside(house, o)) return false;
    if (o.roomIds.every((id) => isUnheated(rooms.get(id)))) return false;
    for (const id of o.roomIds) {
      const key = `${id} ${o.kind}`;
      const left = loose.get(key) ?? 0;
      if (left === 0) continue;
      loose.set(key, left - 1);
      return false;
    }
    return true;
  });
}

/** The room inside the warm house an opening belongs to, for a door to the garage the hallway. */
export function roomInsideOf(house: House, opening: Opening): Room | undefined {
  return house.apartment.rooms.find((r) => opening.roomIds.includes(r.id) && !isUnheated(r));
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
    // An open bedroom or bathroom door is no reason to stay (#733).
    if (!countsBeforeLeaving(house, device)) continue;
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
    unseen: unseenOpenings(house),
    watching: house.household.devices.some((d) => d.kind === "light" || REPORTS_CLOSED.has(d.kind)),
  };
}
