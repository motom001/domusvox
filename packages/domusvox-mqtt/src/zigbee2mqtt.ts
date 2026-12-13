/**
 * How zigbee2mqtt's devices and states become DomusVox devices and states,
 * and DomusVox commands become zigbee2mqtt messages (#48, D53).
 *
 * Pure functions, used by the bridge in zigbee2mqtt-bridge.ts. zigbee2mqtt's
 * messages are described here only as far as DomusVox reads them:
 *
 *   <base>/bridge/state            "online" / "offline" (or {"state": …}), retained
 *   <base>/bridge/devices          every device with what it "exposes", retained
 *   <base>/<friendly name>         the device's state as JSON
 *   <base>/<friendly name>/availability  "online" / "offline" (or {"state": …})
 *   <base>/<friendly name>/set     what DomusVox sends to switch it
 *   <base>/<friendly name>/get     asks the device for its state
 *
 * A device can expose several things (a plug with a power meter, a sensor
 * for temperature and humidity, a switch with two channels); each becomes a
 * DomusVox device of its own, named after the property it reads, so its id
 * stays the same when zigbee2mqtt learns more about the device.
 */
import {
  takesCommand,
  withBattery,
  type Battery,
  type AlarmKind,
  type Command,
  type DeviceKind,
  type DeviceState,
} from "@domusvox/core";
import type { SourceDevice } from "@domusvox/hub";

/** One entry of what a device exposes; composite ones ("light", "cover") hold features. */
export interface Z2mExpose {
  readonly type: string;
  readonly name?: string;
  readonly property?: string;
  readonly endpoint?: string;
  readonly value_on?: unknown;
  readonly value_off?: unknown;
  readonly features?: readonly Z2mExpose[];
}

/** One entry of `<base>/bridge/devices`. */
export interface Z2mDevice {
  readonly ieee_address: string;
  readonly friendly_name: string;
  /** "Coordinator", "Router" or "EndDevice". */
  readonly type?: string;
  readonly disabled?: boolean;
  readonly definition?: {
    readonly model?: string;
    readonly vendor?: string;
    readonly exposes?: readonly Z2mExpose[];
  } | null;
}

/** One thing of a zigbee2mqtt device that DomusVox shows as a device. */
export interface Z2mEntity {
  /** "zigbee2mqtt-0x00158d0001a2b3c4-state". */
  readonly id: string;
  /** The device's IEEE address, "0x00158d0001a2b3c4". */
  readonly ieee: string;
  readonly friendlyName: string;
  readonly kind: DeviceKind;
  /** The property in the state message that says what DomusVox shows. */
  readonly property: string;
  readonly on?: unknown;
  readonly off?: unknown;
  /** Covers: where the position is, if the cover knows one. */
  readonly position?: string;
  /** Thermostats: the set temperature. */
  readonly setpoint?: string;
  /** Alarms: what it warns of. */
  readonly what?: AlarmKind;
  readonly endpoint?: string;
}

export const ID_PREFIX = "zigbee2mqtt-";

/** The topic zigbee2mqtt uses unless told otherwise. */
export const DEFAULT_BASE_TOPIC = "zigbee2mqtt";

/** The hardware key that tells the hub two systems report the same device (D53). */
export function hardwareOf(ieee: string): string {
  return `zigbee:${ieee.toLowerCase()}`;
}

/**
 * An IEEE address as zigbee2mqtt writes it ("0x00158d0001a2b3c4"), from that
 * form or the one with colons that Home Assistant's ZHA uses; undefined if it is none.
 */
export function ieeeOf(text: string): string | undefined {
  const hex = text.toLowerCase().replace(/^0x/u, "").replace(/[:-]/gu, "");
  return /^[0-9a-f]{16}$/u.test(hex) ? `0x${hex}` : undefined;
}

function idOf(ieee: string, property: string): string {
  return `${ID_PREFIX}${ieee.toLowerCase()}-${property.toLowerCase().replace(/[^a-z0-9]+/gu, "-")}`;
}

