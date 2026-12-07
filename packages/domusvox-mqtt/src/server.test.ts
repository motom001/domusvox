import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import type { DeviceState, House } from "@domusvox/core";
import type { MqttState } from "./client.ts";
import { mqttConfigFromEnv, MqttPublisher, type MqttLink } from "./server.ts";

const house = JSON.parse(
  JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
) as House;

class FakeLink implements MqttLink {
  state: MqttState = { connected: false };
  readonly sent: { topic: string; payload: string }[] = [];
  #listener: ((state: MqttState) => void) | undefined;
  onState(listener: (state: MqttState) => void) {
    this.#listener = listener;
    return () => undefined;
  }
  publish(topic: string, payload: string) {
    if (!this.state.connected) return false;
    this.sent.push({ topic, payload });
    return true;
  }
  start() {
    this.state = { connected: true };
    this.#listener?.(this.state);
  }
  stop() {
    this.state = { connected: false };
  }
}

describe("the MQTT publisher (#536)", () => {
  it("reads its settings from the environment", () => {
    expect(mqttConfigFromEnv({})).toBeUndefined();
    expect(mqttConfigFromEnv({ MQTT_URL: "nas:1883", MQTT_LANGUAGE: "DE" })).toEqual({
      url: "mqtt://nas:1883",
      username: undefined,
      password: undefined,
      base: "domusvox",
      discoveryPrefix: "homeassistant",
      language: "de",
    });
    expect(
      mqttConfigFromEnv({ MQTT_URL: "mqtts://b", MQTT_BASE_TOPIC: "a/#", MQTT_USERNAME: "dv" }),
    ).toMatchObject({ url: "mqtts://b", base: "domusvox", username: "dv" });
  });

  it("sends everything on connect, then only what changed", async () => {
    const states = new Map<string, DeviceState>();
    const link = new FakeLink();
    const publisher = new MqttPublisher(
      { url: "mqtt://b", base: "domusvox", discoveryPrefix: "homeassistant", language: "en" },
      {
        homes: () => Promise.resolve([{ id: "demo", name: "Demo" }]),
        house: () => Promise.resolve(house),
        states: () => states,
        subscribe: () => () => undefined,
        today: () => "2026-12-07",
      },
      "0.4.0",
      link,
    );
    publisher.start();
    await publisher.publishNow();
    expect(link.sent[0]).toEqual({ topic: "domusvox/status", payload: "online" });
    expect(link.sent.some((m) => m.topic.endsWith("/house_status/config"))).toBe(true);
    // No device value of its own ever goes out.
    expect(link.sent.some((m) => m.topic.includes("temperature"))).toBe(false);

    link.sent.length = 0;
    states.set("kitchen-light", { kind: "light", on: true });
    await publisher.publishNow();
    const topics = link.sent.map((m) => m.topic);
    expect(topics).toContain("domusvox/demo/room/kitchen/lights_on");
    expect(topics.some((t) => t.endsWith("/config"))).toBe(false);
    publisher.stop();
  });
});
