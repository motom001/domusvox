/**
 * The capabilities DomusVox knows, written down once in Matter's terms
 * (decision D53, issue #435). Every integration (Homey, Home Assistant …)
 * maps its devices onto these, so they cannot drift apart; a test checks the
 * names against Matter's own published data model.
 *
 * DomusVox keeps its own, simpler values for people (a shutter's position
 * counts how far it is open), and the conversions to and from Matter live
 * here, where the differences are written down:
 * - Matter's lift percentage counts how far a covering is closed (0 is open).
 * - A Matter contact sensor's StateValue is true while there is contact,
 *   which means closed.
 * - Matter measures temperatures in 1/100 °C.
 * - Matter measures relative humidity in 1/100 %.
 * - A fan's speed is FanControl's PercentCurrent; it runs when that is above 0.
 *   Fans switch with OnOff where they have it (#483).
 * - A thermostat's state is LocalTemperature in 1/100 °C; DomusVox sets a
 *   temperature, Matter raises or lowers the setpoint by tenths of a degree
 *   (SetpointRaiseLower), so the integration works out the step (#479).
 * - Soil moisture is SoilMeasurement's SoilMoistureMeasuredValue, in whole percent (#491).
 * - A smoke and CO alarm's ExpressedState is 0 normal, 1 smoke alarm, 2 CO alarm,
 *   3 battery alert, …; it only reports, nothing is switched (#244).
 * - A motion sensor's Occupancy is a bitmap; bit 0 set means someone is there (#194).
 * - A door lock's LockState is 0 not fully locked (jammed), 1 locked, 2 unlocked, 3 unlatched;
 *   turn_on locks (LockDoor), turn_off unlocks (UnlockDoor) (#236).
 * - A valve's (watering #491, heating actuator #479) CurrentState is 0 closed, 1 open, 2 moving (#491).
 * - A doorbell is a Matter switch (#264): CurrentPosition 1 while pressed;
 *   DomusVox keeps it "ringing" for a minute after the press.
 * - A power meter (#658) is ElectricalPowerMeasurement's ActivePower in
 *   milliwatts; DomusVox keeps watts. Matter counts power imported by the
 *   device as positive; DomusVox counts each source as its PowerSource says.
 */
import type { Command, DeviceState } from "./integration.ts";
import type { DeviceKind } from "./model.ts";

/** A Matter attribute or command, by the cluster and element names of the Matter specification. */
export interface MatterElement {
  readonly cluster: string;
  readonly element: string;
}

export interface Capability {
  /** Matter device types a device of this kind is, the most common first. */
  readonly deviceTypes: readonly string[];
  /** Where its state is in Matter; none for cameras (their picture is a stream). */
  readonly state?: MatterElement;
  /** The DomusVox commands it takes, and the Matter command each one is. */
  readonly commands: Readonly<Partial<Record<Command["action"], MatterElement>>>;
}

const contact: Capability = {
  deviceTypes: ["ContactSensor"],
  state: { cluster: "BooleanState", element: "StateValue" },
  commands: {},
};

