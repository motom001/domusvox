/**
 * What DomusVox works out itself, for the smart home (#532, epic #540): one
 * list of plain entries that every way out (the Home Assistant integration,
 * the Homey app, MQTT) turns into its own kind of entity, so they all say the
 * same thing.
 *
 * Only results go out, never a raw value that came from a hub: a window
 * sensor from Homey stays Homey's (one device, one source, D53), but "two
 * windows open" or "smoke alarms due" are DomusVox's own.
 */
import { cableAdvice } from "./cable-loss.ts";
import { electricalOf } from "./electrical.ts";
import type { DeviceStates } from "./integration.ts";
import {
  dueMaintenance,
  maintenanceStatus,
  memoryOf,
  nextDue,
  partsInRoom,
  WHOLE_HOUSE,
  type MaintenanceStatus,
} from "./memory.ts";
import type { Device, House, LocalizedName } from "./model.ts";
import { roomMould } from "./mould.ts";
import { airHints, ClimateHistory, type AirHintKind } from "./room-climate.ts";
import { summarize } from "./status.ts";

/** The origin every way out marks its entities with, so no import reads them back in (#535). */
export const DOMUSVOX_ORIGIN = "domusvox";
/** Unique ids of DomusVox's entities in Home Assistant (integration and MQTT) start with this. */
export const DOMUSVOX_UNIQUE_ID_PREFIX = `${DOMUSVOX_ORIGIN}-`;
/** The id of the DomusVox app for Homey (#537); its devices are DomusVox's own. */
export const DOMUSVOX_HOMEY_APP = "de.domusvox";

/** Whether a Home Assistant entity is one DomusVox made itself, by its integration or over MQTT. */
export function isOwnHaEntity(entry: {
  readonly platform?: string | null;
  readonly unique_id?: string | null;
}): boolean {
  return (
    entry.platform === DOMUSVOX_ORIGIN ||
    (entry.unique_id?.startsWith(DOMUSVOX_UNIQUE_ID_PREFIX) ?? false)
  );
}

/** Whether a Homey device belongs to the DomusVox app, by its driver ("homey:app:de.domusvox:room"). */
export function isOwnHomeyDevice(device: {
  readonly driverId?: string | null;
  readonly ownerUri?: string | null;
}): boolean {
  const app = `homey:app:${DOMUSVOX_HOMEY_APP}`;
  return (
    device.ownerUri === app ||
    device.driverId === app ||
    (device.driverId?.startsWith(`${app}:`) ?? false)
  );
}

/** The data types the hubs know; see the concept doc of epic #540 for the mapping per hub. */
export const EXPORT_TYPES = ["binary", "number", "enum", "text", "date", "event"] as const;
export type ExportType = (typeof EXPORT_TYPES)[number];

/**
 * Groups people tick in the Workbench (#534). Hints and status are on by
 * default; planning values and series are not.
 */
export const EXPORT_GROUPS = ["status", "maintenance", "climate", "electrical", "tablets"] as const;
export type ExportGroup = (typeof EXPORT_GROUPS)[number];
export const DEFAULT_EXPORT_GROUPS: readonly ExportGroup[] = [
  "status",
  "maintenance",
  "climate",
  "tablets",
];

/** What an entry is about: the house, a room, or a part (a maintenance entry, a circuit). */
export type ExportSubject =
  | { readonly kind: "house" }
  | { readonly kind: "room"; readonly id: string; readonly name: LocalizedName }
  | {
      readonly kind: "maintenance" | "circuit";
      readonly id: string;
      readonly name: LocalizedName;
      /** The room it belongs to, if it belongs to one; hubs put it in the matching area or zone. */
      readonly roomId?: string;
    }
  /** A paired tablet on the wall (#537, #538); hubs make a device of it. */
  | { readonly kind: "tablet"; readonly id: string; readonly name: string };

/** Where a value comes from: measured by sensors, assumed, or worked out from the plan. */
export type ExportBasis = "measured" | "assumed" | "planned";

export type ExportValue = boolean | number | string | null;

export interface ExportEntry {
  /** Stable over renames, e.g. "room.kitchen.open_windows"; hubs use it as their unique id. */
  readonly key: string;
  /** What is measured, e.g. "open_windows"; hubs translate it. */
  readonly quantity: string;
  readonly subject: ExportSubject;
  readonly group: ExportGroup;
  readonly type: ExportType;
  /** null: not known right now (hubs show "unavailable"). */
  readonly value: ExportValue;
  readonly unit?: string;
  /** Enums: every value it can take, in a fixed order. */
  readonly options?: readonly string[];
  readonly basis: ExportBasis;
  /** A planning value, not a reading: hubs keep no long history of it. */
  readonly diagnostic?: boolean;
  /** Small extras, e.g. the ids of the open windows. */
  readonly attributes?: Readonly<Record<string, ExportValue | readonly string[]>>;
}

