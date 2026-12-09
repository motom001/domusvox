import { localize, placedRooms, staleRoomIds, type House } from "@domusvox/core";
import { isLightFitting } from "../smart-home/parts.ts";

/** What a circuit can feed or a switch can switch, in the words of the plan. */
export type FeedKind = "room" | "socket" | "switch" | "light" | "appliance";

export interface FeedPart {
  readonly id: string;
  readonly kind: FeedKind;
  /** The room it is in (a room: itself). */
  readonly roomId: string;
  readonly roomName: string;
  /** Counts sockets, switches, lights and appliances per room from 1, for "Socket 2". */
  readonly number: number;
  /** For appliances and devices: what it is, e.g. "oven" or the device's own name. */
  readonly what?: string;
  /** The name someone gave the piece in the plan, e.g. "Stove socket" (#456). */
  readonly name?: string;
}

const APPLIANCE =
  /oven|stove|cooktop|hob|fridge|refrigerator|freezer|dishwasher|washer|dryer|microwave|television|tv|heater|water_tank|boiler|wallbox|pump|nas|access_point|network_switch|fan/iu;

/** What a piece of furniture is, as far as power goes; undefined for a sofa or a table. */
export function feedKindOf(what: string): Exclude<FeedKind, "room"> | undefined {
  const w = what.toLowerCase();
  if (/network_socket|data_socket/u.test(w)) return undefined;
  if (/socket|outlet|steckdose/u.test(w)) return "socket";
  if (w.includes("network_switch")) return "appliance";
  if (/switch|schalter|bell_push|dimmer/u.test(w)) return "switch";
  if (isLightFitting(w) || /chandelier|led_strip|batten/u.test(w)) return "light";
  if (APPLIANCE.test(w) || w.startsWith("appliances:")) return "appliance";
  return undefined;
}

/**
 * The rooms, sockets, switches, lights and appliances of a house, room by
 * room: what a circuit can feed (#440). Lights include smart lamps from a
 * smart home system; a lamp that sits in a drawn fitting is listed once, as
 * the fitting.
 *
 * Each piece is listed in the room it stands in on the plan, not the one it
 * was drawn in: rooms change when walls change. A room the walls no longer
 * close in (an old shaft, a room whose walls are gone) is left out unless
 * something still stands in it.
 */
export function feedParts(house: House, language: string): FeedPart[] {
  const parts: FeedPart[] = [];
  const fittingsWithLamp = new Set(
    house.household.devices.filter((d) => d.attachedTo).map((d) => d.attachedTo),
  );
  const placed = placedRooms(house);
  const roomOf = (p: { readonly id: string; readonly roomId: string }) =>
    placed.get(p.id) ?? p.roomId;
  const stale = staleRoomIds(house);
  for (const room of house.apartment.rooms) {
    const roomName = localize(room.name, language);
    const start = parts.length;
    parts.push({ id: room.id, kind: "room", roomId: room.id, roomName, number: 0 });
    const counts: Record<string, number> = {};
    const add = (id: string, kind: Exclude<FeedKind, "room">, what?: string, name?: string) => {
      counts[kind] = (counts[kind] ?? 0) + 1;
      parts.push({
        id,
        kind,
        roomId: room.id,
        roomName,
        number: counts[kind],
        ...(what && { what }),
        ...(name && { name }),
      });
    };
    for (const f of house.apartment.furniture ?? []) {
      if (roomOf(f) !== room.id) continue;
      const kind = feedKindOf(f.element ?? f.category);
      if (kind)
        add(f.id, kind, (f.element?.split(":").pop() ?? f.category).replace(/_/gu, " "), f.name);
    }
    for (const d of house.household.devices) {
      if (roomOf(d) !== room.id) continue;
      if (d.kind === "light" && !(d.attachedTo && fittingsWithLamp.has(d.attachedTo))) {
        add(d.id, "light", localize(d.name, language));
      } else if (d.kind === "light" || d.kind === "shutter" || d.kind === "camera") {
        // A lamp in a drawn fitting is that fitting; shutters and cameras need power too.
        if (d.kind !== "light") add(d.id, "appliance", localize(d.name, language));
      }
    }
    if (stale.has(room.id) && parts.length === start + 1) parts.pop();
  }
  return parts;
}

/** The fuse box element, as packages and openPlan3D's plan symbol name it (#456). */
export const FUSE_BOX_ELEMENT = "building_services:fuse_box";

/** A fuse box drawn in the plan, to tie a board to (#456). */
export interface PlanBox {
  readonly id: string;
  readonly roomId: string;
  readonly roomName: string;
  /** The name it was given in the plan, if any. */
  readonly name?: string;
}

/** The fuse boxes drawn in the plan, room by room. */
export function planBoxes(house: House, language: string): PlanBox[] {
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, localize(r.name, language)]));
  return (house.apartment.furniture ?? [])
    .filter((f) => f.element === FUSE_BOX_ELEMENT || f.category === "fuseBox")
    .map((f) => ({
      id: f.id,
      roomId: f.roomId,
      roomName: rooms.get(f.roomId) ?? "",
      ...(f.name && { name: f.name }),
    }));
}