export const CAPABILITIES: Readonly<Record<DeviceKind, Capability>> = {
  light: {
    deviceTypes: ["OnOffLight", "DimmableLight", "ColorTemperatureLight", "ExtendedColorLight"],
    state: { cluster: "OnOff", element: "OnOff" },
    commands: {
      turn_on: { cluster: "OnOff", element: "On" },
      turn_off: { cluster: "OnOff", element: "Off" },
    },
  },
  window: contact,
  door: contact,
  // Matter has no garage door device type yet: a gate is a contact sensor.
  gate: contact,
  shutter: {
    deviceTypes: ["WindowCovering"],
    state: { cluster: "WindowCovering", element: "CurrentPositionLiftPercentage" },
    commands: { set_position: { cluster: "WindowCovering", element: "GoToLiftPercentage" } },
  },
  temperature: {
    deviceTypes: ["TemperatureSensor"],
    state: { cluster: "TemperatureMeasurement", element: "MeasuredValue" },
    commands: {},
  },
  camera: {
    deviceTypes: ["Camera"],
    commands: {},
  },
  doorbell: {
    deviceTypes: ["Doorbell", "AudioDoorbell"],
    state: { cluster: "Switch", element: "CurrentPosition" },
    commands: {},
  },
  fan: {
    deviceTypes: ["Fan"],
    state: { cluster: "FanControl", element: "PercentCurrent" },
    commands: {
      turn_on: { cluster: "OnOff", element: "On" },
      turn_off: { cluster: "OnOff", element: "Off" },
    },
  },
  humidity: {
    deviceTypes: ["HumiditySensor"],
    state: { cluster: "RelativeHumidityMeasurement", element: "MeasuredValue" },
    commands: {},
  },
  thermostat: {
    deviceTypes: ["Thermostat"],
    state: { cluster: "Thermostat", element: "LocalTemperature" },
    commands: { set_temperature: { cluster: "Thermostat", element: "SetpointRaiseLower" } },
  },
  soil: {
    deviceTypes: ["SoilSensor"],
    state: { cluster: "SoilMeasurement", element: "SoilMoistureMeasuredValue" },
    commands: {},
  },
  motion: {
    deviceTypes: ["OccupancySensor"],
    state: { cluster: "OccupancySensing", element: "Occupancy" },
    commands: {},
  },
  plug: {
    deviceTypes: ["OnOffPlugInUnit"],
    state: { cluster: "OnOff", element: "OnOff" },
    commands: {
      turn_on: { cluster: "OnOff", element: "On" },
      turn_off: { cluster: "OnOff", element: "Off" },
    },
  },
  alarm: {
    deviceTypes: ["SmokeCoAlarm", "WaterLeakDetector"],
    state: { cluster: "SmokeCoAlarm", element: "ExpressedState" },
    commands: {},
  },
  lock: {
    deviceTypes: ["DoorLock"],
    state: { cluster: "DoorLock", element: "LockState" },
    commands: {
      turn_on: { cluster: "DoorLock", element: "LockDoor" },
      turn_off: { cluster: "DoorLock", element: "UnlockDoor" },
    },
  },
  // A speaker (#240): Matter's Speaker plays while OnOff is on (not muted); DomusVox
  // starts and pauses it with On and Off.
  speaker: {
    deviceTypes: ["Speaker"],
    state: { cluster: "OnOff", element: "OnOff" },
    commands: {
      turn_on: { cluster: "OnOff", element: "On" },
      turn_off: { cluster: "OnOff", element: "Off" },
    },
  },
  // A grid meter, solar inverter or home battery (#658); it only measures.
  power: {
    deviceTypes: ["ElectricalSensor", "SolarPower", "BatteryStorage"],
    state: { cluster: "ElectricalPowerMeasurement", element: "ActivePower" },
    commands: {},
  },
  // A device of a kind DomusVox does not know yet (#194): no Matter type, shown only.
  other: {
    deviceTypes: [],
    commands: {},
  },
  valve: {
    deviceTypes: ["WaterValve"],
    state: { cluster: "ValveConfigurationAndControl", element: "CurrentState" },
    commands: {
      turn_on: { cluster: "ValveConfigurationAndControl", element: "Open" },
      turn_off: { cluster: "ValveConfigurationAndControl", element: "Close" },
    },
  },
};

/** Whether a device of this kind takes this command. */
export function takesCommand(kind: DeviceKind, action: Command["action"]): boolean {
  return CAPABILITIES[kind].commands[action] !== undefined;
}

