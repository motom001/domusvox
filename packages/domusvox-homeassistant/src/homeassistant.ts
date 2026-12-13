/**
 * How Home Assistant's entities, devices, areas and floors become DomusVox
 * devices, states and places (feature F9, issue #12).
 *
 * Pure functions, used by the server bridge, which talks to Home Assistant over
 * its WebSocket API. Home Assistant's data shapes are described here only as
 * far as DomusVox reads them.
 */
import {
  isOwnHaEntity,
  takesCommand,
  withBattery,
  type AlarmKind,
  type Battery,
  type Command,
  type DeviceKind,
  type DeviceState,
} from "@domusvox/core";
import type { SourceDevice, SourcePlace } from "@domusvox/hub";

/** One entity state from `get_states` or a `state_changed` event. */
export interface HaState {
  readonly entity_id: string;
  /** "on", "off", "open", "closed", "21.5", "unavailable", "unknown" … */
  readonly state: string;
  readonly attributes?: Readonly<Record<string, unknown>> | null;
}

/** An entry of `config/entity_registry/list`, only the fields DomusVox reads. */
export interface HaEntityEntry {
  readonly entity_id: string;
  readonly device_id?: string | null;
  readonly area_id?: string | null;
  readonly name?: string | null;
  readonly disabled_by?: string | null;
  readonly hidden_by?: string | null;
  /** "config" or "diagnostic": settings and health values, not the device itself. */
  readonly entity_category?: string | null;
  /** The integration that made the entity, e.g. "mqtt", "hue" or "domusvox". */
  readonly platform?: string | null;
  readonly unique_id?: string | null;
}

/** An entry of `config/device_registry/list`. */
export interface HaDeviceEntry {
  readonly id: string;
  readonly area_id?: string | null;
  readonly name?: string | null;
  readonly name_by_user?: string | null;
  /** [type, value] pairs, e.g. ["zigbee", <IEEE address with colons>] from ZHA. */
  readonly connections?: readonly (readonly [string, string])[] | null;
  /** [domain, id] pairs, e.g. ["mqtt", "zigbee2mqtt_0x00158d0001a2b3c4"] from zigbee2mqtt's discovery. */
  readonly identifiers?: readonly (readonly [string, string])[] | null;
}

/** An entry of `config/area_registry/list`. */
export interface HaArea {
  readonly area_id: string;
  readonly name: string;
  readonly floor_id?: string | null;
}

/** An entry of `config/floor_registry/list` (Home Assistant 2024.4 and later). */
export interface HaFloor {
  readonly floor_id: string;
  readonly name: string;
  readonly level?: number | null;
}

/** What Home Assistant keeps about the house, apart from the states. */
export interface HaRegistry {
  readonly floors: readonly HaFloor[];
  readonly areas: readonly HaArea[];
  readonly devices: readonly HaDeviceEntry[];
  readonly entities: readonly HaEntityEntry[];
}

export const EMPTY_REGISTRY: HaRegistry = { floors: [], areas: [], devices: [], entities: [] };

/**
 * DomusVox device ids for Home Assistant entities: "homeassistant-" and the
 * entity id with its dot as a dash ("light.kitchen" → "homeassistant-light-kitchen").
 */
export const ID_PREFIX = "homeassistant-";

export function domusvoxId(entityId: string): string {
  return ID_PREFIX + entityId.toLowerCase().replace(/[^a-z0-9-]/gu, "-");
}

const attribute = (state: HaState, name: string): unknown => state.attributes?.[name];

const domainOf = (entityId: string) => entityId.slice(0, entityId.indexOf("."));

/** Cover features (CoverEntityFeature): set_position is 4. */
const COVER_SET_POSITION = 4;

const SHUTTERS = new Set(["shutter", "blind", "shade", "curtain", "awning", "window", ""]);

/**
 * What a Home Assistant entity is in DomusVox terms, or undefined if DomusVox
 * does not show it (yet). Opening sensors without a kind are windows, like
 * contact sensors from Homey; the person can correct that later.
 */
/** Binary sensor device classes that are alarms, and what they warn of (#244). */
const HA_ALARMS: Readonly<Record<string, AlarmKind>> = {
  smoke: "smoke",
  carbon_monoxide: "co",
  gas: "gas",
  heat: "heat",
  moisture: "water",
};

