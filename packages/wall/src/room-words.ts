/**
 * Rooms in everyday words (#62), as sentences: "the bedroom upstairs with two
 * windows to the street". Core picks what tells a room apart; this file only
 * says it in the person's language.
 */

import {
  describeRooms,
  localize,
  type House,
  type RoomClue,
  type RoomDescription,
  type RoomSide,
} from "@domusvox/core";
import type { Language, MessageKey, Translate } from "./i18n/index.ts";

function sideWords(side: RoomSide, t: Translate): string {
  if (side === "street") return t("roomWords.side.street");
  if (side === "garden") return t("roomWords.side.garden");
  if (side === "back") return t("roomWords.side.back");
  return t("roomWords.side.compass", { direction: t(`compass.${side}` as MessageKey) });
}

function floorWords(house: House, floorId: string, language: Language, t: Translate): string {
  const used = house.building.floors
    .filter((f) => house.apartment.rooms.some((r) => r.floorId === f.id))
    .sort((a, b) => a.level - b.level);
  if (used.length === 2) {
    return used[0]?.id === floorId ? t("roomWords.downstairs") : t("roomWords.upstairs");
  }
  const floor = used.find((f) => f.id === floorId);
  const name = floor ? localize(floor.name, language) : "";
  // English floor names are written like titles ("Ground floor"); in a sentence they are lower case.
  return t("roomWords.onFloor", { floor: language === "en" ? name.toLowerCase() : name });
}

/**
 * The given clues of a room as words, without the room itself:
 * "upstairs with one window to the street and a door to the outside".
 */
export function clueWords(
  house: House,
  room: RoomDescription,
  clues: readonly RoomClue[],
  language: Language,
  t: Translate,
): string {
  const parts: string[] = [];
  if (clues.includes("floor")) parts.push(floorWords(house, room.floorId, language, t));
  const windows = clues.includes("windows");
  if (windows) {
    parts.push(
      room.windows === 0
        ? t("roomWords.noWindows")
        : t("roomWords.windows", { count: room.windows }),
    );
  }
  if (clues.includes("side") && room.side !== undefined) parts.push(sideWords(room.side, t));
  if (clues.includes("outsideDoor") && room.outsideDoor) {
    parts.push(
      windows && room.windows > 0 ? t("roomWords.andOutsideDoor") : t("roomWords.outsideDoor"),
    );
  }
  return parts.join(" ");
}

/** The room as people would say it: "the hallway upstairs", "the kitchen". */
export function roomInWords(
  house: House,
  room: RoomDescription,
  language: Language,
  t: Translate,
): string {
  const noun = room.use ? t(`roomWords.use.${room.use}` as MessageKey) : t("roomWords.room");
  const rest = clueWords(house, room, room.clues, language, t);
  return rest ? `${noun} ${rest}` : noun;
}

/**
 * Room names for notices and lists (#62): the person's own name, and when two
 * rooms share a name (two scanned "Bedroom"s), the words that tell them apart,
 * such as "Bedroom (the bedroom to the street)".
 */
export function roomNames(
  house: House,
  language: Language,
  t: Translate,
): (roomId: string | undefined) => string {
  const words = describeRooms(house);
  const names = new Map(house.apartment.rooms.map((r) => [r.id, localize(r.name, language)]));
  const count = new Map<string, number>();
  for (const name of names.values()) count.set(name, (count.get(name) ?? 0) + 1);
  // Devices outside (#614) are in the garden, on the terrace …: the area's kind is its name.
  for (const area of house.building.site?.outdoor ?? []) {
    if (!names.has(area.id)) names.set(area.id, t(`outside.kind.${area.kind}` as MessageKey));
  }
  return (roomId) => {
    const name = roomId === undefined ? undefined : names.get(roomId);
    if (name === undefined || roomId === undefined) return "";
    const room = words.find((w) => w.roomId === roomId);
    return room && (count.get(name) ?? 0) > 1
      ? `${name} (${roomInWords(house, room, language, t)})`
      : name;
  };
}
