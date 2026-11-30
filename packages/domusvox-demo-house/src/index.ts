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
 * so the status line has something to say.
 */
export function initialDemoStates(house: House): Map<string, DeviceState> {
  const states = new Map<string, DeviceState>();
  const lightsOn = new Set(["living-room-light", "hallway-light"]);
  const open = new Set(["kitchen-window"]);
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
        states.set(device.id, { kind: "contact", open: open.has(device.id) });
        break;
      case "temperature":
        states.set(device.id, { kind: "temperature", celsius: temperatures[device.id] ?? 20 });
        break;
    }
  }
  return states;
}

/** A simulated smart home system that keeps all states in memory. */
export class DemoIntegration implements Integration {
  readonly id = "demo";
  #states: Map<string, DeviceState>;
  readonly #listeners = new Set<StatesListener>();

  constructor(house: House, states: Map<string, DeviceState> = initialDemoStates(house)) {
    this.#states = new Map(states);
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
    if (!current || current.kind !== "light") {
      return Promise.reject(new Error(`Device ${command.deviceId} cannot be switched`));
    }
    this.set(command.deviceId, { kind: "light", on: command.action === "turn_on" });
    return Promise.resolve();
  }
}