/** Binary sensors DomusVox shows, by property: what they are. */
const ALARMS: Readonly<Record<string, AlarmKind>> = {
  smoke: "smoke",
  carbon_monoxide: "co",
  gas: "gas",
  water_leak: "water",
};

const feature = (expose: Z2mExpose, name: string): Z2mExpose | undefined =>
  expose.features?.find((f) => f.name === name && f.property);

/** The things of one device DomusVox shows, in the order zigbee2mqtt lists them. */
export function entitiesOf(device: Z2mDevice): Z2mEntity[] {
  if (device.type === "Coordinator" || device.disabled) return [];
  const ieee = ieeeOf(device.ieee_address);
  if (!ieee) return [];
  const out: Z2mEntity[] = [];
  const base = { ieee, friendlyName: device.friendly_name };
  const add = (entity: Omit<Z2mEntity, "id" | "ieee" | "friendlyName">) => {
    const id = idOf(ieee, entity.property);
    if (out.some((e) => e.id === id)) return;
    out.push({ ...base, id, ...entity });
  };
  for (const expose of device.definition?.exposes ?? []) {
    const endpoint = expose.endpoint ? { endpoint: expose.endpoint } : {};
    switch (expose.type) {
      case "light":
      case "switch":
      case "lock": {
        const state = feature(expose, "state");
        if (!state?.property) break;
        const kind = expose.type === "light" ? "light" : expose.type === "switch" ? "plug" : "lock";
        add({
          kind,
          property: state.property,
          on: state.value_on ?? (kind === "lock" ? "LOCK" : "ON"),
          off: state.value_off ?? (kind === "lock" ? "UNLOCK" : "OFF"),
          ...endpoint,
        });
        break;
      }
      case "cover": {
        const state = feature(expose, "state");
        const position = feature(expose, "position");
        const property = position?.property ?? state?.property;
        if (!property) break;
        add({
          kind: "shutter",
          property,
          ...(position?.property ? { position: position.property } : {}),
          ...endpoint,
        });
        break;
      }
      case "climate": {
        const measured = feature(expose, "local_temperature");
        const setpoint =
          feature(expose, "occupied_heating_setpoint") ??
          feature(expose, "current_heating_setpoint");
        const property = measured?.property ?? setpoint?.property;
        if (!property) break;
        add({
          kind: "thermostat",
          property,
          ...(setpoint?.property ? { setpoint: setpoint.property } : {}),
          ...endpoint,
        });
        break;
      }
      case "binary": {
        const property = expose.property;
        if (!property) break;
        if (expose.name === "contact") {
          add({ kind: "window", property, on: expose.value_on, off: expose.value_off });
        } else if (expose.name && Object.hasOwn(ALARMS, expose.name)) {
          add({
            kind: "alarm",
            property,
            what: ALARMS[expose.name] ?? "smoke",
            on: expose.value_on ?? true,
          });
        } else if (expose.name === "occupancy" || expose.name === "presence") {
          add({ kind: "motion", property, on: expose.value_on ?? true });
        }
        break;
      }
      case "numeric": {
        const property = expose.property;
        if (!property) break;
        if (expose.name === "temperature") add({ kind: "temperature", property });
        else if (expose.name === "humidity") add({ kind: "humidity", property });
        else if (expose.name === "soil_moisture") add({ kind: "soil", property });
        break;
      }
      default:
        break;
    }
  }
  return out;
}

/** Every thing of every device DomusVox shows, by id. */
export function entitiesOfAll(devices: readonly Z2mDevice[]): Map<string, Z2mEntity> {
  return new Map(devices.flatMap(entitiesOf).map((e) => [e.id, e]));
}

/**
 * Name and places from the friendly name: zigbee2mqtt has no rooms, but
 * many name devices "Ground floor/Kitchen/Ceiling light"; the parts before
 * the last become the places, innermost first.
 */
