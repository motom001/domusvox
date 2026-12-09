/**
 * zigbee2mqtt as a smart home system of DomusVox (#48, D53): reads the
 * device list and states straight from the MQTT broker zigbee2mqtt talks
 * to, and switches lights, plugs and shutters through it. No Homey or Home
 * Assistant in between, so the hub prefers it when they report the same
 * device (nearness 0).
 *
 * The broker's user and password stay on this server: they go to the broker
 * only, never into a status, a log or an export. A wrong password is not
 * tried again, so the broker does not lock DomusVox out.
 *
 * Set up in the Workbench (address, user, password) or through the environment:
 *   ZIGBEE2MQTT_URL               mqtt://broker:1883 or mqtts://broker:8883
 *                                 (a path sets the base topic: mqtt://broker/zigbee2mqtt)
 *   ZIGBEE2MQTT_USERNAME          optional
 *   ZIGBEE2MQTT_PASSWORD[_FILE]   optional
 *   ZIGBEE2MQTT_BASE_TOPIC        default "zigbee2mqtt"
 */
import { readFileSync } from "node:fs";
import type { Command } from "@domusvox/core";
import type { Source, SourceStatus } from "@domusvox/hub/server";
import type { SourceKind } from "@domusvox/hub/settings";
import { MqttClient, type MqttIncoming, type MqttState } from "./client.ts";
import {
  commandFor,
  DEFAULT_BASE_TOPIC,
  entitiesOfAll,
  parseOnline,
  parseState,
  readRequestFor,
  sourceDeviceOf,
  type Z2mDevice,
  type Z2mEntity,
} from "./zigbee2mqtt.ts";

export interface Zigbee2MqttConfig {
  /** mqtt://host:1883 or mqtts://host:8883, without user, password or path. */
  readonly url: string;
  readonly username?: string | undefined;
  readonly password?: string | undefined;
  /** zigbee2mqtt's base_topic. */
  readonly base: string;
}

/** The client the bridge talks through: MqttClient, or a fake in tests. */
export interface MqttSubscriber {
  readonly state: MqttState;
  onState(listener: (state: MqttState) => void): () => void;
  onMessage(receiver: (message: MqttIncoming) => void): () => void;
  subscribe(filters: readonly string[]): void;
  publish(topic: string, payload: string, retain?: boolean): boolean;
  start(): void;
  stop(): void;
}

/** Up to eight topic levels of letters, digits, dashes and underscores; no wildcards. */
function isTopic(text: string): boolean {
  const levels = text.split("/");
  return levels.length <= 8 && levels.every((level) => /^[\w-]+$/u.test(level));
}

/**
 * A broker address as people write it ("broker.local", "192.168.1.5:1883",
 * "mqtts://broker:8883/zigbee2mqtt") as URL and base topic. A user or password
 * written into the address is dropped: the address is shown in the Workbench.
 */