export interface ExportInput {
  readonly house: House;
  readonly states: DeviceStates;
  /** Today as YYYY-MM-DD in the house's time zone. */
  readonly today: string;
  /**
   * Only these rooms (a flat's rooms, #499); undefined: the whole house. With
   * rooms given, house values count only those rooms and nothing about the
   * whole house (a boiler, the fuse box) goes out.
   */
  readonly rooms?: ReadonlySet<string>;
  /** The groups ticked in the Workbench; default DEFAULT_EXPORT_GROUPS. */
  readonly groups?: readonly ExportGroup[];
  /** The humidity of the last hours, for trends and the mould estimate; without it both say less. */
  readonly history?: ClimateHistory;
  /** Outdoor temperature in °C, if a sensor or weather service knows it. */
  readonly outsideCelsius?: number;
  /** Now in milliseconds; default Date.now(). */
  readonly now?: number;
  /** The paired tablets (not the hubs); left out for a hub limited to a flat. */
  readonly tablets?: readonly ExportTablet[];
}

/** A paired tablet as the smart home sees it. */
export interface ExportTablet {
  readonly id: string;
  readonly name: string;
  readonly online: boolean;
  /** 0 to 1, if the tablet reported it. */
  readonly battery?: { readonly level: number; readonly charging: boolean };
  /** Where it opens; undefined: the plan. */
  readonly startView?: TabletView;
}

export const TABLET_VIEWS = ["plan", "3d", "list"] as const;
export type TabletView = (typeof TABLET_VIEWS)[number];
export const AIRING = ["none", "air_now", "fan_running", "fan_helping"] as const;
export type Airing = (typeof AIRING)[number];
export const MOULD_LEVELS = ["none", "watch", "risk"] as const;
export type MouldLevel = (typeof MOULD_LEVELS)[number];

export const HOUSE_STATUS = ["ok", "attention"] as const;
export const MAINTENANCE_STATUS: readonly MaintenanceStatus[] = ["ok", "soon", "due"];

const ids = (devices: readonly Device[]): readonly string[] => devices.map((d) => d.id);

function statusEntries(
  house: House,
  states: DeviceStates,
  rooms: ReadonlySet<string> | undefined,
): ExportEntry[] {
  const inScope = (d: Device) => !rooms || rooms.has(d.roomId);
  const scoped: House = {
    ...house,
    household: { ...house.household, devices: house.household.devices.filter(inScope) },
  };
  const summary = summarize(scoped, states);
  const whole = { kind: "house" } as const;
  const base = { group: "status", basis: "measured" } as const;
  const count = (quantity: string, devices: readonly Device[]): ExportEntry => ({
    ...base,
    key: `house.${quantity}`,
    quantity,
    subject: whole,
    type: "number",
    value: devices.length,
    attributes: { devices: ids(devices) },
  });
  const somethingOpen =
    summary.openWindows.length + summary.openDoors.length + summary.openGates.length > 0;
  const entries: ExportEntry[] = [
    {
      ...base,
      key: "house.status",
      quantity: "status",
      subject: whole,
      type: "enum",
      options: HOUSE_STATUS,
      value: summary.level,
    },
    {
      ...base,
      key: "house.something_open",
      quantity: "something_open",
      subject: whole,
      type: "binary",
      value: somethingOpen,
    },
    count("open_windows", summary.openWindows),
    count("tilted_windows", summary.tilted),
    count("open_doors", summary.openDoors),
    count("open_gates", summary.openGates),
    count("lights_on", summary.lightsOn),
    count("unavailable", summary.unavailable),
  ];

  // Per room, only rooms that have something to tell about.
  for (const room of house.apartment.rooms) {
    if (rooms && !rooms.has(room.id)) continue;
    const here = (list: readonly Device[]) => list.filter((d) => d.roomId === room.id);
    const has = scoped.household.devices.some(
      (d) => d.roomId === room.id && ["window", "door", "gate", "light"].includes(d.kind),
    );
    if (!has) continue;
    const subject = { kind: "room", id: room.id, name: room.name } as const;
    const open = [
      ...here(summary.openWindows),
      ...here(summary.openDoors),
      ...here(summary.openGates),
    ];
    entries.push(
      {
        ...base,
        key: `room.${room.id}.open`,
        quantity: "open",
        subject,
        type: "number",
        value: open.length,
        attributes: { devices: ids(open) },
      },
      {
        ...base,
        key: `room.${room.id}.lights_on`,
        quantity: "lights_on",
        subject,
        type: "number",
        value: here(summary.lightsOn).length,
        attributes: { devices: ids(here(summary.lightsOn)) },
      },
    );
  }
  return entries;
}

