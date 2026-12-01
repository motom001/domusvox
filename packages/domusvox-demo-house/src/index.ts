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
 * the one in the children's room halfway.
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
}

const SHUTTER_STEP = 10;

/** A simulated smart home system that keeps all states in memory. */
export class DemoIntegration implements Integration {
  readonly id = "demo";
  #states: Map<string, DeviceState>;
  readonly #listeners = new Set<StatesListener>();
  readonly #moving = new Map<string, ReturnType<typeof setInterval>>();
  readonly #shutterStepMs: number;

  constructor(
    house: House,
    states: Map<string, DeviceState> = initialDemoStates(house),
    options: DemoOptions = {},
  ) {
    this.#states = new Map(states);
    this.#shutterStepMs = options.shutterStepMs ?? 300;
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
    if (current?.kind !== "light") {
      return Promise.reject(new Error(`Device ${command.deviceId} cannot be switched`));
    }
    this.set(command.deviceId, { kind: "light", on: command.action === "turn_on" });
    return Promise.resolve();
  }

  /** Stops all moving shutters, e.g. when the demo is closed. */
  dispose(): void {
    for (const timer of this.#moving.values()) clearInterval(timer);
    this.#moving.clear();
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
export { DEMO_DAY, playDemoDay, type DemoEvent, type ScenarioOptions } from "./scenario.ts";