export function kindOf(state: HaState): DeviceKind | undefined {
  const domain = domainOf(state.entity_id);
  const declared = attribute(state, "device_class");
  const deviceClass = typeof declared === "string" ? declared : "";
  switch (domain) {
    case "light":
      return "light";
    case "camera":
      return "camera";
    case "cover":
      if (deviceClass === "garage" || deviceClass === "gate") return "gate";
      if (deviceClass === "door") return "door";
      // Awnings and other covers DomusVox has no word for yet show neutrally (#194).
      return SHUTTERS.has(deviceClass) ? "shutter" : "other";
    case "binary_sensor":
      // Smoke, CO, gas, heat and water leak alarms (#244).
      if (Object.hasOwn(HA_ALARMS, deviceClass)) return "alarm";
      if (deviceClass === "window" || deviceClass === "opening") return "window";
      if (deviceClass === "door") return "door";
      if (deviceClass === "garage_door") return "gate";
      // Motion and presence sensors (#194).
      if (["motion", "occupancy", "presence"].includes(deviceClass)) return "motion";
      return undefined;
    case "sensor":
      if (deviceClass === "temperature") return "temperature";
      // The grid meter, a solar inverter or a home battery (#658); a plug's power stays out.
      if (deviceClass === "power") return isSourcePower(state) ? "power" : undefined;
      // Soil moisture sensors report the device class moisture (#491).
      if (deviceClass === "moisture") return "soil";
      return deviceClass === "humidity" ? "humidity" : undefined;
    case "valve":
      // Watering valves (#491) and valve actuators of underfloor heating loops (#479);
      // gas valves stay out.
      return deviceClass === "gas" ? undefined : "valve";
    case "fan":
      // Bathroom fans, decentral fans and ventilation units (#483).
      return "fan";
    case "lock":
      // Electric door locks (#236).
      return "lock";
    case "switch":
      // Smart plugs (#230); other switches are often settings of a device and stay out.
      return deviceClass === "outlet" ? "plug" : undefined;
    case "media_player":
      // Speakers (#240); televisions and receivers show with a neutral icon (#194).
      return deviceClass === "speaker" || deviceClass === "" ? "speaker" : "other";
    case "vacuum":
    case "lawn_mower":
    case "humidifier":
    case "water_heater":
    case "siren":
      // Whole devices DomusVox does not know yet still show up, with a neutral icon (#194).
      // Sensors and switches stay out: Home Assistant has many per device.
      return "other";
    case "climate":
      // Thermostat heads and room thermostats (#479).
      return "thermostat";
    case "event":
      // Doorbells and intercoms send an event entity with device class doorbell (#264).
      return deviceClass === "doorbell" ? "doorbell" : undefined;
    default:
      return undefined;
  }
}

/**
 * Words in a power sensor's entity id or name that say it measures the grid
 * connection, a solar system or a battery (#658), in English and German.
 * Every plug and appliance has its own power sensor; those stay out.
 */
const SOURCE_WORDS =
  /grid|netz|solar|photovolt|\bpv\b|_pv_|pv_|inverter|wechselrichter|batter|speicher|akku|storage|p1|einspeis|bezug|feed_?in/iu;

function isSourcePower(state: HaState): boolean {
  const name = attribute(state, "friendly_name");
  return SOURCE_WORDS.test(`${state.entity_id} ${typeof name === "string" ? name : ""}`);
}

/** Watts from a power sensor's value and unit (W, kW, MW); undefined if it is no number. */
function wattsOf(state: HaState): number | undefined {
  const value = Number.parseFloat(state.state);
  if (!Number.isFinite(value)) return undefined;
  const unit = attribute(state, "unit_of_measurement");
  if (unit === "kW") return value * 1000;
  if (unit === "MW") return value * 1_000_000;
  return value;
}

const clampPercent = (n: number) => Math.min(100, Math.max(0, Math.round(n)));

/** Celsius from a temperature sensor's value and unit; undefined if it is no number. */
function celsiusOf(state: HaState): number | undefined {
  const value = Number.parseFloat(state.state);
  if (!Number.isFinite(value)) return undefined;
  const unit = attribute(state, "unit_of_measurement");
  if (unit === "°F") return Math.round(((value - 32) * 5 * 10) / 9) / 10;
  if (unit === "K") return Math.round((value - 273.15) * 10) / 10;
  return value;
}