function roomOfPart(house: House, partId: string): string | undefined {
  if (partId === WHOLE_HOUSE) return undefined;
  for (const room of house.apartment.rooms) {
    if (partsInRoom(house, room.id).has(partId)) return room.id;
  }
  return undefined;
}

function maintenanceEntries(
  house: House,
  today: string,
  rooms: ReadonlySet<string> | undefined,
): ExportEntry[] {
  const entries: ExportEntry[] = [];
  const mine = memoryOf(house).filter((entry) => {
    if (entry.kind !== "maintenance") return false;
    if (!rooms) return true;
    const room = roomOfPart(house, entry.about);
    return room !== undefined && rooms.has(room);
  });
  for (const entry of mine) {
    if (entry.kind !== "maintenance") continue;
    const roomId = roomOfPart(house, entry.about);
    const subject = {
      kind: "maintenance",
      id: entry.id,
      name: entry.title,
      ...(roomId ? { roomId } : {}),
    } as const;
    const base = { subject, group: "maintenance", basis: "planned" } as const;
    entries.push(
      {
        ...base,
        key: `maintenance.${entry.id}.status`,
        quantity: "maintenance_status",
        type: "enum",
        options: MAINTENANCE_STATUS,
        value: maintenanceStatus(entry, today),
        attributes: { about: entry.about, everyMonths: entry.everyMonths },
      },
      {
        ...base,
        key: `maintenance.${entry.id}.next`,
        quantity: "maintenance_next",
        type: "date",
        // Never done: due now.
        value: nextDue(entry) ?? today,
      },
    );
  }
  const due = dueMaintenance(mine, today);
  entries.push({
    key: "house.maintenance_due",
    quantity: "maintenance_due",
    subject: { kind: "house" },
    group: "maintenance",
    basis: "planned",
    type: "number",
    value: due.length,
    attributes: { entries: due.map((d) => d.entry.id) },
  });
  return entries;
}

function electricalEntries(house: House, rooms: ReadonlySet<string> | undefined): ExportEntry[] {
  // The fuse box belongs to the whole house; a flat gets nothing of it.
  if (rooms) return [];
  const entries: ExportEntry[] = [];
  for (const circuit of electricalOf(house).circuits) {
    const advice = cableAdvice(circuit.cable, circuit.load);
    if (!advice) continue;
    const subject = { kind: "circuit", id: circuit.id, name: circuit.name } as const;
    const base = {
      subject,
      group: "electrical",
      basis: "planned",
      diagnostic: true,
    } as const;
    entries.push(
      {
        ...base,
        key: `circuit.${circuit.id}.voltage_drop`,
        quantity: "voltage_drop",
        type: "number",
        unit: "%",
        value: Math.round(advice.loss.dropPercent * 100) / 100,
      },
      {
        ...base,
        key: `circuit.${circuit.id}.cable_loss`,
        quantity: "cable_loss",
        type: "number",
        unit: "W",
        value: Math.round(advice.loss.lossWatts),
      },
      {
        ...base,
        key: `circuit.${circuit.id}.cable_too_thin`,
        quantity: "cable_too_thin",
        type: "binary",
        value: !advice.fine,
        ...(advice.better ? { attributes: { better: advice.better.crossSection } } : {}),
      },
    );
  }
  return entries;
}

const AIRING_OF: Record<AirHintKind, Airing> = {
  airNow: "air_now",
  fanRunning: "fan_running",
  fanHelping: "fan_helping",
};

/**
 * Airing advice and the mould estimate per room (#537, use case E2). Only the
 * advice goes out, never the humidity itself: that is the sensor's, and the
 * sensor belongs to its hub (one device, one source).
 */
