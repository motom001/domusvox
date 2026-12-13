/**
 * How Homey's devices and zones become DomusVox devices and states.
 *
 * Pure functions, used both by the server bridge (which talks to the Homey Pro)
 * and by the Hallway View (which places the devices in the rooms of the house).
 * Homey's own data shapes are described here only as far as DomusVox reads them.
 */
import { isOwnHomeyDevice, takesCommand, withBattery, type Battery } from "@domusvox/core";
import type {
  AlarmKind,
  Command,
  Device,
  DeviceKind,
  DeviceState,
  House,
  LocalizedName,
  OutdoorKind,
  Room,
  RoomUse,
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
  /** Cameras: the pictures the device's app keeps up to date in Homey (#438). */
  readonly images?: readonly HomeyDeviceImage[] | null;
  /** The app and driver it comes from, e.g. "homey:app:com.athom.hue:bridge". */
  readonly driverId?: string | null;
  readonly ownerUri?: string | null;
}

/** One picture of a device, as Homey lists it. */
export interface HomeyDeviceImage {
  readonly id: string;
  readonly imageObj?: { readonly id?: string; readonly url?: string } | null;
}

/**
 * Where Homey serves a camera's picture: the first image of the device, as a
 * path on the Homey itself ("/api/image/…"). Nothing else is ever asked for,
 * so a device cannot send DomusVox elsewhere.
 */
