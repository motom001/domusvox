/**
 * The MQTT publisher in the DomusVox server (#536, epic #540): sends what
 * DomusVox works out to a broker, with Home Assistant discovery. Only
 * DomusVox's own results, never a raw device value (exportEntries).
 *
 * Set up through the environment (the password stays on this server):
 *   MQTT_URL                mqtt://broker:1883 or mqtts://broker:8883
 *   MQTT_USERNAME           optional
 *   MQTT_PASSWORD[_FILE]    optional
 *   MQTT_BASE_TOPIC         default "domusvox"
 *   MQTT_DISCOVERY_PREFIX   default "homeassistant"
 *   MQTT_LANGUAGE           "en" (default) or "de": names in Home Assistant
 *
 * The whole house goes out, for the owner's own broker. Flats (#499) get
 * branches of their own once the Workbench offers them (#534).
 */
import { readFileSync } from "node:fs";
import {
  changedEntries,
  dayOf,
  exportEntries,
  removedKeys,
  type DeviceStates,
  type ExportEntry,
  type ExportGroup,
  type House,
} from "@domusvox/core";
import { MqttClient, type MqttState } from "./client.ts";
import {
  availabilityTopic,
  messagesFor,
  nameIn,
  removalsFor,
  type MqttLanguage,
  type MqttMessage,
  type MqttNaming,
} from "./discovery.ts";

export interface MqttConfig {
  readonly url: string;
  readonly username?: string | undefined;
  readonly password?: string | undefined;
  readonly base: string;
  readonly discoveryPrefix: string;
  readonly language: MqttLanguage;
}

/** Up to eight topic levels of letters, digits, dashes and underscores; no wildcards. */
function isTopic(text: string): boolean {
  const levels = text.split("/");
  return levels.length <= 8 && levels.every((level) => /^[\w-]+$/u.test(level));
}

/** The settings from the environment; undefined without MQTT_URL. Throws if the password file cannot be read. */
export function mqttConfigFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): MqttConfig | undefined {
  const url = env.MQTT_URL?.trim();
  if (!url) return undefined;
  const file = env.MQTT_PASSWORD_FILE?.trim();
  // The file is the person's own choice, like HOMEY_API_KEY_FILE.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const password = file ? readFileSync(file, "utf8").trim() : env.MQTT_PASSWORD;
  const base = env.MQTT_BASE_TOPIC?.trim() ?? "";
  const prefix = env.MQTT_DISCOVERY_PREFIX?.trim() ?? "";
  return {
    url: /^mqtts?:\/\//u.test(url) ? url : `mqtt://${url}`,
    username: nonEmpty(env.MQTT_USERNAME?.trim()),
    password: nonEmpty(password),
    base: isTopic(base) ? base : "domusvox",
    discoveryPrefix: isTopic(prefix) ? prefix : "homeassistant",
    language: env.MQTT_LANGUAGE?.trim().toLowerCase() === "de" ? "de" : "en",
  };
}

function nonEmpty(text: string | undefined): string | undefined {
  return text === undefined || text === "" ? undefined : text;
}

export interface MqttSources {
  homes(): Promise<readonly { readonly id: string; readonly name: string }[]>;
  house(homeId: string): Promise<House | undefined>;
  states(): DeviceStates;
  subscribe(listener: () => void): () => void;
  groups?(homeId: string): readonly ExportGroup[];
  today?(): string;
}

/** The client the publisher talks through; MqttClient, or a fake in tests. */
export interface MqttLink {
  readonly state: MqttState;
  onState(listener: (state: MqttState) => void): () => void;
  publish(topic: string, payload: string, retain?: boolean): boolean;
  start(): void;
  stop(): void;
}

/** How often it looks again without a device change: a new house version, a new day. */
export const RECHECK_MS = 30_000;
/** Device changes come in bursts; one look after the last of them. */
export const SETTLE_MS = 500;

export class MqttPublisher {
  readonly #link: MqttLink;
  readonly #last = new Map<string, readonly ExportEntry[]>();
  #unsubscribe: (() => void) | undefined;
  #recheck: ReturnType<typeof setInterval> | undefined;
  #settle: ReturnType<typeof setTimeout> | undefined;
  #running: Promise<void> = Promise.resolve();

  constructor(
    private readonly config: MqttConfig,
    private readonly sources: MqttSources,
    private readonly version?: string,
    link?: MqttLink,
  ) {
    this.#link =
      link ??
      new MqttClient({
        url: config.url,
        username: config.username,
        password: config.password,
        clientId: `domusvox-${Math.random().toString(36).slice(2, 10)}`,
        will: { topic: `${config.base}/status`, payload: "offline", retain: true },
      });
  }

  get state(): MqttState {
    return this.#link.state;
  }

  start(): void {
    this.#link.onState((state) => {
      // A new connection: the broker may have lost everything, so all of it again.
      if (state.connected) this.#queue(true);
    });
    this.#unsubscribe = this.sources.subscribe(() => {
      clearTimeout(this.#settle);
      this.#settle = setTimeout(() => {
        this.#queue(false);
      }, SETTLE_MS);
    });
    this.#recheck = setInterval(() => {
      this.#queue(false);
    }, RECHECK_MS);
    this.#link.start();
  }

  stop(): void {
    this.#unsubscribe?.();
    clearInterval(this.#recheck);
    clearTimeout(this.#settle);
    this.#link.publish(`${this.config.base}/status`, "offline", true);
    this.#link.stop();
  }

  /** Publishes once more, one run after the other; resolves when done (for tests). */
  publishNow(all = false): Promise<void> {
    this.#queue(all);
    return this.#running;
  }

  #queue(all: boolean): void {
    this.#running = this.#running.then(() => this.#publish(all)).catch(() => undefined);
  }

  async #publish(all: boolean): Promise<void> {
    if (!this.#link.state.connected) return;
    const messages: MqttMessage[] = [];
    if (all) this.#last.clear();
    for (const home of await this.sources.homes()) {
      const house = await this.sources.house(home.id);
      const naming: MqttNaming = {
        base: this.config.base,
        discoveryPrefix: this.config.discoveryPrefix,
        language: this.config.language,
        homeId: home.id,
        homeName: home.name,
        version: this.version,
      };
      const rooms = new Map(
        (house?.apartment.rooms ?? []).map((r) => [r.id, nameIn(r.name, this.config.language)]),
      );
      const now = house
        ? exportEntries({
            house,
            states: this.sources.states(),
            today: this.sources.today?.() ?? dayOf(new Date()),
            ...(this.sources.groups && { groups: this.sources.groups(home.id) }),
          })
        : [];
      const before = this.#last.get(home.id);
      if (!before) {
        messages.push(...messagesFor(now, naming, rooms));
      } else {
        const known = new Set(before.map((e) => e.key));
        const changed = changedEntries(before, now);
        messages.push(
          ...messagesFor(
            changed.filter((e) => !known.has(e.key)),
            naming,
            rooms,
          ),
          ...messagesFor(
            changed.filter((e) => known.has(e.key)),
            naming,
            rooms,
            false,
          ),
        );
        const gone = new Set(removedKeys(before, now));
        messages.push(
          ...removalsFor(
            before.filter((e) => gone.has(e.key)),
            naming,
          ),
        );
      }
      this.#last.set(home.id, now);
    }
    if (all) {
      messages.unshift({ topic: availabilityTopic(this.config), payload: "online", retain: true });
    }
    for (const message of messages)
      this.#link.publish(message.topic, message.payload, message.retain);
  }
}
