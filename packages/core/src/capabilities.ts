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
 * - A valve's (watering #491, heating actuator #479) CurrentState is 0 closed, 1 open, 2 moving (#491).
 * - A doorbell is a Matter switch (#264): CurrentPosition 1 while pressed;
 *   DomusVox keeps it "ringing" for a minute after the press.
 * - A smoke alarm is a SmokeCoAlarm (#244), smoke and carbon monoxide in one
 *   body; its ExpressedState says what it sounds for (1 smoke, 2 carbon
 *   monoxide, 7 and 8 the same from an interconnected alarm, 3 battery).
 * - A water leak sensor is a WaterLeakDetector: BooleanState true is a leak.
 * - An electric door lock is a DoorLock (#236): LockState 1 is locked; 0 (not
 *   fully locked), 2 unlocked and 3 unlatched count as unlocked.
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
  valve: {
    deviceTypes: ["WaterValve"],
    state: { cluster: "ValveConfigurationAndControl", element: "CurrentState" },
    commands: {
      turn_on: { cluster: "ValveConfigurationAndControl", element: "Open" },
      turn_off: { cluster: "ValveConfigurationAndControl", element: "Close" },
    },
  },
  smoke: {
    deviceTypes: ["SmokeCoAlarm"],
    state: { cluster: "SmokeCoAlarm", element: "ExpressedState" },
    commands: {},
  },
  leak: {
    deviceTypes: ["WaterLeakDetector"],
    state: { cluster: "BooleanState", element: "StateValue" },
    commands: {},
  },
  lock: {
    deviceTypes: ["DoorLock"],
    state: { cluster: "DoorLock", element: "LockState" },
    commands: {
      lock: { cluster: "DoorLock", element: "LockDoor" },
      unlock: { cluster: "DoorLock", element: "UnlockDoor" },
    },
  },
};

/** SmokeCoAlarm ExpressedState values DomusVox reads (#244). */
const EXPRESSED = { normal: 0, smoke: 1, co: 2, battery: 3, linkedSmoke: 7, linkedCo: 8 } as const;

/** Whether a device of this kind takes this command. */
export function takesCommand(kind: DeviceKind, action: Command["action"]): boolean {
  return CAPABILITIES[kind].commands[action] !== undefined;
}

/**
 * A DomusVox state as the value of its Matter attribute; undefined when it has
 * none. Alarms need the device kind: a water leak sensor's value is a boolean.
 */
export function toMatterValue(state: DeviceState, kind?: DeviceKind): boolean | number | undefined {
  switch (state.kind) {
    case "light":
      return state.on;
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
    case "alarm":
      if (kind === "leak" || state.alarm === "water") return state.alarm === "water";
      if (state.alarm === "smoke") return EXPRESSED.smoke;
      if (state.alarm === "co") return EXPRESSED.co;
      return state.lowBattery ? EXPRESSED.battery : EXPRESSED.normal;
    case "lock":
      return state.locked ? 1 : 2;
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
    case "valve":
      // 2 is "transitioning": not closed any more, so water may run.
      return value === 0 || value === 1 || value === 2
        ? { kind: "valve", open: value !== 0 }
        : unavailable;
    case "smoke":
      if (value === EXPRESSED.smoke || value === EXPRESSED.linkedSmoke)
        return { kind: "alarm", alarm: "smoke" };
      if (value === EXPRESSED.co || value === EXPRESSED.linkedCo)
        return { kind: "alarm", alarm: "co" };
      if (value === EXPRESSED.battery) return { kind: "alarm", lowBattery: true };
      // Testing, a hardware fault or end of service: quiet, not an alarm.
      return typeof value === "number" ? { kind: "alarm" } : unavailable;
    case "leak":
      return typeof value === "boolean"
        ? value
          ? { kind: "alarm", alarm: "water" }
          : { kind: "alarm" }
        : unavailable;
    case "lock":
      return value === 0 || value === 1 || value === 2 || value === 3
        ? { kind: "lock", locked: value === 1 }
        : unavailable;
  }
}
