import type { Device, House } from "@domusvox/core";

/** A window, door, light fitting or piece of furniture in a room that a device can sit on. */
export interface Part {
  readonly id: string;
  readonly kind: "window" | "door" | "light" | "furniture";
  /** Counts windows, doors and lights per room from 1, for "Window 2". */
  readonly number: number;
  /** For furniture: what it is (RoomPlan category or package element). */
  readonly what?: string;
  /** For furniture: the package element ("electrical:recessed_spot"), to name it in the person's language. */
  readonly element?: string | undefined;
  /** For furniture: its RoomPlan category. */
  readonly category?: string;
  /** For furniture: the name the person gave it, if any. */
  readonly name?: string | undefined;
}

/** A light fitting drawn in openPlan3D or from a package: ceiling lamp, pendant, spot, sconce … */
export function isLightFitting(what: string): boolean {
  return /lamp|light|leuchte|chandelier|sconce|spot|pendant/iu.test(what);
}

/** Something a fan runs in: wall fan, ventilation unit, dehumidifier, range hood (#483). */
export function isFanFitting(what: string): boolean {
  return /wall_fan|ventilation_unit|dehumidifier|range_hood/iu.test(what);
}

/** Something a thermostat head or valve actuator sits on: radiators, manifolds (#479). */
export function isHeatingFitting(what: string): boolean {
  return /radiator|heater|manifold|heizk/iu.test(what);
}

/** Something a valve sits on: heating fittings (#479) or garden taps and watering (#491). */
export function isValveFitting(what: string): boolean {
  return (
    isHeatingFitting(what) || /tap|faucet|irrigation|sprinkler|water_butt|rain_barrel/iu.test(what)
  );
}

/** The parts in a room a device of this kind can sit on, in a stable order. */
export function partsInRoom(house: House, roomId: string, kind: Device["kind"]): Part[] {
  const parts: Part[] = [];
  const counts = { window: 0, door: 0, light: 0, furniture: 0 };
  // Lamps sit in light fittings, shutters on windows, contacts on windows and doors.
  const heating = kind === "thermostat" || kind === "valve";
  // A smart plug feeds an appliance: furniture only, a fan heater say (#230).
  if (kind !== "light" && kind !== "fan" && kind !== "plug" && !heating) {
    for (const opening of house.apartment.openings ?? []) {
      if (!opening.roomIds.includes(roomId)) continue;
      const k = opening.kind === "window" ? "window" : "door";
      if (kind === "shutter" && k !== "window") continue;
      counts[k] += 1;
      parts.push({ id: opening.id, kind: k, number: counts[k] });
    }
  }
  if (
    kind === "light" ||
    kind === "gate" ||
    kind === "camera" ||
    kind === "doorbell" ||
    kind === "fan" ||
    kind === "plug" ||
    heating
  ) {
    for (const furniture of house.apartment.furniture ?? []) {
      if (furniture.roomId !== roomId) continue;
      if (kind === "fan" && !isFanFitting(furniture.element ?? furniture.category)) continue;
      const fitting = furniture.element ?? furniture.category;
      if (kind === "thermostat" && !isHeatingFitting(fitting)) continue;
      if (kind === "valve" && !isValveFitting(fitting)) continue;
      const what = furniture.element?.split(":").pop() ?? furniture.category;
      const k = isLightFitting(furniture.element ?? furniture.category) ? "light" : "furniture";
      if (kind === "light" && k !== "light") continue;
      counts[k] += 1;
      parts.push({
        id: furniture.id,
        kind: k,
        number: counts[k],
        what,
        category: furniture.category,
        ...(furniture.element ? { element: furniture.element } : {}),
        ...(furniture.name ? { name: furniture.name } : {}),
      });
    }
  }
  // Windows first for window sensors, doors first for door sensors.
  const first = kind === "window" ? "window" : "door";
  return parts.sort((a, b) => Number(b.kind === first) - Number(a.kind === first));
}
