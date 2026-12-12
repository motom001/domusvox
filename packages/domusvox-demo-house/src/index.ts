import {
  parseHouse,
  type Command,
  type DeviceState,
  type DeviceStates,
  type House,
  type Integration,
  type StatesListener,
} from "@domusvox/core";
import demoHouseJson from "./demo-house.json" with { type: "json" };

/** The fictional demo house, checked against the house model. */
export function createDemoHouse(): House {
  return parseHouse(demoHouseJson);
}

/**
 * The state the demo starts in: two lights on and the kitchen window open,
 * so the status line has something to say. The bedroom shutter is down and
 * the one in the children's room halfway. The bathroom is humid after a
 * shower and its fan is off, so the hint "air now" shows (#483).
 */
export function initialDemoStates(house: House): Map<string, DeviceState> {
  const states = new Map<string, DeviceState>();
  const lightsOn = new Set(["living-room-light", "hallway-light"]);
  const open = new Set(["kitchen-window"]);
  const shutters: Record<string, number> = { "bedroom-shutter": 0, "childrens-room-shutter": 50 };
  const temperatures: Record<string, number> = {
    "living-room-temperature": 21.5,
    "bathroom-temperature": 23,
  };
  const humidity: Record<string, number> = { "bathroom-humidity": 74 };
  for (const device of house.household.devices) {
    switch (device.kind) {
      case "light":
        states.set(device.id, { kind: "light", on: lightsOn.has(device.id) });
        break;
      case "window":
      case "door":
      case "gate":
        states.set(device.id, { kind: "contact", open: open.has(device.id) });
        break;
      case "shutter":
        states.set(device.id, { kind: "cover", position: shutters[device.id] ?? 100 });
        break;
      case "temperature":
        states.set(device.id, { kind: "temperature", celsius: temperatures[device.id] ?? 20 });
        break;
      case "fan":
        states.set(device.id, { kind: "fan", on: false });
        break;
      case "humidity":
        states.set(device.id, { kind: "humidity", percent: humidity[device.id] ?? 50 });
        break;
      case "thermostat":
        // A bedroom kept cool: 18 °C wanted, 17.5 °C measured, so it asks a little for heat.
        states.set(device.id, { kind: "thermostat", celsius: 17.5, target: 18, demand: 30 });
        break;
      case "valve":
        states.set(device.id, { kind: "valve", open: true });
        break;
      case "lock":
        states.set(device.id, { kind: "lock", locked: true });
        break;
      case "plug":
        states.set(device.id, { kind: "plug", on: false });
        break;
      case "motion":
        states.set(device.id, { kind: "motion", detected: false });
        break;
      case "doorbell":
        // Two bells (#585): at the garden gate and at the front door; both quiet at first.
        states.set(device.id, { kind: "doorbell", ringing: false });
        break;
      case "speaker":
        // The radio plays in the living room (#240).
        states.set(device.id, { kind: "speaker", playing: true, title: "Radio", volume: 30 });
        break;
    }
  }
  return states;
}

export interface DemoOptions {
  /**
   * How long a shutter takes for each tenth of its way, in milliseconds.
   * Real shutters take a few seconds; 0 moves them at once (for tests).
   */
  readonly shutterStepMs?: number;
  /**
   * How often a running fan takes two points off the humidity of its room,
   * in milliseconds (#483). The demo dries faster than a real bathroom.
   */
  readonly dryStepMs?: number;
}

/** Where a running fan stops drying the demo bathroom. */
const DRY = 55;

const SHUTTER_STEP = 10;

/** A simulated smart home system that keeps all states in memory. */
export class DemoIntegration implements Integration {
  readonly id = "demo";
  #states: Map<string, DeviceState>;
  readonly #listeners = new Set<StatesListener>();
  readonly #moving = new Map<string, ReturnType<typeof setInterval>>();
  readonly #shutterStepMs: number;
  readonly #dryStepMs: number;
  readonly #house: House;
  readonly #drying = new Map<string, ReturnType<typeof setInterval>>();

  constructor(
    house: House,
    states: Map<string, DeviceState> = initialDemoStates(house),
    options: DemoOptions = {},
  ) {
    this.#states = new Map(states);
    this.#shutterStepMs = options.shutterStepMs ?? 300;
    this.#dryStepMs = options.dryStepMs ?? 30_000;
    this.#house = house;
  }

  states(): DeviceStates {
    return this.#states;
  }

