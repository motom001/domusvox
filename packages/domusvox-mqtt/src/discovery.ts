/**
 * DomusVox's results as MQTT messages (#536): a retained state per value and
 * Home Assistant's discovery config, so Home Assistant makes entities by
 * itself and ioBroker, openHAB or Node-RED read the same topics.
 *
 *   <base>/status                          online | offline (last will)
 *   <base>/<home>/<key as path>            the value
 *   <base>/<home>/<key as path>/attributes extras as JSON
 *   <prefix>/<component>/<node>/<object>/config   Home Assistant discovery
 *
 * Unique ids start with "domusvox-", so DomusVox never reads its own entities
 * back in (#535).
 */
import {
  DOMUSVOX_UNIQUE_ID_PREFIX,
  type ExportEntry,
  type ExportSubject,
  type LocalizedName,
} from "@domusvox/core";

export interface MqttMessage {
  readonly topic: string;
  /** An empty payload removes a retained message. */
  readonly payload: string;
  readonly retain: boolean;
}

export type MqttLanguage = "en" | "de";

export interface MqttNaming {
  /** "domusvox" */
  readonly base: string;
  /** "homeassistant" */
  readonly discoveryPrefix: string;
  readonly language: MqttLanguage;
  readonly homeId: string;
  readonly homeName: string;
  /** The DomusVox version, shown in Home Assistant's device info. */
  readonly version?: string | undefined;
}

/** Names of what is measured, in the languages DomusVox speaks. */
const QUANTITIES: Readonly<Record<string, Readonly<Record<MqttLanguage, string>>>> = {
  status: { en: "Status", de: "Status" },
  something_open: { en: "Something open", de: "Etwas offen" },
  open_windows: { en: "Open windows", de: "Offene Fenster" },
  tilted_windows: { en: "Tilted windows", de: "Gekippte Fenster" },
  open_doors: { en: "Open doors", de: "Offene Türen" },
  open_gates: { en: "Open gates", de: "Offene Tore" },
  lights_on: { en: "Lights on", de: "Lichter an" },
  unavailable: { en: "Unreachable devices", de: "Nicht erreichbare Geräte" },
  open: { en: "Open", de: "Offen" },
  maintenance_due: { en: "Maintenance due", de: "Fällige Wartungen" },
  maintenance_status: { en: "Status", de: "Status" },
  maintenance_next: { en: "Next date", de: "Nächster Termin" },
  voltage_drop: { en: "Voltage drop", de: "Spannungsfall" },
  cable_loss: { en: "Cable loss", de: "Kabelverlust" },
  cable_too_thin: { en: "Cable too thin", de: "Kabel zu dünn" },
  airing: { en: "Airing", de: "Lüften" },
  mould: { en: "Mould risk", de: "Schimmelrisiko" },
  rooms_to_air: { en: "Rooms to air", de: "Räume zum Lüften" },
  mould_risk_rooms: { en: "Rooms with mould risk", de: "Räume mit Schimmelrisiko" },
  online: { en: "Online", de: "Online" },
  battery: { en: "Battery", de: "Akku" },
  start_view: { en: "Start view", de: "Startansicht" },
};

const DEVICE_CLASSES: Readonly<Record<string, string>> = {
  something_open: "opening",
  cable_too_thin: "problem",
  cable_loss: "power",
  online: "connectivity",
  battery: "battery",
};

/** A name in the wanted language, else English, else any. */
export function nameIn(name: LocalizedName, language: MqttLanguage): string {
  if (typeof name === "string") return name;
  return name[language] ?? name.en ?? Object.values(name)[0] ?? "";
}

/** Letters, digits and underscores only, as Home Assistant wants node and object ids. */
const idPart = (text: string) => text.replace(/[^A-Za-z0-9_]+/gu, "_");