export function picturePathOf(device: HomeyDevice): string | undefined {
  const image = device.images?.find((i) => typeof i.id === "string");
  if (!image) return undefined;
  const url = image.imageObj?.url;
  if (typeof url === "string" && /^\/api\/image\/[A-Za-z0-9-]+$/u.test(url)) return url;
  const id = image.imageObj?.id ?? image.id;
  return /^[A-Za-z0-9-]+$/u.test(id) ? `/api/image/${id}` : undefined;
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

/** The second DomusVox device for the humidity of a climate sensor (#483). */
export const humidityId = (homeyId: string) => `${domusvoxId(homeyId)}-humidity`;
/** The second DomusVox device for the motion of a sensor that measures temperature too (#194). */
export const motionId = (homeyId: string) => `${domusvoxId(homeyId)}-motion`;

export function homeyId(domusvoxDeviceId: string): string | undefined {
  return domusvoxDeviceId.startsWith(ID_PREFIX)
    ? domusvoxDeviceId.slice(ID_PREFIX.length)
    : undefined;
}

function value(device: HomeyDevice, capability: string): unknown {
  if (!device.capabilities.includes(capability)) return undefined;
  return device.capabilitiesObj?.[capability]?.value;
}

/** Homey's alarm capabilities and what they warn of (#244). */
const ALARM_CAPABILITIES: readonly (readonly [string, AlarmKind])[] = [
  ["alarm_smoke", "smoke"],
  ["alarm_co", "co"],
  ["alarm_gas", "gas"],
  ["alarm_heat", "heat"],
  ["alarm_water", "water"],
];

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
 * What a Homey device is in DomusVox terms: "other" for a kind DomusVox does
 * not know yet, undefined for DomusVox's own devices and ones that report
 * nothing. Contact sensors are windows unless the name says door or gate;
 * the person can correct that later.
 */
export function kindOf(device: HomeyDevice): DeviceKind | undefined {
  // DomusVox's own results in Homey (#535) would else come back as a second device.
  if (isOwnHomeyDevice(device)) return undefined;
  // A device of a kind DomusVox does not know still shows up, with a neutral icon (#194).
  return knownKind(device) ?? (device.capabilities.length > 0 ? "other" : undefined);
}

function knownKind(device: HomeyDevice): DeviceKind | undefined {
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
  // Smoke, CO, gas, heat and water leak alarms (#244).
  if (ALARM_CAPABILITIES.some(([capability]) => has(capability))) return "alarm";
  // An electric door lock (#236). One that also has a door contact stays the door,
  // as before: its open or closed state matters more on the plan.
  if (has("locked") && !has("alarm_contact")) return "lock";
  if (has("alarm_contact")) {
    const said = nameSays(device.name);
    if (said) return said;
    return cls === "doorbell" || cls === "lock" ? "door" : "window";
  }
  // A doorbell without a door contact rings (#264).
  if (cls === "doorbell") return "doorbell";
  // Speakers that say whether they play (#240).
  if (cls === "speaker" && has("speaker_playing")) return "speaker";
  // Bathroom fans and ventilation units (#483).
  if (cls === "fan") return has("onoff") ? "fan" : undefined;
  // Thermostat heads and room thermostats hold a set temperature (#479).
  if ((cls === "thermostat" || cls === "heater") && has("target_temperature")) return "thermostat";
  // Smart plugs, and heaters that only switch on and off (#230).
  if ((cls === "socket" || cls === "heater") && has("onoff")) return "plug";
  // Watering valves and controllers (#491, classes sprinkler and watervalve) and
  // valve actuators of underfloor heating (#479, class valve) open and close.
  if (cls === "sprinkler" || cls === "watervalve" || cls === "valve")
    return has("onoff") ? "valve" : undefined;
  // A soil sensor measures moisture in percent; its temperature is the soil's (#491).
  if (has("measure_moisture")) return "soil";
  const sensor = cls === "sensor" || cls === "thermostat";
  if (has("measure_temperature") && sensor) return "temperature";
  if (has("measure_humidity") && (sensor || cls === "dehumidifier")) return "humidity";
  // A motion sensor (#194); one that measures temperature too shows twice, see bridge().
  if (has("alarm_motion")) return "motion";
  // Solar inverters, home batteries and grid meters (P1 readers) measure power (#658);
  // plugs and appliances that measure what they draw stay what they are.
  if (has("measure_power") && (cls === "solarpanel" || cls === "battery" || sensor)) return "power";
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
    case "motion": {
      const detected = value(device, "alarm_motion");
      return typeof detected === "boolean" ? { kind: "motion", detected } : unavailable;
    }
    case "plug": {
      const on = value(device, "onoff");
      if (typeof on !== "boolean") return unavailable;
      // A plug that measures power says what the appliance draws (#226).
      const watts = value(device, "measure_power");
      return { kind: "plug", on, ...(typeof watts === "number" && watts >= 0 && { watts }) };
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
    case "fan": {
      const on = value(device, "onoff");
      if (typeof on !== "boolean") return unavailable;
      // Homey keeps a fan's speed as fan_speed or dim, 0 to 1.
      const speed = value(device, "fan_speed") ?? value(device, "dim");
      return {
        kind: "fan",
        on,
        ...(typeof speed === "number" ? { percent: clampPercent(speed * 100) } : {}),
      };
    }
    case "humidity": {
      const percent = value(device, "measure_humidity");
      return typeof percent === "number" && percent >= 0 && percent <= 100
        ? { kind: "humidity", percent }
        : unavailable;
    }
    case "thermostat": {
      const target = value(device, "target_temperature");
      if (typeof target !== "number") return unavailable;
      const celsius = value(device, "measure_temperature");
      // Some thermostat heads report their valve opening as valve_position (0 to 1).
      const valve = value(device, "valve_position");
      return {
        kind: "thermostat",
        target,
        ...(typeof celsius === "number" ? { celsius } : {}),
        ...(typeof valve === "number" ? { demand: clampPercent(valve * 100) } : {}),
      };
    }
    case "soil": {
      const percent = value(device, "measure_moisture");
      return typeof percent === "number" && percent >= 0 && percent <= 100
        ? { kind: "soil", percent }
        : unavailable;
    }
    case "valve": {
      const open = value(device, "onoff");
      if (typeof open !== "boolean") return unavailable;
      // A watering controller counts the water that went through, in cubic metres (#242).
      const cubic = value(device, "meter_water");
      return {
        kind: "valve",
        open,
        ...(typeof cubic === "number" && Number.isFinite(cubic) && cubic >= 0
          ? { litres: Math.round(cubic * 1000) }
          : {}),
      };
    }
    case "alarm": {
      const found = ALARM_CAPABILITIES.filter(([c]) => device.capabilities.includes(c));
      const first = found[0];
      if (!first) return unavailable;
      const sounding = found.find(([c]) => value(device, c) === true);
      const low = value(device, "alarm_battery") === true;
      if (!sounding && typeof value(device, first[0]) !== "boolean") return unavailable;
      return {
        kind: "alarm",
        alarm: sounding !== undefined,
        what: (sounding ?? first)[1],
        ...(low && { lowBattery: true }),
      };
    }
    case "lock": {
      const locked = value(device, "locked");
      return typeof locked === "boolean" ? { kind: "lock", locked } : unavailable;
    }
    case "speaker": {
      const playing = value(device, "speaker_playing");
      if (typeof playing !== "boolean") return unavailable;
      const track = value(device, "speaker_track");
      const artist = value(device, "speaker_artist");
      const volume = value(device, "volume_set");
      const title = [track, artist].filter((v) => typeof v === "string" && v !== "").join(" · ");
      return {
        kind: "speaker",
        playing,
        ...(title && { title }),
        ...(typeof volume === "number" && { volume: clampPercent(volume * 100) }),
      };
    }
    case "camera":
      return unavailable;
    case "doorbell": {
      // Doorbell apps in Homey raise alarm_generic for a moment when someone rings.
      const ringing = value(device, "alarm_generic");
      return { kind: "doorbell", ringing: ringing === true };
    }
    case "other": {
      // Only shown; on or off if the device says (#194).
      const on = value(device, "onoff");
      return typeof on === "boolean" ? { kind: "other", on } : { kind: "other" };
    }
    case "power": {
      // Watts as Homey's app counts them (#658); the fuse box says when that is the other way round.
      const watts = value(device, "measure_power");
      if (typeof watts !== "number" || !Number.isFinite(watts)) return unavailable;
      const percent = value(device, "measure_battery");
      return {
        kind: "power",
        watts,
        ...(typeof percent === "number" && { percent: clampPercent(percent) }),
      };
    }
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
  // Only what the capability vocabulary allows for this kind (#435).
  const kind = kindOf(device);
  if (!kind || !takesCommand(kind, command.action)) return undefined;
  const id = device.id;
  switch (command.action) {
    case "turn_on":
    case "turn_off":
      // A lock: turn_on locks, turn_off unlocks (#236).
      if (kind === "lock")
        return device.capabilities.includes("locked")
          ? { homeyId: id, capability: "locked", value: command.action === "turn_on" }
          : undefined;
      // A speaker plays and pauses (#240).
      if (kind === "speaker")
        return device.capabilities.includes("speaker_playing")
          ? { homeyId: id, capability: "speaker_playing", value: command.action === "turn_on" }
          : undefined;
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
    case "set_temperature":
      if (!Number.isFinite(command.celsius)) return undefined;
      return device.capabilities.includes("target_temperature")
        ? { homeyId: id, capability: "target_temperature", value: command.celsius }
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
  /** Cameras with a picture in Homey (#438); Homey itself only keeps still ones. */
  readonly picture?: "still" | "live";
}

/** Homey's zones as places for the hub (#366): id, name and the zone they lie in. */
export function placesOf(
  zones: ReadonlyMap<string, HomeyZone>,
): { id: string; name: string; parent?: string }[] {
  return [...zones.values()].map((zone) => ({
    id: zone.id,
    name: zone.name,
    ...(zone.parent && zones.has(zone.parent) ? { parent: zone.parent } : {}),
  }));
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

/**
 * A Homey device's battery (#735): measure_battery in percent, alarm_battery
 * as Homey's own "low". A home battery (power) is no battery to change.
 */
export function batteryOf(device: HomeyDevice, kind: DeviceKind): Battery | undefined {
  if (kind === "power") return undefined;
  const percent = value(device, "measure_battery");
  const low = value(device, "alarm_battery");
  if (typeof percent !== "number" && typeof low !== "boolean") return undefined;
  return {
    ...(typeof percent === "number" && Number.isFinite(percent) && { percent }),
    ...(typeof low === "boolean" && { low }),
  };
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
      state: withBattery(stateOf(device, kind), batteryOf(device, kind)),
      // Homey keeps a still picture of a camera; it has no live one (#438).
      // A video doorbell in Homey keeps its picture too (#264).
      ...((kind === "camera" || kind === "doorbell") && picturePathOf(device)
        ? { picture: "still" as const }
        : {}),
    });
    // A climate sensor measures humidity too: it shows as a second device (#483).
    if (
      (kind === "temperature" || kind === "thermostat") &&
      device.capabilities.includes("measure_humidity")
    ) {
      out.push({
        id: humidityId(device.id),
        name: device.name,
        kind: "humidity",
        zones: zonePath(device.zone, zones),
        state: stateOf(device, "humidity"),
      });
    }
    // A multi-sensor (motion, temperature, light) is a thermometer and a motion sensor (#194).
    if (kind !== "motion" && kind !== "alarm" && device.capabilities.includes("alarm_motion")) {
      out.push({
        id: motionId(device.id),
        name: device.name,
        kind: "motion",
        zones: zonePath(device.zone, zones),
        state: stateOf(device, "motion"),
      });
    }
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

/** Words that say what a room is used for, in German and English (normalized, see normalizeName). */
const USE_WORDS: Readonly<Record<string, RoomUse>> = {
  wohnzimmer: "living",
  wozi: "living",
  wohnen: "living",
  stube: "living",
  living: "living",
  lounge: "living",
  esszimmer: "dining",
  essen: "dining",
  dining: "dining",
  kuche: "kitchen",
  kueche: "kitchen",
  kitchen: "kitchen",
  schlafzimmer: "bedroom",
  schlazi: "bedroom",
  schlafen: "bedroom",
  bedroom: "bedroom",
  kinderzimmer: "children",
  kizi: "children",
  kinder: "children",
  children: "children",
  kids: "children",
  nursery: "children",
  buro: "office",
  buero: "office",
  arbeitszimmer: "office",
  office: "office",
  study: "office",
  bad: "bathroom",
  badezimmer: "bathroom",
  dusche: "bathroom",
  bathroom: "bathroom",
  wc: "toilet",
  toilette: "toilet",
  toilet: "toilet",
  flur: "hallway",
  diele: "hallway",
  treppenhaus: "hallway",
  eingang: "hallway",
  windfang: "hallway",
  entrance: "hallway",
  entry: "hallway",
  hallway: "hallway",
  hall: "hallway",
  landing: "hallway",
  waschkuche: "laundry",
  hauswirtschaftsraum: "laundry",
  hwr: "laundry",
  laundry: "laundry",
  utility: "laundry",
  abstellraum: "storage",
  vorratsraum: "storage",
  storage: "storage",
};

/**
 * What a room name says the room is used for: "Büro" and "Office" are both an
 * office, "OG Bad Dusche" a bathroom. Undefined if no word says it.
 */
export function useOfName(name: string): RoomUse | undefined {
  const words = normalizeName(name).split(" ");
  // The last word that says something wins: "Gäste WC" is a toilet, "Kinder Bad" a bathroom.
  for (const word of [...words].reverse()) {
    const use = USE_WORDS[word];
    if (use) return use;
  }
  return undefined;
}

/** Short and long names of floors as people use them in zone and device names. */
const FLOOR_WORDS: Readonly<Record<string, string>> = {
  eg: "erdgeschoss",
  og: "obergeschoss",
  dg: "dachgeschoss",
  ug: "untergeschoss",
  kg: "keller",
  kellergeschoss: "keller",
  sb: "spitzboden",
};

function floorWords(text: string): Set<string> {
  return new Set(
    normalizeName(text)
      .split(" ")
      .map((w) => FLOOR_WORDS[w] ?? w),
  );
}

function roomUseOf(room: Room): RoomUse | undefined {
  if (room.use && room.use !== "other") return room.use;
  for (const name of namesOf(room.name)) {
    const use = useOfName(name);
    if (use) return use;
  }
  return undefined;
}

/**
 * Words in a temperature sensor's name or id that say it carries a set point,
 * not the temperature of the room (#734): KNX and other heating systems often
 * hand the target value to Home Assistant as a sensor of device class
 * "temperature". English and German, as names and as ids.
 */
const SETPOINT_WORDS = /set[\s_-]?point|target|(?:^|[^a-zäöüß])soll/iu;

/** True if a temperature sensor's name or id says it is a set point, not a room temperature (#734). */
export function isSetpointSensor(device: Pick<BridgedDevice, "id" | "name" | "kind">): boolean {
  return device.kind === "temperature" && SETPOINT_WORDS.test(`${device.name} ${device.id}`);
}

/**
 * The room a Homey device would go into, if one fits:
 * 1. a room with the name of its zone (or a zone above it);
 * 2. else the only room of the kind its zone (or its own name) says: Homey's
 *    "Büro" goes to the room "Office", "OG Bad Dusche" to the bathroom; when
 *    several rooms are of that kind, the floor in the zone or device name
 *    ("Obergeschoss", "OG") decides.
 * Temperature sensors that carry a set point get no suggestion (#734).
 */
export function suggestedRoom(house: House, device: BridgedDevice): string | undefined {
  // A set point is no room temperature (#734): it is never suggested; placed by hand it stays.
  if (isSetpointSensor(device)) return undefined;
  // Garden, terrace, balcony (#614): the outdoor area of that kind, never a room.
  const outside = device.zones.map(outsideOfName).find((k) => k !== undefined);
  if (outside) {
    const areas = (house.building.site?.outdoor ?? []).filter(
      (area) => outside === "any" || area.kind === outside,
    );
    return areas.length === 1 ? areas[0]?.id : undefined;
  }
  const rooms = house.apartment.rooms;
  const roomByName = new Map<string, string>();
  for (const room of rooms) {
    for (const name of namesOf(room.name)) {
      const key = normalizeName(name);
      if (key && !roomByName.has(key)) roomByName.set(key, room.id);
    }
  }
  const byName = device.zones
    .map((zone) => roomByName.get(normalizeName(zone)))
    .find((id) => id !== undefined);
  if (byName) return byName;

  const use = device.zones.map(useOfName).find((u) => u !== undefined) ?? useOfName(device.name);
  if (!use) return undefined;
  const candidates = rooms.filter((room) => roomUseOf(room) === use);
  if (candidates.length === 1) return candidates[0]?.id;
  if (candidates.length === 0) return undefined;
  const hints = new Set([...device.zones, device.name].flatMap((t) => [...floorWords(t)]));
  const onFloor = candidates.filter((room) => {
    const floor = house.building.floors.find((f) => f.id === room.floorId);
    if (!floor) return false;
    const words = namesOf(floor.name).flatMap((n) => [...floorWords(n)]);
    return words.some((w) => w.length > 1 && !/^\d+$/u.test(w) && hints.has(w));
  });
  if (onFloor.length === 1) return onFloor[0]?.id;
  // "Eingang": of several hallways, the one with the front door, else the lowest one above ground.
  if (use === "hallway" && [...hints].some((w) => ENTRANCE_WORDS.has(w))) {
    const withFrontDoor = candidates.filter((room) =>
      (house.apartment.openings ?? []).some(
        (o) => o.kind === "door" && o.roomIds.length === 1 && o.roomIds[0] === room.id,
      ),
    );
    if (withFrontDoor.length === 1) return withFrontDoor[0]?.id;
    const levelOf = (room: Room) =>
      house.building.floors.find((f) => f.id === room.floorId)?.level ?? Number.NaN;
    const above = candidates.filter((room) => levelOf(room) >= 0);
    const lowest = Math.min(...above.map(levelOf));
    const ground = above.filter((room) => levelOf(room) === lowest);
    if (ground.length === 1) return ground[0]?.id;
  }
  return undefined;
}

/** Words for places outside the house, and the outdoor area they name ("any": any one). */
export const OUTSIDE_WORDS: Readonly<Record<string, OutdoorKind | "any">> = {
  garten: "garden",
  garden: "garden",
  hof: "garden",
  yard: "garden",
  terrasse: "terrace",
  terrace: "terrace",
  patio: "terrace",
  balkon: "balcony",
  balcony: "balcony",
  loggia: "balcony",
  einfahrt: "parking",
  driveway: "parking",
  carport: "parking",
  stellplatz: "parking",
  parking: "parking",
  aussen: "any",
  draussen: "any",
  outside: "any",
  outdoor: "any",
};

/** The outdoor area a zone or place name says ("Garten", "Terrasse hinten"), if any. */
export function outsideOfName(name: string): OutdoorKind | "any" | undefined {
  const words = normalizeName(name).split(" ");
  const kinds = words.flatMap((w) => {
    const kind = OUTSIDE_WORDS[w];
    return kind ? [kind] : [];
  });
  return kinds.find((k) => k !== "any") ?? kinds[0];
}

/** Zone words for the entrance: the hallway behind the front door. */
const ENTRANCE_WORDS: ReadonlySet<string> = new Set(["eingang", "entrance", "entry", "windfang"]);

/** Where a Homey device is shown: a room, and the part it sits on (window, door, lamp …). */
export interface Placement {
  readonly roomId: string;
  readonly attachedTo?: string | undefined;
}

/**
 * The house with one Homey device placed (or taken out with `undefined`).
 * The device keeps what the person set before (a camera's stream, say);
 * a part it sat on goes when the device moves to another room. A part holds
 * one device of each kind: a lamp put into a fitting another lamp sat in
 * takes its place, and the other one stays in the room without a part.
 */
export function placeDevice(
  house: House,
  device: BridgedDevice,
  placement: Placement | undefined,
): House {
  const rest = house.household.devices.filter((d) => d.id !== device.id);
  if (!placement) return { ...house, household: { ...house.household, devices: rest } };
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
  const others = attachedTo
    ? rest.map((d) => {
        if (d.kind !== device.kind || d.attachedTo !== attachedTo) return d;
        const free: Device = { ...d };
        delete (free as { attachedTo?: string }).attachedTo;
        return free;
      })
    : rest;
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
    ...(before?.beforeLeaving && device.kind === "door" ? { beforeLeaving: true } : {}),
  };
  const at = house.household.devices.findIndex((d) => d.id === device.id);
  const devices = [...others];
  devices.splice(at < 0 ? devices.length : at, 0, next);
  return { ...house, household: { ...house.household, devices } };
}
