import { describe, expect, it } from "vitest";
import type { MqttIncoming, MqttState } from "./client.ts";
import devicesJson from "./fixtures/zigbee2mqtt/bridge-devices.json" with { type: "json" };
import messagesJson from "./fixtures/zigbee2mqtt/messages.json" with { type: "json" };
import {
  commandFor,
  entitiesOf,
  entitiesOfAll,
  ieeeOf,
  nameAndZones,
  parseOnline,
  readRequestFor,
  batteryOf,
  stateOf,
  type Z2mDevice,
} from "./zigbee2mqtt.ts";
import {
  brokerOf,
  Zigbee2MqttBridge,
  zigbee2MqttConfigFromEnv,
  zigbee2MqttSourceKind,
  type MqttSubscriber,
} from "./zigbee2mqtt-bridge.ts";

const devices = devicesJson as unknown as Z2mDevice[];
const messages = messagesJson as { topic: string; payload: string }[];
const BASE = "zigbee2mqtt";

class FakeBroker implements MqttSubscriber {
  state: MqttState = { connected: false };
  readonly sent: { topic: string; payload: string; retain: boolean | undefined }[] = [];
  readonly filters: string[] = [];
  #state: ((state: MqttState) => void) | undefined;
  #message: ((message: MqttIncoming) => void) | undefined;
  onState(listener: (state: MqttState) => void) {
    this.#state = listener;
    return () => undefined;
  }
  onMessage(receiver: (message: MqttIncoming) => void) {
    this.#message = receiver;
    return () => undefined;
  }
  subscribe(filters: readonly string[]) {
    this.filters.push(...filters);
  }
  publish(topic: string, payload: string, retain?: boolean) {
    if (!this.state.connected) return false;
    this.sent.push({ topic, payload, retain });
    return true;
  }
  start() {
    this.set({ connected: true });
  }
  stop() {
    this.set({ connected: false });
  }
  set(state: MqttState) {
    this.state = state;
    this.#state?.(state);
  }
  deliver(topic: string, payload: string) {
    this.#message?.({ topic, payload: Buffer.from(payload), retained: false });
  }
}

function running() {
  const broker = new FakeBroker();
  const bridge = new Zigbee2MqttBridge({ url: "mqtt://broker", base: BASE }, broker);
  bridge.start();
  broker.deliver(`${BASE}/bridge/devices`, JSON.stringify(devices));
  for (const m of messages) broker.deliver(m.topic, m.payload);
  return { broker, bridge };
}

describe("zigbee2mqtt devices (#48)", () => {
  it("shows what DomusVox knows, one thing per property, and leaves out the rest", () => {
    const all = [...entitiesOfAll(devices).values()];
    expect(all.map((e) => [e.id, e.kind])).toEqual([
      ["zigbee2mqtt-0x00124b00000000a1-state", "light"],
      ["zigbee2mqtt-0x00124b00000000a2-state-l1", "plug"],
      ["zigbee2mqtt-0x00124b00000000a2-state-l2", "plug"],
      ["zigbee2mqtt-0x00124b00000000a3-state", "plug"],
      ["zigbee2mqtt-0x00124b00000000a4-position", "shutter"],
      ["zigbee2mqtt-0x00124b00000000a5-contact", "window"],
      ["zigbee2mqtt-0x00124b00000000a6-temperature", "temperature"],
      ["zigbee2mqtt-0x00124b00000000a6-humidity", "humidity"],
      ["zigbee2mqtt-0x00124b00000000a7-water-leak", "alarm"],
      ["zigbee2mqtt-0x00124b00000000a8-local-temperature", "thermostat"],
    ]);
  });

  it("leaves out the coordinator and disabled devices", () => {
    const light = devices[1]!;
    expect(entitiesOf(devices[0]!)).toEqual([]);
    expect(entitiesOf({ ...light, disabled: true })).toEqual([]);
    expect(entitiesOf({ ...light, ieee_address: "not an address" })).toEqual([]);
  });

  it("takes places from the friendly name, innermost first", () => {
    expect(nameAndZones("Ground floor/Kitchen/Ceiling light")).toEqual({
      name: "Ceiling light",
      zones: ["Kitchen", "Ground floor"],
    });
    expect(nameAndZones("Washing machine plug")).toEqual({
      name: "Washing machine plug",
      zones: [],
    });
  });

  it("reads IEEE addresses as zigbee2mqtt and ZHA write them", () => {
    expect(ieeeOf("0x00124B00000000A1")).toBe("0x00124b00000000a1");
    expect(ieeeOf("00:12:4b:00:00:00:00:a1")).toBe("0x00124b00000000a1"); // pii-check: ignore (synthetic)
    expect(ieeeOf("0x123")).toBeUndefined();
  });

  it("understands bridge and device availability in both forms", () => {
    expect(parseOnline('{"state":"online"}')).toBe(true);
    expect(parseOnline("offline")).toBe(false);
    expect(parseOnline("maybe")).toBeUndefined();
  });

  it("says unavailable until a state came", () => {
    const light = entitiesOf(devices[1]!)[0]!;
    expect(stateOf(light, undefined)).toEqual({ kind: "unavailable" });
    expect(stateOf(light, { state: "ON" }, false)).toEqual({ kind: "unavailable" });
  });
});

