import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { exportEntries, isOwnHaEntity, type DeviceState, type House } from "@domusvox/core";
import {
  discoveryConfig,
  messagesFor,
  removalsFor,
  stateTopic,
  statePayload,
  type MqttNaming,
} from "./discovery.ts";

const house = JSON.parse(
  JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
) as House;
const states = new Map<string, DeviceState>([
  ["kitchen-window", { kind: "contact", open: true, tilted: true }],
]);
const entries = exportEntries({ house, states, today: "2026-12-07" });
const naming: MqttNaming = {
  base: "domusvox",
  discoveryPrefix: "homeassistant",
  language: "de",
  homeId: "demo",
  homeName: "Musterhaus",
  version: "0.4.0",
};
const entry = (key: string) => {
  const found = entries.find((e) => e.key === key);
  if (!found) throw new Error(key);
  return found;
};
const rooms = new Map([["kitchen", "Küche"]]);

describe("results over MQTT (#536)", () => {
  it("puts each value under the base topic, by home and key", () => {
    expect(stateTopic(naming, "room.kitchen.open")).toBe("domusvox/demo/room/kitchen/open");
    expect(stateTopic({ ...naming, homeId: "a/b#" }, "house.status")).toBe(
      "domusvox/a_b_/house/status",
    );
  });

  it("sends values as Home Assistant reads them", () => {
    expect(statePayload(entry("house.something_open"))).toBe("ON");
    expect(statePayload(entry("house.open_windows"))).toBe("1");
    expect(statePayload(entry("house.status"))).toBe("attention");
  });

  it("describes a value for Home Assistant's discovery, in German", () => {
    const config = discoveryConfig(entry("house.status"), naming);
    expect(config).toMatchObject({
      name: "Status",
      unique_id: "domusvox-demo-house.status",
      state_topic: "domusvox/demo/house/status",
      availability_topic: "domusvox/status",
      device_class: "enum",
      options: ["ok", "attention"],
      device: { identifiers: ["domusvox_demo"], name: "Musterhaus", model: "Haus" },
      origin: { name: "DomusVox", sw_version: "0.4.0" },
    });
    // Our own entities are never read back in (#535).
    expect(isOwnHaEntity({ platform: "mqtt", unique_id: config.unique_id as string })).toBe(true);
  });

  it("puts room values on a device in the room's area", () => {
    const config = discoveryConfig(entry("room.kitchen.open"), naming, rooms);
    expect(config).toMatchObject({
      name: "Offen",
      state_class: "measurement",
      device: { name: "Küche", suggested_area: "Küche", via_device: "domusvox_demo" },
    });
    const binary = discoveryConfig(entry("house.something_open"), naming);
    expect(binary).toMatchObject({ device_class: "opening", payload_on: "ON" });
  });

  it("gives each tablet its own device, and airing advice to the room (#537)", () => {
    const withTablet = exportEntries({
      house,
      states,
      today: "2026-12-07",
      tablets: [{ id: "t1", name: "Flur", online: true }],
    });
    const online = withTablet.find((e) => e.key === "tablet.t1.online");
    expect(online && discoveryConfig(online, naming)).toMatchObject({
      name: "Online",
      device_class: "connectivity",
      device: { name: "Flur", model: "Tablet", via_device: "domusvox_demo" },
    });
    const airing = withTablet.find((e) => e.key === "room.bathroom.airing");
    expect(airing && discoveryConfig(airing, naming)).toMatchObject({
      name: "Lüften",
      device_class: "enum",
      options: ["none", "air_now", "fan_running", "fan_helping"],
    });
  });

  it("names maintenance after its entry and gives dates a date class", () => {
    const config = discoveryConfig(entry("maintenance.memory-smoke-alarms.next"), naming);
    expect(config.device_class).toBe("date");
    expect(config.name).toMatch(/: Nächster Termin$/u);
    expect(config).not.toHaveProperty("state_class");
  });

  it("sends config, state and attributes, all retained", () => {
    const messages = messagesFor([entry("house.open_windows")], naming);
    expect(messages.map((m) => m.topic)).toEqual([
      "homeassistant/sensor/domusvox_demo/house_open_windows/config",
      "domusvox/demo/house/open_windows",
      "domusvox/demo/house/open_windows/attributes",
    ]);
    expect(messages.every((m) => m.retain)).toBe(true);
    expect(JSON.parse(messages[2]!.payload)).toEqual({
      basis: "measured",
      devices: ["kitchen-window"],
    });
  });

  it("takes removed values away with empty retained messages", () => {
    const messages = removalsFor([{ key: "room.kitchen.open", type: "number" }], naming);
    expect(messages).toHaveLength(3);
    expect(messages.every((m) => m.payload === "" && m.retain)).toBe(true);
  });
});