/** Topics take no wildcards and no leading or trailing slashes. */
const topicPart = (text: string) => text.replace(/[#+/\s]+/gu, "_");

export function stateTopic(naming: MqttNaming, key: string): string {
  return [naming.base, topicPart(naming.homeId), ...key.split(".").map(topicPart)].join("/");
}

export const availabilityTopic = (naming: Pick<MqttNaming, "base">): string =>
  `${naming.base}/status`;

/** The kind of Home Assistant entity a value becomes. */
export function component(entry: Pick<ExportEntry, "type">): "sensor" | "binary_sensor" {
  return entry.type === "binary" ? "binary_sensor" : "sensor";
}

function configTopic(naming: MqttNaming, entry: Pick<ExportEntry, "key" | "type">): string {
  const node = idPart(`domusvox_${naming.homeId}`);
  const object = idPart(entry.key);
  return `${naming.discoveryPrefix}/${component(entry)}/${node}/${object}/config`;
}

/** The Home Assistant device a value belongs to: the house, or the room it is in. */
function deviceOf(subject: ExportSubject, naming: MqttNaming, rooms: ReadonlyMap<string, string>) {
  const house = `domusvox_${naming.homeId}`;
  const roomId =
    subject.kind === "room"
      ? subject.id
      : subject.kind === "maintenance" || subject.kind === "circuit"
        ? subject.roomId
        : undefined;
  const common = {
    manufacturer: "DomusVox",
    ...(naming.version && { sw_version: naming.version }),
  };
  if (subject.kind === "tablet") {
    return {
      ...common,
      identifiers: [`${house}_tablet_${subject.id}`],
      name: subject.name,
      model: "Tablet",
      via_device: house,
    };
  }
  if (roomId) {
    const room = rooms.get(roomId) ?? roomId;
    return {
      ...common,
      identifiers: [`${house}_room_${roomId}`],
      name: room,
      model: naming.language === "de" ? "Raum" : "Room",
      suggested_area: room,
      via_device: house,
    };
  }
  return {
    ...common,
    identifiers: [house],
    name: naming.homeName,
    model: naming.language === "de" ? "Haus" : "House",
  };
}

function entityName(entry: ExportEntry, language: MqttLanguage): string {
  const quantity = QUANTITIES[entry.quantity]?.[language] ?? entry.quantity;
  if (entry.subject.kind === "maintenance" || entry.subject.kind === "circuit") {
    return `${nameIn(entry.subject.name, language)}: ${quantity}`;
  }
  return quantity;
}

/** The value as the state payload. */
export function statePayload(entry: ExportEntry): string {
  if (entry.value === null) return "None";
  if (entry.type === "binary") return entry.value === true ? "ON" : "OFF";
  return String(entry.value);
}

/** Home Assistant's discovery config of one value. */
export function discoveryConfig(
  entry: ExportEntry,
  naming: MqttNaming,
  rooms: ReadonlyMap<string, string> = new Map(),
): Record<string, unknown> {
  const topic = stateTopic(naming, entry.key);
  const deviceClass =
    entry.type === "enum"
      ? "enum"
      : entry.type === "date"
        ? "date"
        : DEVICE_CLASSES[entry.quantity];
  return {
    name: entityName(entry, naming.language),
    unique_id: `${DOMUSVOX_UNIQUE_ID_PREFIX}${naming.homeId}-${entry.key}`,
    state_topic: topic,
    json_attributes_topic: `${topic}/attributes`,
    availability_topic: availabilityTopic(naming),
    ...(deviceClass && { device_class: deviceClass }),
    ...(entry.options && { options: entry.options }),
    ...(entry.unit && { unit_of_measurement: entry.unit }),
    // Counts and readings get a history; planning values do not (they say nothing about who is home).
    ...(entry.type === "number" && !entry.diagnostic && { state_class: "measurement" }),
    ...(entry.diagnostic && { entity_category: "diagnostic" }),
    ...(entry.type === "binary" && { payload_on: "ON", payload_off: "OFF" }),
    device: deviceOf(entry.subject, naming, rooms),
    origin: {
      name: "DomusVox",
      ...(naming.version && { sw_version: naming.version }),
      support_url: "https://github.com/motom001/domusvox",
    },
  };
}

/** Everything about these values: discovery config, state and attributes, all retained. */
export function messagesFor(
  entries: readonly ExportEntry[],
  naming: MqttNaming,
  rooms: ReadonlyMap<string, string> = new Map(),
  withConfig = true,
): MqttMessage[] {
  const messages: MqttMessage[] = [];
  for (const entry of entries) {
    if (withConfig) {
      messages.push({
        topic: configTopic(naming, entry),
        payload: JSON.stringify(discoveryConfig(entry, naming, rooms)),
        retain: true,
      });
    }
    const topic = stateTopic(naming, entry.key);
    messages.push({ topic, payload: statePayload(entry), retain: true });
    messages.push({
      topic: `${topic}/attributes`,
      payload: JSON.stringify({ basis: entry.basis, ...entry.attributes }),
      retain: true,
    });
  }
  return messages;
}

/** Takes values that are gone out of Home Assistant and off the broker. */
export function removalsFor(
  removed: readonly Pick<ExportEntry, "key" | "type">[],
  naming: MqttNaming,
): MqttMessage[] {
  return removed.flatMap((entry) => {
    const topic = stateTopic(naming, entry.key);
    return [
      { topic: configTopic(naming, entry), payload: "", retain: true },
      { topic, payload: "", retain: true },
      { topic: `${topic}/attributes`, payload: "", retain: true },
    ];
  });
}