describe("the recorded messages (#48)", () => {
  it("become DomusVox states", () => {
    const { bridge } = running();
    const status = bridge.status();
    expect(status.connected).toBe(true);
    const byId = new Map(status.devices.map((d) => [d.id, d]));
    expect(byId.get("zigbee2mqtt-0x00124b00000000a1-state")).toEqual({
      id: "zigbee2mqtt-0x00124b00000000a1-state",
      name: "Ceiling light",
      kind: "light",
      zones: ["Kitchen", "Ground floor"],
      state: { kind: "light", on: true },
      hardware: "zigbee:0x00124b00000000a1",
    });
    const state = (id: string) => byId.get(`zigbee2mqtt-0x00124b00000000${id}`)?.state;
    expect(state("a2-state-l1")).toEqual({ kind: "plug", on: false });
    expect(state("a2-state-l2")).toEqual({ kind: "plug", on: true });
    expect(byId.get("zigbee2mqtt-0x00124b00000000a2-state-l2")?.name).toBe("Wall switch L2");
    expect(state("a3-state")).toEqual({ kind: "plug", on: true, watts: 412.5 });
    // The shutter went offline after its state came.
    expect(state("a4-position")).toEqual({ kind: "unavailable" });
    expect(state("a5-contact")).toEqual({ kind: "contact", open: true, battery: { percent: 90 } });
    expect(state("a6-temperature")).toEqual({ kind: "temperature", celsius: 21.3 });
    expect(state("a6-humidity")).toEqual({ kind: "humidity", percent: 61 });
    expect(state("a7-water-leak")).toEqual({
      kind: "alarm",
      alarm: false,
      what: "water",
      lowBattery: true,
      battery: { low: true },
    });
    expect(state("a8-local-temperature")).toEqual({
      kind: "thermostat",
      celsius: 19.5,
      target: 21,
      demand: 40,
    });
  });

  it("subscribes below the base topic and asks powered devices for their state", () => {
    const { broker } = running();
    expect(broker.filters).toEqual(["zigbee2mqtt/#"]);
    const asked = broker.sent.filter((m) => m.topic.endsWith("/get"));
    expect(asked.map((m) => [m.topic, JSON.parse(m.payload) as unknown])).toEqual([
      ["zigbee2mqtt/Ground floor/Kitchen/Ceiling light/get", { state: "" }],
      ["zigbee2mqtt/Hallway/Wall switch/get", { state_l1: "", state_l2: "" }],
      ["zigbee2mqtt/Washing machine plug/get", { state: "" }],
      ["zigbee2mqtt/Ground floor/Living room/Shutter/get", { position: "" }],
      [
        "zigbee2mqtt/Upper floor/Bathroom/Radiator/get",
        { local_temperature: "", occupied_heating_setpoint: "" },
      ],
    ]);
    expect(readRequestFor([], BASE)).toEqual([]);
  });

  it("greys everything out when zigbee2mqtt or the broker is gone", () => {
    const { broker, bridge } = running();
    broker.deliver(`${BASE}/bridge/state`, "offline");
    expect(bridge.status().connected).toBe(false);
    expect(bridge.status().problem).toBe("unreachable");
    expect(bridge.status().devices.every((d) => d.state.kind === "unavailable")).toBe(true);
    broker.deliver(`${BASE}/bridge/state`, '{"state":"online"}');
    expect(bridge.status().connected).toBe(true);
    broker.set({ connected: false, problem: "user or password" });
    expect(bridge.status().problem).toBe("unauthorized");
  });
});

