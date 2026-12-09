import {
  localize,
  OUTDOOR_KINDS,
  withOutdoorArea,
  type House,
  type OutdoorKind,
} from "@domusvox/core";
import { placeDevice, type BridgedDevice } from "@domusvox/homey";
import { pieceName, type Names } from "../components/element-names.ts";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import type { Part } from "./parts.ts";

/** A floor with its rooms, as the device board shows them. */
export interface BoardFloor {
  readonly id: string;
  readonly name: string;
  readonly rooms: readonly { readonly id: string; readonly name: string }[];
}

/**
 * The floors that have rooms, from the lowest up, each with its rooms by
 * name: the first step and the second when choosing a device's room.
 */
export function floorsWithRooms(house: House, language: Language): BoardFloor[] {
  return [...house.building.floors]
    .sort((a, b) => a.level - b.level)
    .map((floor) => ({
      id: floor.id,
      name: localize(floor.name, language),
      rooms: house.apartment.rooms
        .filter((room) => room.floorId === floor.id)
        .map((room) => ({ id: room.id, name: localize(room.name, language) }))
        .sort((a, b) => a.name.localeCompare(b.name, language)),
    }))
    .filter((floor) => floor.rooms.length > 0);
}

/** The tab for the devices outside (#614), next to the floors. */
export const OUTSIDE_TAB = "outside";

/** Board places for outdoor areas the site does not have yet: added when a device goes there. */
const NEW_AREA = "outside:";

/**
 * Outside as one more "floor" (#614): the garden, terrace, balcony and parking
 * of the site, and the kinds it has none of yet, to put a device there all the
 * same. Only for a house with a site, where outdoor areas are kept.
 */
export function outsideFloor(house: House, t: Translate): BoardFloor | undefined {
  const site = house.building.site;
  if (!site) return undefined;
  const areas = site.outdoor ?? [];
  const name = (kind: OutdoorKind) => t(`outside.kind.${kind}` as MessageKey);
  return {
    id: OUTSIDE_TAB,
    name: t("outside.title"),
    rooms: [
      ...areas.map((area) => ({ id: area.id, name: name(area.kind) })),
      ...OUTDOOR_KINDS.filter((kind) => !areas.some((a) => a.kind === kind)).map((kind) => ({
        id: `${NEW_AREA}${kind}`,
        name: name(kind),
      })),
    ],
  };
}

/** The floors with rooms, and outside last where the house has a site. */
export function boardFloors(house: House, language: Language, t: Translate): BoardFloor[] {
  const outside = outsideFloor(house, t);
  return [...floorsWithRooms(house, language), ...(outside ? [outside] : [])];
}

/**
 * The house ready for a device in this place: an outdoor area offered but not
 * there yet is added first (#614). Returns the id to place the device in.
 */
export function readyPlace(house: House, placeId: string): { house: House; id: string } {
  if (!placeId.startsWith(NEW_AREA)) return { house, id: placeId };
  const kind = placeId.slice(NEW_AREA.length) as OutdoorKind;
  return withOutdoorArea(house, kind) ?? { house, id: placeId };
}

/** The floor a room lies on, the outside tab for an outdoor area, or undefined for a room that is gone. */
export function floorOfRoom(house: House, roomId: string | undefined): string | undefined {
  if (roomId?.startsWith(NEW_AREA)) return OUTSIDE_TAB;
  if (roomId !== undefined && house.building.site?.outdoor?.some((a) => a.id === roomId))
    return OUTSIDE_TAB;
  return house.apartment.rooms.find((room) => room.id === roomId)?.floorId;
}

/**
 * Devices grouped by their own zone in the smart home ("Kitchen", "Garden"),
 * groups and devices by name; devices without a zone come last, under "".
 */
export function byZone<T extends Pick<BridgedDevice, "name" | "zones">>(
  devices: readonly T[],
  language: Language,
): { zone: string; devices: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const device of devices) {
    const zone = device.zones[0] ?? "";
    groups.set(zone, [...(groups.get(zone) ?? []), device]);
  }
  return [...groups]
    .map(([zone, list]) => ({
      zone,
      devices: list.sort((a, b) => a.name.localeCompare(b.name, language)),
    }))
    .sort((a, b) =>
      a.zone === "" ? 1 : b.zone === "" ? -1 : a.zone.localeCompare(b.zone, language),
    );
}

/** Puts several devices into one room, or each into its own room where a map is given. */
export function placeMany(
  house: House,
  devices: readonly BridgedDevice[],
  roomOf: (device: BridgedDevice) => string | undefined,
): House {
  return devices.reduce((next, device) => {
    const roomId = roomOf(device);
    if (!roomId) return next;
    const place = readyPlace(next, roomId);
    return placeDevice(place.house, device, { roomId: place.id });
  }, house);
}

/** The words for each kind of device. */
export const KIND_KEY: Record<BridgedDevice["kind"], MessageKey> = {
  light: "smart.kind.light",
  window: "smart.kind.window",
  door: "smart.kind.door",
  gate: "smart.kind.gate",
  shutter: "smart.kind.shutter",
  temperature: "smart.kind.temperature",
  camera: "smart.kind.camera",
  doorbell: "smart.kind.doorbell",
  fan: "smart.kind.fan",
  humidity: "smart.kind.humidity",
  thermostat: "smart.kind.thermostat",
  soil: "smart.kind.soil",
  valve: "smart.kind.valve",
  lock: "smart.kind.lock",
  alarm: "smart.kind.alarm",
  plug: "smart.kind.plug",
  motion: "smart.kind.motion",
  speaker: "smart.kind.speaker",
  power: "smart.kind.power",
  other: "smart.kind.other",
};

/**
 * What a part is called in the list (#47): "Window 2", or for furniture its own
 * name or the catalogue's ("Einbaustrahler"), numbered only where the room has
 * more than one of the same.
 */
export function partLabels(
  parts: readonly Part[],
  t: Translate,
  names: Names,
  language: Language,
): Map<string, string> {
  const base = new Map(
    parts.map((part) => {
      if (part.kind === "window") return [part.id, t("smart.part.window", { n: part.number })];
      if (part.kind === "door") return [part.id, t("smart.part.door", { n: part.number })];
      const own = part.name?.trim();
      const name =
        own !== undefined && own.length > 0
          ? own
          : pieceName(names, language, part.element, part.category ?? part.what ?? "");
      return [part.id, name];
    }),
  );
  const seen = new Map<string, number>();
  const total = new Map<string, number>();
  for (const label of base.values()) total.set(label, (total.get(label) ?? 0) + 1);
  return new Map(
    [...base].map(([id, label]) => {
      if ((total.get(label) ?? 0) < 2 || /\d$/u.test(label)) return [id, label];
      const n = (seen.get(label) ?? 0) + 1;
      seen.set(label, n);
      return [id, `${label} ${String(n)}`];
    }),
  );
}

/** Which devices to list: every one, those without a room, or those not yet on a part. */
export type DeviceFilter = "all" | "noRoom" | "noPart";

/** True if the device belongs in the list under this filter. */
export function showDevice(
  device: BridgedDevice,
  placed: { readonly roomId: string; readonly attachedTo?: string | undefined } | undefined,
  filter: DeviceFilter,
): boolean {
  if (filter === "all") return true;
  if (filter === "noRoom") return !placed;
  // Thermometers and humidity sensors sit on nothing: in a room, they are done.
  const attachable = device.kind !== "temperature" && device.kind !== "humidity";
  return !placed || (attachable && !placed.attachedTo);
}
