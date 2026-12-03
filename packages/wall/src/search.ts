import {
  localize,
  roomsOnFloor,
  type Device,
  type DeviceKind,
  type Floor,
  type House,
  type Room,
} from "@domusvox/core";
import type { Language } from "./i18n/index.ts";

/**
 * Search by finger (#127, docs/concept/11-layout.md): the kinds of things
 * offered as chips. Windows, doors and gates share one, as their sensors say
 * the same thing: open or closed.
 */
export const SEARCH_KINDS = {
  lights: ["light"],
  openings: ["window", "door", "gate"],
  shutters: ["shutter"],
  temperature: ["temperature"],
  cameras: ["camera"],
} as const satisfies Readonly<Record<string, readonly DeviceKind[]>>;
export type SearchKind = keyof typeof SEARCH_KINDS;

/** Where to look: a whole floor or one room. */
export type SearchPlace = { readonly floorId: string } | { readonly roomId: string };

export interface SearchQuery {
  readonly kind?: SearchKind | undefined;
  readonly place?: SearchPlace | undefined;
  /** Typed words; every word has to match a device's, room's or floor's name. */
  readonly text?: string | undefined;
}

export interface Found {
  readonly device: Device;
  readonly room: Room;
  readonly floor: Floor;
}

/** Lower case without accents, so "kuche" finds "Küche". */
function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Every device with its room and floor, floors in the order given, rooms as on the floor. */
function everything(house: House, floors: readonly Floor[]): Found[] {
  return floors.flatMap((floor) =>
    roomsOnFloor(house, floor.id).flatMap((room) =>
      house.household.devices
        .filter((device) => device.roomId === room.id)
        .map((device) => ({ device, room, floor })),
    ),
  );
}

function ofKind(kind: SearchKind | undefined) {
  const kinds: readonly DeviceKind[] | undefined = kind ? SEARCH_KINDS[kind] : undefined;
  return (found: Found) => !kinds || kinds.includes(found.device.kind);
}

/** The kinds this house has devices of, in the order of SEARCH_KINDS. */
export function searchKinds(house: House): SearchKind[] {
  const kinds = new Set(house.household.devices.map((d) => d.kind));
  return (Object.keys(SEARCH_KINDS) as SearchKind[]).filter((k) =>
    SEARCH_KINDS[k].some((kind) => kinds.has(kind)),
  );
}

/** The floors and rooms that have devices of a kind, floors in the order given. */
export function searchPlaces(
  house: House,
  floors: readonly Floor[],
  kind: SearchKind | undefined,
): { readonly floor: Floor; readonly rooms: readonly Room[] }[] {
  const found = everything(house, floors).filter(ofKind(kind));
  return floors
    .map((floor) => ({
      floor,
      rooms: roomsOnFloor(house, floor.id).filter((room) =>
        found.some((f) => f.room.id === room.id),
      ),
    }))
    .filter((place) => place.rooms.length > 0);
}

/** The devices that match a query, floor by floor and room by room. */
export function findDevices(
  house: House,
  floors: readonly Floor[],
  query: SearchQuery,
  language: Language,
): Found[] {
  const words = plain(query.text ?? "")
    .split(/\s+/)
    .filter(Boolean);
  const place = query.place;
  return everything(house, floors)
    .filter(ofKind(query.kind))
    .filter(
      (f) =>
        !place || ("roomId" in place ? f.room.id === place.roomId : f.floor.id === place.floorId),
    )
    .filter((f) => {
      if (words.length === 0) return true;
      const names = plain(
        [f.device.name, f.room.name, f.floor.name].map((n) => localize(n, language)).join(" "),
      );
      return words.every((word) => names.includes(word));
    });
}

/** Whether a query asks for anything; an empty one shows no results. */
export function isAsking(query: SearchQuery): boolean {
  return Boolean(query.kind ?? query.place ?? query.text?.trim());
}