describe("switching through zigbee2mqtt (#48)", () => {
  it("switches lights and channels", async () => {
    const { broker, bridge } = running();
    await bridge.execute({ deviceId: "zigbee2mqtt-0x00124b00000000a1-state", action: "turn_off" });
    await bridge.execute({
      deviceId: "zigbee2mqtt-0x00124b00000000a2-state-l2",
      action: "turn_on",
    });
    expect(broker.sent.slice(-2)).toEqual([
      {
        topic: "zigbee2mqtt/Ground floor/Kitchen/Ceiling light/set",
        payload: '{"state":"OFF"}',
        retain: false,
      },
      { topic: "zigbee2mqtt/Hallway/Wall switch/set", payload: '{"state_l2":"ON"}', retain: false },
    ]);
  });

  it("moves shutters to a position, also those that only open and close", () => {
    const [shutter] = entitiesOf(devices[4]!);
    expect(
      commandFor(shutter!, { deviceId: shutter!.id, action: "set_position", position: 140 }, BASE),
    ).toEqual({
      topic: "zigbee2mqtt/Ground floor/Living room/Shutter/set",
      payload: '{"position":100}',
    });
    const simple = { ...shutter!, property: "state" };
    delete (simple as { position?: string }).position;
    expect(
      commandFor(simple, { deviceId: shutter!.id, action: "set_position", position: 20 }, BASE)
        ?.payload,
    ).toBe('{"state":"CLOSE"}');
  });

  it("sets a thermostat's temperature", () => {
    const [trv] = entitiesOf(devices[8]!);
    expect(
      commandFor(trv!, { deviceId: trv!.id, action: "set_temperature", celsius: 20.5 }, BASE)
        ?.payload,
    ).toBe('{"occupied_heating_setpoint":20.5}');
  });

  it("refuses what a thing cannot do, and while not connected", async () => {
    const { broker, bridge } = running();
    await expect(
      bridge.execute({ deviceId: "zigbee2mqtt-0x00124b00000000a5-contact", action: "turn_on" }),
    ).rejects.toThrow("cannot");
    await expect(
      bridge.execute({ deviceId: "zigbee2mqtt-unknown", action: "turn_on" }),
    ).rejects.toThrow();
    broker.set({ connected: false });
    await expect(
      bridge.execute({ deviceId: "zigbee2mqtt-0x00124b00000000a1-state", action: "turn_on" }),
    ).rejects.toThrow("not connected");
  });
});

describe("the broker's address and password (#48)", () => {
  it("reads the address as people write it and drops a password in it", () => {
    expect(brokerOf("192.168.1.40")).toEqual({ url: "mqtt://192.168.1.40", base: "zigbee2mqtt" });
    const withPassword = "mqtts://user:secret@broker.local:8883/z2m-house"; // pii-check: ignore (synthetic)
    expect(brokerOf(withPassword)).toEqual({
      url: "mqtts://broker.local:8883",
      base: "z2m-house",
    });
  });

  it("reads the environment", () => {
    expect(zigbee2MqttConfigFromEnv({})).toBeUndefined();
    expect(
      zigbee2MqttConfigFromEnv({
        ZIGBEE2MQTT_URL: "broker.local:1883",
        ZIGBEE2MQTT_USERNAME: "domusvox",
        ZIGBEE2MQTT_PASSWORD: "secret",
        ZIGBEE2MQTT_BASE_TOPIC: "zigbee",
      }),
    ).toEqual({
      url: "mqtt://broker.local:1883",
      username: "domusvox",
      password: "secret",
      base: "zigbee",
    });
  });

  it("keeps the password on the server: it is a secret field and never in the status", () => {
    const kind = zigbee2MqttSourceKind();
    expect(kind.secret).toEqual(["password"]);
    const source = kind.create({
      address: "broker.local",
      username: "domusvox",
      password: "secret",
    });
    expect(JSON.stringify(source.status())).not.toContain("secret");
    const { bridge } = running();
    expect(JSON.stringify(bridge.status())).not.toContain("secret");
  });
});

describe("batteries of Zigbee devices (#735)", () => {
  it("reads battery and battery_low from the state message", () => {
    expect(batteryOf({ battery: 90, contact: false })).toEqual({ percent: 90 });
    expect(batteryOf({ battery_low: true, water_leak: false })).toEqual({ low: true });
    expect(batteryOf({ contact: false })).toBeUndefined();
    expect(batteryOf(undefined)).toBeUndefined();
  });
});