export function nameAndZones(friendlyName: string): { name: string; zones: string[] } {
  const parts = friendlyName
    .split("/")
    .map((p) => p.trim())
    .filter(Boolean);
  const name = parts.pop() ?? friendlyName;
  return { name, zones: parts.reverse() };
}

/** The device's state message as an object; undefined if it is none. */
export function parseState(payload: string): Readonly<Record<string, unknown>> | undefined {
  try {
    const parsed: unknown = JSON.parse(payload);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** "online" or {"state":"online"} (zigbee2mqtt 2) → true; "offline" → false; else undefined. */
export function parseOnline(payload: string): boolean | undefined {
  const text = payload.trim();
  const word = text.startsWith("{") ? parseState(text)?.state : text;
  if (word === "online") return true;
  if (word === "offline") return false;
  return undefined;
}

const numberAt = (state: Readonly<Record<string, unknown>>, key: string | undefined) => {
  const value = key === undefined ? undefined : state[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
};

const clampPercent = (value: number) => Math.min(100, Math.max(0, Math.round(value)));

/**
 * What DomusVox shows for a thing, from the device's last state message;
 * "unavailable" while there is none or the device is offline.
 */
export function stateOf(
  entity: Z2mEntity,
  state: Readonly<Record<string, unknown>> | undefined,
  online = true,
): DeviceState {
  const unavailable: DeviceState = { kind: "unavailable" };
  if (!state || !online) return unavailable;
  const value = state[entity.property];
  switch (entity.kind) {
    case "light":
      return value === undefined ? unavailable : { kind: "light", on: value === entity.on };
    case "plug": {
      if (value === undefined) return unavailable;
      // A plug that measures what it draws reports it as "power" (or "power_l1" on a channel).
      const watts = numberAt(state, entity.endpoint ? `power_${entity.endpoint}` : "power");
      return { kind: "plug", on: value === entity.on, ...(watts !== undefined ? { watts } : {}) };
    }
    case "lock":
      return value === undefined ? unavailable : { kind: "lock", locked: value === entity.on };
    case "shutter": {
      const position = numberAt(state, entity.position);
      const word = typeof state.state === "string" ? state.state.toUpperCase() : undefined;
      const known =
        position ?? (word === "OPEN" ? 100 : word === "CLOSE" || word === "CLOSED" ? 0 : undefined);
      if (known === undefined) return unavailable;
      const moving =
        state.moving === "UP" ? "opening" : state.moving === "DOWN" ? "closing" : undefined;
      return { kind: "cover", position: clampPercent(known), ...(moving ? { moving } : {}) };
    }
    case "window":
      // zigbee2mqtt: contact true is closed (value_off), false is open.
      if (typeof value !== "boolean") return unavailable;
      return { kind: "contact", open: entity.on !== undefined ? value === entity.on : !value };
    case "alarm":
      if (value === undefined) return unavailable;
      return {
        kind: "alarm",
        alarm: value === entity.on,
        ...(entity.what ? { what: entity.what } : {}),
        ...(state.battery_low === true ? { lowBattery: true } : {}),
      };
    case "motion":
      return value === undefined ? unavailable : { kind: "motion", detected: value === entity.on };
    case "temperature": {
      const celsius = numberAt(state, entity.property);
      return celsius === undefined ? unavailable : { kind: "temperature", celsius };
    }
    case "humidity": {
      const percent = numberAt(state, entity.property);
      return percent === undefined
        ? unavailable
        : { kind: "humidity", percent: clampPercent(percent) };
    }
    case "soil": {
      const percent = numberAt(state, entity.property);
      return percent === undefined ? unavailable : { kind: "soil", percent: clampPercent(percent) };
    }
    case "thermostat": {
      const celsius = numberAt(
        state,
        entity.property === entity.setpoint ? undefined : entity.property,
      );
      const target = numberAt(state, entity.setpoint);
      const demand = numberAt(state, "pi_heating_demand");
      if (celsius === undefined && target === undefined) return unavailable;
      return {
        kind: "thermostat",
        ...(celsius !== undefined ? { celsius } : {}),
        ...(target !== undefined ? { target } : {}),
        ...(demand !== undefined ? { demand: clampPercent(demand) } : {}),
      };
    }
    default:
      return unavailable;
  }
}

/** A Zigbee device's battery from its state message (#735): battery in percent, battery_low. */
export function batteryOf(
  state: Readonly<Record<string, unknown>> | undefined,
): Battery | undefined {
  if (!state) return undefined;
  const percent = state.battery;
  const low = state.battery_low;
  if (typeof percent !== "number" && typeof low !== "boolean") return undefined;
  return {
    ...(typeof percent === "number" && Number.isFinite(percent) && { percent }),
    ...(typeof low === "boolean" && { low }),
  };
}

/** One thing as the hub sees it. */
export function sourceDeviceOf(
  entity: Z2mEntity,
  state: Readonly<Record<string, unknown>> | undefined,
  online = true,
): SourceDevice {
  const { name, zones } = nameAndZones(entity.friendlyName);
  return {
    id: entity.id,
    name: entity.endpoint ? `${name} ${entity.endpoint.toUpperCase()}` : name,
    kind: entity.kind,
    zones,
    state: withBattery(stateOf(entity, state, online), batteryOf(state)),
    hardware: hardwareOf(entity.ieee),
  };
}

/** A message to zigbee2mqtt. */
export interface Z2mMessage {
  readonly topic: string;
  readonly payload: string;
}

/** What to send zigbee2mqtt for a command; undefined if the thing cannot do it. */
export function commandFor(
  entity: Z2mEntity,
  command: Command,
  base: string,
): Z2mMessage | undefined {
  if (command.deviceId !== entity.id || !takesCommand(entity.kind, command.action))
    return undefined;
  const topic = `${base}/${entity.friendlyName}/set`;
  const send = (data: Record<string, unknown>) => ({ topic, payload: JSON.stringify(data) });
  switch (command.action) {
    case "turn_on":
    case "turn_off":
      if (!["light", "plug", "lock"].includes(entity.kind)) return undefined;
      return send({ [entity.property]: command.action === "turn_on" ? entity.on : entity.off });
    case "set_position": {
      if (entity.kind !== "shutter" || !Number.isFinite(command.position)) return undefined;
      const position = clampPercent(command.position);
      if (entity.position) return send({ [entity.position]: position });
      // A cover without a position only opens and closes.
      return send({ [entity.property]: position >= 50 ? "OPEN" : "CLOSE" });
    }
    case "set_temperature":
      if (entity.kind !== "thermostat" || !entity.setpoint || !Number.isFinite(command.celsius)) {
        return undefined;
      }
      return send({ [entity.setpoint]: command.celsius });
    default:
      return undefined;
  }
}

/**
 * Asks a device for its state: zigbee2mqtt keeps device states unretained by
 * default, so after connecting DomusVox would know them only after the next
 * change. Only things that are powered answer; sensors on batteries sleep.
 */
export function readRequestFor(entities: readonly Z2mEntity[], base: string): Z2mMessage[] {
  const byDevice = new Map<string, Set<string>>();
  for (const entity of entities) {
    if (!["light", "plug", "lock", "shutter", "thermostat"].includes(entity.kind)) continue;
    const properties = byDevice.get(entity.friendlyName) ?? new Set<string>();
    properties.add(entity.property);
    if (entity.position) properties.add(entity.position);
    if (entity.setpoint) properties.add(entity.setpoint);
    byDevice.set(entity.friendlyName, properties);
  }
  return [...byDevice].map(([friendlyName, properties]) => ({
    topic: `${base}/${friendlyName}/get`,
    payload: JSON.stringify(Object.fromEntries([...properties].map((p) => [p, ""]))),
  }));
}