/**
 * The state of a Home Assistant entity as DomusVox sees it. "unavailable",
 * "unknown" and values DomusVox does not understand are "unavailable":
 * DomusVox never guesses.
 */
export function stateOf(state: HaState, kind: DeviceKind, now = Date.now()): DeviceState {
  const unavailable: DeviceState = { kind: "unavailable" };
  const domain = domainOf(state.entity_id);
  const s = state.state;
  switch (kind) {
    case "light":
      return s === "on" || s === "off" ? { kind: "light", on: s === "on" } : unavailable;
    case "plug":
      return s === "on" || s === "off" ? { kind: "plug", on: s === "on" } : unavailable;
    case "motion":
      return s === "on" || s === "off" ? { kind: "motion", detected: s === "on" } : unavailable;
    case "window":
    case "door":
    case "gate": {
      if (domain === "binary_sensor") {
        return s === "on" || s === "off" ? { kind: "contact", open: s === "on" } : unavailable;
      }
      // A garage door or gate as a cover: opening and closing count as open.
      if (!["open", "closed", "opening", "closing"].includes(s)) return unavailable;
      const position = attribute(state, "current_position");
      return {
        kind: "contact",
        open: s !== "closed",
        ...(typeof position === "number" ? { position: clampPercent(position) } : {}),
      };
    }
    case "shutter": {
      const position = attribute(state, "current_position");
      const moving =
        s === "opening"
          ? { moving: "opening" as const }
          : s === "closing"
            ? { moving: "closing" as const }
            : {};
      if (typeof position === "number") {
        return { kind: "cover", position: clampPercent(position), ...moving };
      }
      // Covers that only know open and closed.
      if (s === "open" || s === "opening") return { kind: "cover", position: 100, ...moving };
      if (s === "closed" || s === "closing") return { kind: "cover", position: 0, ...moving };
      return unavailable;
    }
    case "temperature": {
      const celsius = celsiusOf(state);
      return celsius === undefined ? unavailable : { kind: "temperature", celsius };
    }
    case "fan": {
      if (s !== "on" && s !== "off") return unavailable;
      const percent = attribute(state, "percentage");
      return {
        kind: "fan",
        on: s === "on",
        ...(typeof percent === "number" ? { percent: clampPercent(percent) } : {}),
      };
    }
    case "humidity": {
      const percent = Number.parseFloat(s);
      return Number.isFinite(percent) && percent >= 0 && percent <= 100
        ? { kind: "humidity", percent }
        : unavailable;
    }
    case "thermostat": {
      // A climate entity's state is its mode; the numbers are attributes in the system's unit.
      if (s === "unavailable" || s === "unknown") return unavailable;
      const target = attribute(state, "temperature");
      const current = attribute(state, "current_temperature");
      if (typeof target !== "number" && typeof current !== "number") return unavailable;
      const action = attribute(state, "hvac_action");
      return {
        kind: "thermostat",
        ...(typeof current === "number" ? { celsius: current } : {}),
        ...(typeof target === "number" ? { target } : {}),
        ...(action === "heating" ? { demand: 100 } : action === "idle" ? { demand: 0 } : {}),
      };
    }
    case "soil": {
      const percent = Number.parseFloat(s);
      return Number.isFinite(percent) && percent >= 0 && percent <= 100
        ? { kind: "soil", percent }
        : unavailable;
    }
    case "valve": {
      // Opening and closing count as open: water may run.
      if (!["open", "opening", "closed", "closing"].includes(s)) return unavailable;
      const position = attribute(state, "current_position");
      return {
        kind: "valve",
        open: s !== "closed",
        ...(typeof position === "number" ? { percent: clampPercent(position) } : {}),
      };
    }
    case "alarm": {
      if (s !== "on" && s !== "off") return unavailable;
      const declared = attribute(state, "device_class");
      const what =
        typeof declared === "string" && Object.hasOwn(HA_ALARMS, declared)
          ? HA_ALARMS[declared]
          : undefined;
      return { kind: "alarm", alarm: s === "on", ...(what && { what }) };
    }
    case "lock":
      // Locking and unlocking count as not yet locked; open means unlatched (#236).
      if (s === "jammed") return { kind: "lock", locked: false, jammed: true };
      if (!["locked", "unlocked", "locking", "unlocking", "open", "opening"].includes(s))
        return unavailable;
      return { kind: "lock", locked: s === "locked" };
    case "speaker": {
      // "on" and "idle" are switched on but quiet; "buffering" is about to play.
      if (!["playing", "buffering", "paused", "idle", "on", "off", "standby"].includes(s))
        return unavailable;
      const track = attribute(state, "media_title");
      const artist = attribute(state, "media_artist");
      const level = attribute(state, "volume_level");
      const title = [track, artist].filter((v) => typeof v === "string" && v !== "").join(" · ");
      return {
        kind: "speaker",
        playing: s === "playing" || s === "buffering",
        ...(title && { title }),
        ...(typeof level === "number" && { volume: clampPercent(level * 100) }),
      };
    }
    case "other":
      // Only shown; on or off where Home Assistant says so (#194).
      if (s === "unavailable" || s === "unknown") return unavailable;
      return s === "on" || s === "off" ? { kind: "other", on: s === "on" } : { kind: "other" };
    case "power": {
      // As Home Assistant counts it (#658); the fuse box says when that is the other way round.
      const watts = wattsOf(state);
      return watts === undefined ? unavailable : { kind: "power", watts };
    }
    case "camera":
      return unavailable;
    case "doorbell": {
      // An event entity's state is the time of its last event.
      if (s === "unavailable") return unavailable;
      const at = Date.parse(s);
      if (!Number.isFinite(at)) return { kind: "doorbell", ringing: false };
      return { kind: "doorbell", ringing: now - at < RING_MS && now >= at - 5000, since: s };
    }
  }
}