function climateEntries(input: ExportInput): ExportEntry[] {
  const { house, states, rooms } = input;
  const now = input.now ?? Date.now();
  // Without a history there is no trend: a running fan never counts as helping yet.
  const history = input.history ?? new ClimateHistory();
  const hints = new Map(airHints(house, states, history, now).map((h) => [h.roomId, h.kind]));
  const entries: ExportEntry[] = [];
  const toAir: string[] = [];
  const mouldRisk: string[] = [];
  for (const room of house.apartment.rooms) {
    if (rooms && !rooms.has(room.id)) continue;
    const subject = { kind: "room", id: room.id, name: room.name } as const;
    const sensed = house.household.devices.some(
      (d) => d.roomId === room.id && d.kind === "humidity",
    );
    if (sensed) {
      const hint = hints.get(room.id);
      const airing: Airing = hint ? AIRING_OF[hint] : "none";
      if (airing === "air_now") toAir.push(room.id);
      entries.push({
        key: `room.${room.id}.airing`,
        quantity: "airing",
        subject,
        group: "climate",
        basis: "measured",
        type: "enum",
        options: AIRING,
        value: airing,
      });
    }
    const mould = roomMould(house, states, room.id, {
      ...(input.history && { history: input.history }),
      ...(input.outsideCelsius !== undefined && { outsideCelsius: input.outsideCelsius }),
      now,
    });
    if (mould) {
      const level: MouldLevel = mould.spots.some((s) => s.level === "risk")
        ? "risk"
        : mould.spots.length > 0
          ? "watch"
          : "none";
      if (level === "risk") mouldRisk.push(room.id);
      entries.push({
        key: `room.${room.id}.mould`,
        quantity: "mould",
        subject,
        group: "climate",
        basis: "assumed",
        type: "enum",
        options: MOULD_LEVELS,
        value: level,
      });
    }
  }
  const whole = { kind: "house" } as const;
  entries.push(
    {
      key: "house.rooms_to_air",
      quantity: "rooms_to_air",
      subject: whole,
      group: "climate",
      basis: "measured",
      type: "number",
      value: toAir.length,
      attributes: { rooms: toAir },
    },
    {
      key: "house.mould_risk_rooms",
      quantity: "mould_risk_rooms",
      subject: whole,
      group: "climate",
      basis: "assumed",
      type: "number",
      value: mouldRisk.length,
      attributes: { rooms: mouldRisk },
    },
  );
  return entries;
}

/** The paired tablets: online, battery, where they open (#537, #538). */
function tabletEntries(tablets: readonly ExportTablet[]): ExportEntry[] {
  const entries: ExportEntry[] = [];
  for (const tablet of tablets) {
    const subject = { kind: "tablet", id: tablet.id, name: tablet.name } as const;
    const base = { subject, group: "tablets", basis: "measured" } as const;
    entries.push(
      {
        ...base,
        key: `tablet.${tablet.id}.online`,
        quantity: "online",
        type: "binary",
        value: tablet.online,
      },
      {
        ...base,
        key: `tablet.${tablet.id}.battery`,
        quantity: "battery",
        type: "number",
        unit: "%",
        value: tablet.battery ? Math.round(tablet.battery.level * 100) : null,
        ...(tablet.battery && { attributes: { charging: tablet.battery.charging } }),
      },
      {
        ...base,
        key: `tablet.${tablet.id}.start_view`,
        quantity: "start_view",
        type: "enum",
        options: TABLET_VIEWS,
        value: tablet.startView ?? "plan",
      },
    );
  }
  return entries;
}

/**
 * Everything DomusVox works out for this house (or these rooms) in the
 * ticked groups. Raw device values are never part of it.
 */
export function exportEntries(input: ExportInput): ExportEntry[] {
  const groups = new Set(input.groups ?? DEFAULT_EXPORT_GROUPS);
  const entries: ExportEntry[] = [];
  if (groups.has("status")) entries.push(...statusEntries(input.house, input.states, input.rooms));
  if (groups.has("maintenance"))
    entries.push(...maintenanceEntries(input.house, input.today, input.rooms));
  if (groups.has("climate")) entries.push(...climateEntries(input));
  if (groups.has("electrical")) entries.push(...electricalEntries(input.house, input.rooms));
  // A flat's hub sees no tablets: they belong to the whole house.
  if (groups.has("tablets") && input.tablets && !input.rooms)
    entries.push(...tabletEntries(input.tablets));
  return entries;
}

/** The entries whose value changed between two lists, or that are new; for the stream (#533). */
export function changedEntries(
  before: readonly ExportEntry[],
  after: readonly ExportEntry[],
): ExportEntry[] {
  const old = new Map(before.map((e) => [e.key, e]));
  return after.filter((e) => {
    const was = old.get(e.key);
    return (
      was?.value !== e.value || JSON.stringify(was.attributes) !== JSON.stringify(e.attributes)
    );
  });
}

/** Keys that were there before and are gone now (a room or a maintenance entry removed). */
export function removedKeys(
  before: readonly ExportEntry[],
  after: readonly ExportEntry[],
): string[] {
  const now = new Set(after.map((e) => e.key));
  return before.filter((e) => !now.has(e.key)).map((e) => e.key);
}