  subscribe(listener: StatesListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Changes a state as if it happened in the house, e.g. someone opened a window. */
  set(deviceId: string, state: DeviceState): void {
    this.#states = new Map(this.#states).set(deviceId, state);
    for (const listener of this.#listeners) listener(this.#states);
  }

  execute(command: Command): Promise<void> {
    const current = this.#states.get(command.deviceId);
    if (command.action === "set_position") {
      if (current?.kind !== "cover") {
        return Promise.reject(new Error(`Device ${command.deviceId} cannot be moved`));
      }
      this.#move(command.deviceId, current.position, command.position);
      return Promise.resolve();
    }
    if (command.action === "set_temperature") {
      if (current?.kind !== "thermostat") {
        return Promise.reject(new Error(`Device ${command.deviceId} takes no temperature`));
      }
      const target = command.celsius;
      const celsius = current.celsius ?? target;
      this.set(command.deviceId, {
        ...current,
        target,
        demand: target > celsius ? Math.min(100, Math.round((target - celsius) * 40)) : 0,
      });
      return Promise.resolve();
    }
    if (current?.kind === "plug") {
      this.set(command.deviceId, { kind: "plug", on: command.action === "turn_on" });
      return Promise.resolve();
    }
    if (current?.kind === "lock") {
      this.set(command.deviceId, { kind: "lock", locked: command.action === "turn_on" });
      return Promise.resolve();
    }
    if (current?.kind === "speaker") {
      this.set(command.deviceId, { ...current, playing: command.action === "turn_on" });
      return Promise.resolve();
    }
    if (current?.kind === "valve") {
      this.set(command.deviceId, { kind: "valve", open: command.action === "turn_on" });
      return Promise.resolve();
    }
    if (current?.kind === "fan") {
      const on = command.action === "turn_on";
      this.set(command.deviceId, { kind: "fan", on });
      this.#dry(command.deviceId, on);
      return Promise.resolve();
    }
    if (current?.kind !== "light") {
      return Promise.reject(new Error(`Device ${command.deviceId} cannot be switched`));
    }
    this.set(command.deviceId, { kind: "light", on: command.action === "turn_on" });
    return Promise.resolve();
  }

  /** A running fan dries its room step by step, down to 55 %. */
  #dry(fanId: string, on: boolean): void {
    clearInterval(this.#drying.get(fanId));
    this.#drying.delete(fanId);
    if (!on) return;
    const roomId = this.#house.household.devices.find((d) => d.id === fanId)?.roomId;
    const sensors = this.#house.household.devices.filter(
      (d) => d.roomId === roomId && d.kind === "humidity",
    );
    const timer = setInterval(() => {
      let done = true;
      for (const sensor of sensors) {
        const state = this.#states.get(sensor.id);
        if (state?.kind !== "humidity" || state.percent <= DRY) continue;
        done = false;
        this.set(sensor.id, { kind: "humidity", percent: Math.max(DRY, state.percent - 2) });
      }
      if (done) {
        clearInterval(timer);
        this.#drying.delete(fanId);
      }
    }, this.#dryStepMs);
    this.#drying.set(fanId, timer);
  }

  /** Stops all moving shutters, e.g. when the demo is closed. */
  dispose(): void {
    for (const timer of this.#moving.values()) clearInterval(timer);
    this.#moving.clear();
    for (const timer of this.#drying.values()) clearInterval(timer);
    this.#drying.clear();
  }

  /** Moves a shutter step by step, like a real one, and reports every step. */
  #move(deviceId: string, from: number, to: number): void {
    const target = Math.min(100, Math.max(0, Math.round(to)));
    clearInterval(this.#moving.get(deviceId));
    this.#moving.delete(deviceId);
    if (this.#shutterStepMs <= 0 || target === from) {
      this.set(deviceId, { kind: "cover", position: target });
      return;
    }
    const moving = target > from ? "opening" : "closing";
    let position = from;
    this.set(deviceId, { kind: "cover", position, moving });
    const timer = setInterval(() => {
      position =
        moving === "opening"
          ? Math.min(target, position + SHUTTER_STEP)
          : Math.max(target, position - SHUTTER_STEP);
      if (position === target) {
        clearInterval(timer);
        this.#moving.delete(deviceId);
        this.set(deviceId, { kind: "cover", position });
      } else {
        this.set(deviceId, { kind: "cover", position, moving });
      }
    }, this.#shutterStepMs);
    this.#moving.set(deviceId, timer);
  }
}
export {
  DEMO_DAY,
  DEMO_MOMENTS,
  playDemoDay,
  startDemo,
  type DemoEvent,
  type ScenarioOptions,
} from "./scenario.ts";