/** How long a doorbell counts as ringing after a ring (#264), as RING_MS in the core. */
export const RING_MS = 60_000;

/** When a ringing doorbell among these stops ringing; undefined if none rings. */
export function nextRingEnd(states: Iterable<HaState>, now = Date.now()): number | undefined {
  let end: number | undefined;
  for (const state of states) {
    if (kindOf(state) !== "doorbell") continue;
    const at = Date.parse(state.state);
    if (!Number.isFinite(at) || now - at >= RING_MS) continue;
    end = Math.min(end ?? Infinity, at + RING_MS);
  }
  return end;
}

/** A service call for Home Assistant: `call_service` with domain, service and data. */
export interface HaServiceCall {
  readonly domain: string;
  readonly service: string;
  readonly entityId: string;
  readonly data?: Readonly<Record<string, unknown>>;
}

/** Turns a DomusVox command into a service call, or undefined if the entity cannot do it. */
export function serviceFor(command: Command, state: HaState): HaServiceCall | undefined {
  if (command.deviceId !== domusvoxId(state.entity_id)) return undefined;
  // Only what the capability vocabulary allows for this kind (#435): a garage door is no shutter.
  const kind = kindOf(state);
  if (!kind || !takesCommand(kind, command.action)) return undefined;
  const domain = domainOf(state.entity_id);
  const entityId = state.entity_id;
  switch (command.action) {
    case "turn_on":
    case "turn_off":
      // A lock: turn_on locks, turn_off unlocks (#236).
      if (domain === "lock") {
        return { domain, service: command.action === "turn_on" ? "lock" : "unlock", entityId };
      }
      // A speaker plays and pauses (#240).
      if (domain === "media_player") {
        return {
          domain,
          service: command.action === "turn_on" ? "media_play" : "media_pause",
          entityId,
        };
      }
      if (domain === "valve") {
        return {
          domain,
          service: command.action === "turn_on" ? "open_valve" : "close_valve",
          entityId,
        };
      }
      return domain === "light" || domain === "fan" || domain === "switch"
        ? { domain, service: command.action, entityId }
        : undefined;
    case "set_temperature":
      if (domain !== "climate" || !Number.isFinite(command.celsius)) return undefined;
      return {
        domain,
        service: "set_temperature",
        entityId,
        data: { temperature: command.celsius },
      };
    case "set_position": {
      if (domain !== "cover" || !Number.isFinite(command.position)) return undefined;
      const position = clampPercent(command.position);
      const features = Number(attribute(state, "supported_features") ?? 0);
      if (features & COVER_SET_POSITION) {
        return { domain, service: "set_cover_position", entityId, data: { position } };
      }
      return { domain, service: position >= 50 ? "open_cover" : "close_cover", entityId };
    }
  }
}