/** A DomusVox state as the value of its Matter attribute; undefined when it has none. */
export function toMatterValue(state: DeviceState): boolean | number | undefined {
  switch (state.kind) {
    case "light":
    case "plug":
      return state.on;
    case "motion":
      return state.detected ? 1 : 0;
    case "contact":
      return !state.open;
    case "cover":
      return 100 - state.position;
    case "temperature":
      return Math.round(state.celsius * 100);
    case "doorbell":
      return state.ringing ? 1 : 0;
    case "fan":
      return Math.round(state.percent ?? (state.on ? 100 : 0));
    case "humidity":
      return Math.round(state.percent * 100);
    case "thermostat":
      return state.celsius === undefined ? undefined : Math.round(state.celsius * 100);
    case "soil":
      return Math.round(state.percent);
    case "valve":
      return state.open ? 1 : 0;
    case "lock":
      return state.jammed ? 0 : state.locked ? 1 : 2;
    case "speaker":
      return state.playing;
    case "power":
      return Math.round(state.watts * 1000);
    case "other":
      return state.on;
    case "alarm":
      if (state.alarm) return state.what === "co" ? 2 : 1;
      return state.lowBattery ? 3 : 0;
    case "unavailable":
      return undefined;
  }
}

/** The value of a Matter attribute as the DomusVox state of a device of this kind. */
export function fromMatterValue(kind: DeviceKind, value: unknown): DeviceState {
  const unavailable: DeviceState = { kind: "unavailable" };
  switch (kind) {
    case "light":
      return typeof value === "boolean" ? { kind: "light", on: value } : unavailable;
    case "plug":
      return typeof value === "boolean" ? { kind: "plug", on: value } : unavailable;
    case "motion":
      // Occupancy is a bitmap; its lowest bit says occupied.
      return typeof value === "number"
        ? { kind: "motion", detected: (value & 1) === 1 }
        : unavailable;
    case "window":
    case "door":
    case "gate":
      return typeof value === "boolean" ? { kind: "contact", open: !value } : unavailable;
    case "shutter":
      return typeof value === "number" && value >= 0 && value <= 100
        ? { kind: "cover", position: 100 - value }
        : unavailable;
    case "temperature":
      return typeof value === "number"
        ? { kind: "temperature", celsius: value / 100 }
        : unavailable;
    case "camera":
      return unavailable;
    case "doorbell":
      return typeof value === "number" ? { kind: "doorbell", ringing: value > 0 } : unavailable;
    case "fan":
      return typeof value === "number" && value >= 0 && value <= 100
        ? { kind: "fan", on: value > 0, percent: value }
        : unavailable;
    case "humidity":
      return typeof value === "number" && value >= 0 && value <= 10000
        ? { kind: "humidity", percent: value / 100 }
        : unavailable;
    case "thermostat":
      return typeof value === "number" ? { kind: "thermostat", celsius: value / 100 } : unavailable;
    case "soil":
      return typeof value === "number" && value >= 0 && value <= 100
        ? { kind: "soil", percent: value }
        : unavailable;
    case "alarm":
      if (value === 1) return { kind: "alarm", alarm: true, what: "smoke" };
      if (value === 2) return { kind: "alarm", alarm: true, what: "co" };
      if (value === 3) return { kind: "alarm", alarm: false, lowBattery: true };
      return typeof value === "number" ? { kind: "alarm", alarm: false } : unavailable;
    case "lock":
      return value === 1
        ? { kind: "lock", locked: true }
        : value === 2 || value === 3
          ? { kind: "lock", locked: false }
          : value === 0
            ? { kind: "lock", locked: false, jammed: true }
            : unavailable;
    case "speaker":
      return typeof value === "boolean" ? { kind: "speaker", playing: value } : unavailable;
    case "power":
      return typeof value === "number" && Number.isFinite(value)
        ? { kind: "power", watts: value / 1000 }
        : unavailable;
    case "other":
      return typeof value === "boolean" ? { kind: "other", on: value } : { kind: "other" };
    case "valve":
      // 2 is "transitioning": not closed any more, so water may run.
      return value === 0 || value === 1 || value === 2
        ? { kind: "valve", open: value !== 0 }
        : unavailable;
  }
}