export function brokerOf(address: string): { url: string; base: string } {
  const trimmed = address.trim();
  const url = new URL(/^mqtts?:\/\//iu.test(trimmed) ? trimmed : `mqtt://${trimmed}`);
  if (!url.hostname) throw new Error("address");
  const path = decodeURIComponent(url.pathname).replace(/^\/+|\/+$/gu, "");
  const port = url.port ? `:${url.port}` : "";
  return {
    url: `${url.protocol.toLowerCase()}//${url.hostname}${port}`,
    base: path && isTopic(path) ? path : DEFAULT_BASE_TOPIC,
  };
}

/** The settings from the environment; undefined without ZIGBEE2MQTT_URL. Throws if the password file cannot be read. */
export function zigbee2MqttConfigFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Zigbee2MqttConfig | undefined {
  const address = env.ZIGBEE2MQTT_URL?.trim();
  if (!address) return undefined;
  const file = env.ZIGBEE2MQTT_PASSWORD_FILE?.trim();
  // The file is the person's own choice, like MQTT_PASSWORD_FILE.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const password = file ? readFileSync(file, "utf8").trim() : env.ZIGBEE2MQTT_PASSWORD;
  const broker = brokerOf(address);
  const base = env.ZIGBEE2MQTT_BASE_TOPIC?.trim();
  return {
    url: broker.url,
    username: nonEmpty(env.ZIGBEE2MQTT_USERNAME?.trim()),
    password: nonEmpty(password),
    base: base && isTopic(base) ? base : broker.base,
  };
}

function nonEmpty(text: string | undefined): string | undefined {
  return text === undefined || text === "" ? undefined : text;
}

/** zigbee2mqtt as a system that can be added in the Workbench (D53): broker address, user and password. */
export function zigbee2MqttSourceKind(): SourceKind {
  return {
    id: "zigbee2mqtt",
    name: "zigbee2mqtt",
    fields: ["address", "username", "password"],
    secret: ["password"],
    create: (values) => {
      const broker = brokerOf(values.address ?? "");
      return new Zigbee2MqttBridge({
        ...broker,
        username: values.username,
        password: values.password,
      });
    },
  };
}

export class Zigbee2MqttBridge implements Source {
  readonly id = "zigbee2mqtt";
  readonly name = "zigbee2mqtt";
  readonly nearness = 0;
  readonly #link: MqttSubscriber;
  readonly #base: string;
  readonly #listeners = new Set<(status: SourceStatus) => void>();
  #entities = new Map<string, Z2mEntity>();
  /** Friendly name → IEEE address, to tell a device's topic from the rest. */
  #names = new Map<string, string>();
  /** Last state message per device, by IEEE address. */
  readonly #states = new Map<string, Readonly<Record<string, unknown>>>();
  /** Availability per device, by IEEE address, if zigbee2mqtt reports it. */
  readonly #online = new Map<string, boolean>();
  /** Whether zigbee2mqtt itself runs; undefined until it said. */
  #bridgeOnline: boolean | undefined;
  #current: SourceStatus = { connected: false, devices: [] };
  #fingerprint = "";
  #off: (() => void)[] = [];

  constructor(config: Zigbee2MqttConfig, link?: MqttSubscriber) {
    this.#base = config.base;
    this.#link =
      link ??
      new MqttClient({
        url: config.url,
        username: config.username,
        password: config.password,
        clientId: `domusvox-z2m-${Math.random().toString(36).slice(2, 10)}`,
      });
  }

  status(): SourceStatus {
    return this.#current;
  }

  subscribe(listener: (status: SourceStatus) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  start(): void {
    this.#off = [
      this.#link.onState(() => {
        this.#update();
      }),
      this.#link.onMessage((message) => {
        this.receive(message.topic, message.payload.toString("utf8"));
      }),
    ];
    // Everything below the base topic: friendly names may hold slashes, so "+" would miss some.
    this.#link.subscribe([`${this.#base}/#`]);
    this.#link.start();
  }

  stop(): void {
    for (const off of this.#off) off();
    this.#off = [];
    this.#link.stop();
  }

  /** Sends a command to zigbee2mqtt; the result arrives as the device's next state. */
  execute(command: Command): Promise<void> {
    const entity = this.#entities.get(command.deviceId);
    const message = entity && commandFor(entity, command, this.#base);
    if (!message) return Promise.reject(new Error("This device cannot do that."));
    if (!this.#current.connected || !this.#link.publish(message.topic, message.payload, false)) {
      return Promise.reject(new Error("zigbee2mqtt is not connected."));
    }
    return Promise.resolve();
  }

  /** One message from the broker (public for tests). */
  receive(topic: string, payload: string): void {
    if (!topic.startsWith(`${this.#base}/`)) return;
    const rest = topic.slice(this.#base.length + 1);
    if (rest === "bridge/state") {
      this.#bridgeOnline = parseOnline(payload);
      this.#update();
      return;
    }
    if (rest === "bridge/devices") {
      this.#setDevices(payload);
      return;
    }
    if (rest.startsWith("bridge/")) return;
    const own = this.#names.get(rest);
    if (own) {
      const state = parseState(payload);
      if (!state) return;
      this.#states.set(own, { ...this.#states.get(own), ...state });
      this.#update();
      return;
    }
    if (rest.endsWith("/availability")) {
      const ieee = this.#names.get(rest.slice(0, -"/availability".length));
      const online = parseOnline(payload);
      if (!ieee || online === undefined) return;
      this.#online.set(ieee, online);
      this.#update();
    }
    // Anything else (…/set, …/get, groups) is not for DomusVox.
  }

  #setDevices(payload: string): void {
    let devices: unknown;
    try {
      devices = JSON.parse(payload);
    } catch {
      return;
    }
    if (!Array.isArray(devices)) return;
    const valid = devices.filter(
      (d): d is Z2mDevice =>
        !!d &&
        typeof (d as Z2mDevice).ieee_address === "string" &&
        typeof (d as Z2mDevice).friendly_name === "string",
    );
    const before = new Set(this.#entities.keys());
    this.#entities = entitiesOfAll(valid);
    this.#names = new Map(valid.map((d) => [d.friendly_name, d.ieee_address.toLowerCase()]));
    // New things whose state DomusVox does not know yet: ask the devices that can answer.
    const unknown = [...this.#entities.values()].filter(
      (e) => !before.has(e.id) || !this.#states.has(e.ieee),
    );
    for (const message of readRequestFor(unknown, this.#base)) {
      this.#link.publish(message.topic, message.payload, false);
    }
    this.#update();
  }

  #update(): void {
    const link = this.#link.state;
    const running = link.connected && this.#bridgeOnline !== false;
    const devices = [...this.#entities.values()]
      .map((entity) =>
        sourceDeviceOf(
          entity,
          this.#states.get(entity.ieee),
          running && this.#online.get(entity.ieee) !== false,
        ),
      )
      .sort((a, b) => a.id.localeCompare(b.id));
    const problem = running
      ? undefined
      : !link.connected && (link.problem === "user or password" || link.problem === "not allowed")
        ? ("unauthorized" as const)
        : ("unreachable" as const);
    this.#publish({ connected: running, ...(problem ? { problem } : {}), devices });
  }

  #publish(status: SourceStatus): void {
    this.#current = status;
    const fingerprint = JSON.stringify(status);
    if (fingerprint === this.#fingerprint) return;
    this.#fingerprint = fingerprint;
    for (const listener of this.#listeners) listener(status);
  }
}
