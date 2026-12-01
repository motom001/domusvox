/**
 * How Homey's devices and zones become DomusVox devices and states.
 *
 * Pure functions, used both by the server bridge (which talks to the Homey Pro)
 * and by the Hallway View (which places the devices in the rooms of the house).
 * Homey's own data shapes are described here only as far as DomusVox reads them.
 */
import type {
  Command,
  Device,
  DeviceKind,
  DeviceState,
  House,
  LocalizedName,
} from "@domusvox/core";

/** One capability value as Homey's Web API reports it in `capabilitiesObj`. */
export interface HomeyCapability {
  readonly value?: unknown;
}

/** A device from `GET /api/manager/devices/device`, only the fields DomusVox reads. */
export interface HomeyDevice {
  readonly id: string;
  readonly name: string;
  /** Id of the zone the device is in. */
  readonly zone: string;
  readonly class: string;
  /** What a socket or other generic device stands for, set by the person in Homey ("light", say). */
  readonly virtualClass?: string | null;
  readonly capabilities: readonly string[];
  readonly capabilitiesObj?: Readonly<Record<string, HomeyCapability | undefined>> | null;
  /** False when Homey cannot reach the device. */
  readonly available?: boolean;
}

/** A zone from `GET /api/manager/zones/zone`. */
export interface HomeyZone {
  readonly id: string;
  readonly name: string;
  readonly parent?: string | null;
}

/**
 * DomusVox device ids for Homey devices: "homey-" and Homey's device id in
 * lower case (house ids are lowercase letters, digits and dashes).
 */
export const ID_PREFIX = "homey-";

export function domusvoxId(homeyId: string): string {
  return ID_PREFIX + homeyId.toLowerCase().replace(/[^a-z0-9-]/gu, "-");
}

export function homeyId(domusvoxDeviceId: string): string | undefined {
  return domusvoxDeviceId.startsWith(ID_PREFIX)
    ? domusvoxDeviceId.slice(ID_PREFIX.length)
    : undefined;
}

function value(device: HomeyDevice, capability: string): unknown {
  if (!device.capabilities.includes(capability)) return undefined;
  return device.capabilitiesObj?.[capability]?.value;
}

/** Words in a device name that say what a contact sensor sits on (Homey does not know). */
function nameSays(name: string): "door" | "gate" | undefined {
  const words = normalizeName(name).split(" ");
  const gate = (w: string) => w.endsWith("tor") || w.startsWith("garage") || w === "gate";
  const door = (w: string) =>
    w.endsWith("tur") || w.endsWith("tuer") || w.endsWith("door") || w === "eingang";
  if (words.some(gate)) return "gate";
  if (words.some(door)) return "door";
  return undefined;
}

/**
 * What a Homey device is in DomusVox terms, or undefined if DomusVox does not
 * show it (yet). Contact sensors are windows unless the name says door or gate;
 * the person can correct that later.
 */
export function kindOf(device: HomeyDevice): DeviceKind | undefined {
  const cls = device.virtualClass ?? device.class;
  const has = (capability: string) => device.capabilities.includes(capability);
  if (cls === "camera") return "camera";
  if (cls === "garagedoor" || has("garagedoor_closed")) return "gate";
  if (cls === "light" || (cls === "socket" && device.virtualClass === "light")) {
    return has("onoff") ? "light" : undefined;
  }
  if (cls === "windowcoverings" || cls === "blinds" || cls === "curtain" || cls === "sunshade") {
    return has("windowcoverings_set") ? "shutter" : undefined;
  }
  if (has("alarm_contact")) {
    const said = nameSays(device.name);
    if (said) return said;
    return cls === "doorbell" || cls === "lock" ? "door" : "window";
  }
  if (has("measure_temperature") && (cls === "sensor" || cls === "thermostat")) {
    return "temperature";
  }
  return undefined;
}

const clampPercent = (n: number) => Math.min(100, Math.max(0, Math.round(n)));

/**
 * The state of a Homey device as DomusVox sees it. A device that Homey cannot
 * reach, or whose value is missing, is "unavailable": DomusVox never guesses.
 */
export function stateOf(device: HomeyDevice, kind: DeviceKind): DeviceState {
  const unavailable: DeviceState = { kind: "unavailable" };
  if (device.available === false) return unavailable;
  switch (kind) {
    case "light": {
      const on = value(device, "onoff");
      return typeof on === "boolean" ? { kind: "light", on } : unavailable;
    }
    case "window":
    case "door":
    case "gate": {
      const closed = value(device, "garagedoor_closed");
      if (typeof closed === "boolean") return { kind: "contact", open: !closed };
      const alarm = value(device, "alarm_contact");
      return typeof alarm === "boolean" ? { kind: "contact", open: alarm } : unavailable;
    }
    case "shutter": {
      const position = value(device, "windowcoverings_set");
      return typeof position === "number"
        ? { kind: "cover", position: clampPercent(position * 100) }
        : unavailable;
    }
    case "temperature": {
      const celsius = value(device, "measure_temperature");
      return typeof celsius === "number" ? { kind: "temperature", celsius } : unavailable;
    }
    case "camera":
      return unavailable;
  }
}

/** What Homey is asked to set for a DomusVox command: capability and value. */
export interface HomeyWrite {
  readonly homeyId: string;
  readonly capability: string;
  readonly value: boolean | number;
}