/** Place ids are unique across floors and areas: "floor-…" and "area-…". */
export const floorPlaceId = (floorId: string) => `floor-${floorId}`;
export const areaPlaceId = (areaId: string) => `area-${areaId}`;

/**
 * Home Assistant's floors and areas as places for the hub (#366): floors at
 * the top, ordered by level, areas inside their floor.
 */
export function placesOf(registry: HaRegistry): SourcePlace[] {
  const floors = new Set(registry.floors.map((f) => f.floor_id));
  const byLevel = [...registry.floors].sort(
    (a, b) => (a.level ?? 0) - (b.level ?? 0) || a.name.localeCompare(b.name),
  );
  return [
    ...byLevel.map((floor) => ({ id: floorPlaceId(floor.floor_id), name: floor.name })),
    ...registry.areas.map((area) => ({
      id: areaPlaceId(area.area_id),
      name: area.name,
      ...(area.floor_id && floors.has(area.floor_id)
        ? { parent: floorPlaceId(area.floor_id) }
        : {}),
    })),
  ];
}

/** Lookup tables for one registry, built once per change. */
export interface RegistryIndex {
  readonly entities: ReadonlyMap<string, HaEntityEntry>;
  readonly devices: ReadonlyMap<string, HaDeviceEntry>;
  readonly areas: ReadonlyMap<string, HaArea>;
  readonly floors: ReadonlyMap<string, HaFloor>;
}

export function indexRegistry(registry: HaRegistry): RegistryIndex {
  return {
    entities: new Map(registry.entities.map((e) => [e.entity_id, e])),
    devices: new Map(registry.devices.map((d) => [d.id, d])),
    areas: new Map(registry.areas.map((a) => [a.area_id, a])),
    floors: new Map(registry.floors.map((f) => [f.floor_id, f])),
  };
}

/** Area and floor of an entity, innermost first: its own area, else its device's. */
export function zonesOf(entityId: string, index: RegistryIndex): string[] {
  const entry = index.entities.get(entityId);
  const device = entry?.device_id ? index.devices.get(entry.device_id) : undefined;
  const area = index.areas.get(entry?.area_id ?? device?.area_id ?? "");
  if (!area) return [];
  const floor = area.floor_id ? index.floors.get(area.floor_id) : undefined;
  return floor ? [area.name, floor.name] : [area.name];
}

/**
 * Whether DomusVox leaves an entity out: switched off, hidden, a setting of
 * its device, or one of DomusVox's own results (#535), which would else come
 * back as a second device.
 */
function leftOut(entry: HaEntityEntry | undefined): boolean {
  return (
    !!entry &&
    ([entry.disabled_by, entry.hidden_by, entry.entity_category].some(Boolean) ||
      isOwnHaEntity(entry))
  );
}

/** The name people see: the friendly name, else the registry's, else the entity id. */
function nameOf(state: HaState, index: RegistryIndex): string {
  const friendly = attribute(state, "friendly_name");
  if (typeof friendly === "string" && friendly.trim()) return friendly.trim();
  const entry = index.entities.get(state.entity_id);
  const device = entry?.device_id ? index.devices.get(entry.device_id) : undefined;
  return entry?.name ?? device?.name_by_user ?? device?.name ?? state.entity_id;
}

/**
 * The Zigbee device behind an entity (#48), the same key zigbee2mqtt's
 * bridge reports, so the hub shows a device that comes both ways once.
 * From ZHA's connection or from zigbee2mqtt's MQTT discovery.
 */
export function hardwareOf(entityId: string, index: RegistryIndex): string | undefined {
  const deviceId = index.entities.get(entityId)?.device_id;
  const device = deviceId ? index.devices.get(deviceId) : undefined;
  if (!device) return undefined;
  const ieee = (text: string) => {
    const hex = text.toLowerCase().replace(/^0x/u, "").replace(/[:-]/gu, "");
    return /^[0-9a-f]{16}$/u.test(hex) ? `zigbee:0x${hex}` : undefined;
  };
  for (const [type, value] of device.connections ?? []) {
    if (type === "zigbee" && typeof value === "string") {
      const found = ieee(value);
      if (found) return found;
    }
  }
  for (const [domain, id] of device.identifiers ?? []) {
    const match = typeof id === "string" ? /^zigbee2mqtt_(0x[0-9a-f]{16})$/iu.exec(id) : null;
    if (domain === "mqtt" && match?.[1]) return ieee(match[1]);
  }
  return undefined;
}

/**
 * The batteries of Home Assistant devices (#735), by device id: a sensor of
 * device class battery gives the percentage, a binary sensor of device class
 * battery says "low" (on). Both are entities of their own beside the contact
 * or thermostat they power.
 */
export function batteriesOf(states: Iterable<HaState>, index: RegistryIndex): Map<string, Battery> {
  const out = new Map<string, Battery>();
  for (const state of states) {
    if (attribute(state, "device_class") !== "battery") continue;
    const deviceId = index.entities.get(state.entity_id)?.device_id;
    if (!deviceId) continue;
    const domain = domainOf(state.entity_id);
    const had = out.get(deviceId) ?? {};
    if (domain === "sensor") {
      const percent = Number.parseFloat(state.state);
      if (Number.isFinite(percent)) out.set(deviceId, { ...had, percent });
    } else if (domain === "binary_sensor" && (state.state === "on" || state.state === "off")) {
      out.set(deviceId, { ...had, low: state.state === "on" });
    }
  }
  return out;
}

/** One entity as the hub sees it, or undefined if DomusVox does not show it. */
export function deviceOf(
  state: HaState,
  index: RegistryIndex,
  now = Date.now(),
  batteries: ReadonlyMap<string, Battery> = new Map(),
): SourceDevice | undefined {
  if (leftOut(index.entities.get(state.entity_id))) return undefined;
  const kind = kindOf(state);
  if (!kind) return undefined;
  return {
    id: domusvoxId(state.entity_id),
    name: nameOf(state, index),
    kind,
    zones: zonesOf(state.entity_id, index),
    state: withBattery(
      stateOf(state, kind, now),
      batteryFor(state.entity_id, kind, index, batteries),
    ),
    ...hardwareField(hardwareOf(state.entity_id, index)),
    ...(kind === "doorbell" ? cameraOfDevice(state.entity_id, index) : {}),
    // Home Assistant's camera proxy sends a still picture and a live one (MJPEG) of every camera (#438).
    ...(kind === "camera" && state.state !== "unavailable" ? { picture: "live" as const } : {}),
  };
}

/** The battery of the device an entity belongs to; a home battery (power) is no battery to change. */
function batteryFor(
  entityId: string,
  kind: DeviceKind,
  index: RegistryIndex,
  batteries: ReadonlyMap<string, Battery>,
): Battery | undefined {
  if (kind === "power") return undefined;
  const deviceId = index.entities.get(entityId)?.device_id;
  return deviceId ? batteries.get(deviceId) : undefined;
}

const hardwareField = (hardware: string | undefined) => (hardware ? { hardware } : {});

/** A video doorbell's camera: a camera entity of the same device (#264). */
function cameraOfDevice(entityId: string, index: RegistryIndex): { camera?: string } {
  const deviceId = index.entities.get(entityId)?.device_id;
  if (!deviceId) return {};
  for (const entry of index.entities.values()) {
    if (entry.device_id === deviceId && entry.entity_id.startsWith("camera.") && !leftOut(entry)) {
      return { camera: domusvoxId(entry.entity_id) };
    }
  }
  return {};
}

/** Where Home Assistant sends a camera's picture: still, or live as MJPEG (#438). */
export function picturePath(entityId: string, live: boolean): string {
  return `/api/${live ? "camera_proxy_stream" : "camera_proxy"}/${encodeURIComponent(entityId)}`;
}

/** The Home Assistant entities DomusVox shows, with their states, in a stable order. */
export function bridge(
  states: Iterable<HaState>,
  index: RegistryIndex,
  now = Date.now(),
): SourceDevice[] {
  const out: SourceDevice[] = [];
  const all = [...states];
  const batteries = batteriesOf(all, index);
  for (const state of all) {
    const device = deviceOf(state, index, now, batteries);
    if (device) out.push(device);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