/** Turns a DomusVox command into a capability write, or undefined if Homey cannot do it. */
export function writeFor(command: Command, device: HomeyDevice): HomeyWrite | undefined {
  if (command.deviceId !== domusvoxId(device.id)) return undefined;
  const id = device.id;
  switch (command.action) {
    case "turn_on":
    case "turn_off":
      return device.capabilities.includes("onoff")
        ? { homeyId: id, capability: "onoff", value: command.action === "turn_on" }
        : undefined;
    case "set_position":
      if (!Number.isFinite(command.position)) return undefined;
      return device.capabilities.includes("windowcoverings_set")
        ? {
            homeyId: id,
            capability: "windowcoverings_set",
            value: clampPercent(command.position) / 100,
          }
        : undefined;
  }
}

/** One Homey device as the DomusVox server hands it to the Hallway View. */
export interface BridgedDevice {
  /** DomusVox device id ("homey-" and Homey's id). */
  readonly id: string;
  readonly name: string;
  readonly kind: DeviceKind;
  /** Zone names from the device's own zone up to the top ("Kitchen", "Ground floor", "Home"). */
  readonly zones: readonly string[];
  readonly state: DeviceState;
}

/** The zone path of a device, innermost first; stops at loops and unknown zones. */
export function zonePath(zoneId: string, zones: ReadonlyMap<string, HomeyZone>): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  let current = zones.get(zoneId);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    names.push(current.name);
    current = current.parent ? zones.get(current.parent) : undefined;
  }
  return names;
}

/** The Homey devices DomusVox shows, with their states, in a stable order. */
export function bridge(
  devices: Iterable<HomeyDevice>,
  zones: ReadonlyMap<string, HomeyZone>,
): BridgedDevice[] {
  const out: BridgedDevice[] = [];
  for (const device of devices) {
    const kind = kindOf(device);
    if (!kind) continue;
    out.push({
      id: domusvoxId(device.id),
      name: device.name,
      kind,
      zones: zonePath(device.zone, zones),
      state: stateOf(device, kind),
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** Lower case, no accents or punctuation: "Küche " and "kuche" are the same room. */
export function normalizeName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ß/gu, "ss")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function namesOf(name: LocalizedName): string[] {
  return typeof name === "string" ? [name] : Object.values(name);
}

/**
 * Places Homey devices in the rooms of the house: a device goes into the room
 * whose name matches its Homey zone (or the nearest parent zone with a match).
 * Devices without a matching room are returned separately, so the view can say
 * how many still need a room.
 */
export function placeInHouse(
  house: House,
  devices: readonly BridgedDevice[],
): { placed: Device[]; unplaced: BridgedDevice[] } {
  const roomByName = new Map<string, string>();
  for (const room of house.apartment.rooms) {
    for (const name of namesOf(room.name)) {
      const key = normalizeName(name);
      if (key && !roomByName.has(key)) roomByName.set(key, room.id);
    }
  }
  const taken = new Set(house.household.devices.map((d) => d.id));
  const placed: Device[] = [];
  const unplaced: BridgedDevice[] = [];
  for (const device of devices) {
    if (taken.has(device.id)) continue;
    const roomId = device.zones
      .map((zone) => roomByName.get(normalizeName(zone)))
      .find((id) => id !== undefined);
    if (roomId) placed.push({ id: device.id, roomId, kind: device.kind, name: device.name });
    else unplaced.push(device);
  }
  return { placed, unplaced };
}

/** The room a Homey device would go into by its zone names, if one matches. */
export function suggestedRoom(house: House, device: BridgedDevice): string | undefined {
  const roomByName = new Map<string, string>();
  for (const room of house.apartment.rooms) {
    for (const name of namesOf(room.name)) {
      const key = normalizeName(name);
      if (key && !roomByName.has(key)) roomByName.set(key, room.id);
    }
  }
  return device.zones
    .map((zone) => roomByName.get(normalizeName(zone)))
    .find((id) => id !== undefined);
}

/** Where a Homey device is shown: a room, and the part it sits on (window, door, lamp …). */
export interface Placement {
  readonly roomId: string;
  readonly attachedTo?: string | undefined;
}

/**
 * The house with one Homey device placed (or taken out with `undefined`).
 * The device keeps what the person set before (a camera's stream, say);
 * a part it sat on goes when the device moves to another room.
 */
export function placeDevice(
  house: House,
  device: BridgedDevice,
  placement: Placement | undefined,
): House {
  const others = house.household.devices.filter((d) => d.id !== device.id);
  if (!placement) return { ...house, household: { ...house.household, devices: others } };
  const before = house.household.devices.find((d) => d.id === device.id);
  // Everything but a loose thermometer can sit on something: a contact on a window,
  // a lamp in its fitting, a shutter on its window, a camera on a wall or shelf.
  const attachable = device.kind !== "temperature";
  const attachedTo =
    attachable && placement.attachedTo
      ? placement.attachedTo
      : before?.roomId === placement.roomId && attachable
        ? before.attachedTo
        : undefined;
  const next: Device = {
    id: device.id,
    kind: device.kind,
    name: before?.name ?? device.name,
    roomId: placement.roomId,
    ...(before?.position && before.roomId === placement.roomId
      ? { position: before.position }
      : {}),
    ...(attachedTo ? { attachedTo } : {}),
    ...(before?.stream && device.kind === "camera" ? { stream: before.stream } : {}),
  };
  const at = house.household.devices.findIndex((d) => d.id === device.id);
  const devices = [...others];
  devices.splice(at < 0 ? devices.length : at, 0, next);
  return { ...house, household: { ...house.household, devices } };
}
