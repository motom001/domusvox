/**
 * What the glance view (#850) says and does, apart from drawing it: which
 * lights are on, where fresh air goes, what a thermostat is set to, and what
 * leaving or going to bed switches.
 */
import {
  boundingRect,
  countsBeforeLeaving,
  openingsAir,
  roomOutline,
  type ClimateHistory,
  type Command,
  type Device,
  type DeviceStates,
  type House,
  type Opening,
  type Point,
  type Room,
  type StatusSummary,
} from "@domusvox/core";
import { middleOf, outwards, roomMiddle } from "./shapes.ts";

/** What the plan shows: lights, air or warmth. */
export type Theme = "light" | "air" | "warmth";
export const THEMES: readonly Theme[] = ["light", "air", "warmth"];

/** The temperature the heating goes down to when nobody is home or everybody sleeps. */
export const LOWERED = 17;
/** What the number pad takes. */
export const COLDEST = 5;
export const WARMEST = 28;

export interface RoomLights {
  readonly lights: readonly Device[];
  readonly on: number;
}

export function roomLights(house: House, states: DeviceStates, roomId: string): RoomLights {
  const lights = house.household.devices.filter((d) => d.roomId === roomId && d.kind === "light");
  const on = lights.filter((d) => {
    const s = states.get(d.id);
    return s?.kind === "light" && s.on;
  }).length;
  return { lights, on };
}

export interface RoomWarmth {
  readonly thermostats: readonly Device[];
  /** What is measured in the room now. */
  readonly celsius?: number;
  /** What the first thermostat that answers is set to. */
  readonly target?: number;
  /** One of them asks for heat now. */
  readonly heating: boolean;
}

export function roomWarmth(house: House, states: DeviceStates, roomId: string): RoomWarmth {
  const thermostats: Device[] = [];
  const measured: number[] = [];
  const own: number[] = [];
  let target: number | undefined;
  let heating = false;
  for (const device of house.household.devices) {
    if (device.roomId !== roomId) continue;
    const s = states.get(device.id);
    if (s?.kind === "temperature") measured.push(s.celsius);
    if (device.kind !== "thermostat") continue;
    thermostats.push(device);
    if (s?.kind !== "thermostat") continue;
    if (s.celsius !== undefined) own.push(s.celsius);
    target ??= s.target;
    if ((s.demand ?? 0) > 0) heating = true;
  }
  // A thermometer in the room knows better than the head on the hot radiator.
  const values = measured.length > 0 ? measured : own;
  return {
    thermostats,
    heating,
    ...(values.length > 0 && {
      celsius: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10,
    }),
    ...(target !== undefined && { target }),
  };
}

/** Windows and outside doors that are open or tilted now, by opening. */
export function openToOutside(
  house: House,
  states: DeviceStates,
): { readonly opening: Opening; readonly tilted: boolean }[] {
  return openingsAir(house, states).flatMap((o) =>
    o.outside && o.state !== "closed" && o.source === "sensor" && o.opening.kind !== "opening"
      ? [{ opening: o.opening, tilted: o.state === "tilted" }]
      : [],
  );
}

/** Up to this many ends of the fresh air's way are drawn per window. */
const STREAMS = 3;

/**
 * The way of the cold air from an open window through the rooms, as lines:
 * in through the window, and on through every inner door known to be open.
 */
export function airStreams(house: House, states: DeviceStates, from: Opening): Point[][] {
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  const first = rooms.get(from.roomIds[0] ?? "");
  if (!first) return [];
  const links = openingsAir(house, states).filter((o) => !o.outside && o.state !== "closed");
  const out = outwards(from, first);
  const m = middleOf(from);
  const step = (d: number): Point => ({ x: m.x + out.x * d, y: m.y + out.y * d });
  const ways: Point[][] = [];
  const seen = new Set([first.id]);
  let edge: { room: Room; way: Point[] }[] = [
    { room: first, way: [step(0.6), step(-0.5), roomMiddle(first)] },
  ];
  while (edge.length > 0) {
    const next: typeof edge = [];
    for (const { room, way } of edge) {
      const on = links.flatMap((l) => {
        const other = l.opening.roomIds.find((id) => id !== room.id);
        const target = rooms.get(other ?? "");
        if (!l.opening.roomIds.includes(room.id) || !target || seen.has(target.id)) return [];
        seen.add(target.id);
        return [{ room: target, way: [...way, middleOf(l.opening), roomMiddle(target)] }];
      });
      if (on.length === 0) ways.push(way);
      next.push(...on);
    }
    edge = next;
  }
  return ways.slice(0, STREAMS);
}

/** Lines side by side to a way, the outer ones a little apart, as moving air is drawn. */
export function beside(way: readonly Point[], off: number): Point[] {
  return way.map((p, i) => {
    const a = way[i - 1] ?? p;
    const b = way[i + 1] ?? p;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: p.x - ((b.y - a.y) / length) * off, y: p.y + ((b.x - a.x) / length) * off };
  });
}

export interface Spill {
  readonly key: string;
  readonly to: Room;
  /** The lit patch on the floor of the dark room. */
  readonly shape: readonly Point[];
  readonly from: Point;
  readonly end: Point;
}

/** Light that falls from a lit room through a door into the dark room behind it. */
export function spills(house: House, states: DeviceStates, floorId: string): Spill[] {
  const lit = (id: string) => roomLights(house, states, id).on > 0;
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  return openingsAir(house, states).flatMap(({ opening, state, source, outside }) => {
    // A door known to be closed keeps the light in.
    if (outside || opening.floorId !== floorId) return [];
    if (source === "sensor" && state === "closed") return [];
    const [a, b] = opening.roomIds;
    if (!a || !b || lit(a) === lit(b)) return [];
    const to = rooms.get(lit(a) ? b : a);
    const light = rooms.get(lit(a) ? a : b);
    if (!to || !light) return [];
    const n = outwards(opening, light);
    const box = boundingRect(roomOutline(to));
    const reach = Math.min(1.7, Math.max(0.6, Math.min(box.width, box.depth) * 0.8));
    const m = middleOf(opening);
    const wide = (p: Point): Point => ({
      x: m.x + (p.x - m.x) * 2.4 + n.x * reach,
      y: m.y + (p.y - m.y) * 2.4 + n.y * reach,
    });
    return [
      {
        key: opening.id,
        to,
        shape: [opening.start, opening.end, wide(opening.end), wide(opening.start)],
        from: m,
        end: { x: m.x + n.x * reach, y: m.y + n.y * reach },
      },
    ];
  });
}

/** Rooms that were humid within the last hours and are dry again. */
export function driedRooms(
  house: House,
  states: DeviceStates,
  history: ClimateHistory,
  now: number,
): string[] {
  const HOURS = 3 * 60 * 60_000;
  return house.household.devices.flatMap((d) => {
    const s = states.get(d.id);
    if (d.kind !== "humidity" || s?.kind !== "humidity" || !d.roomId || s.percent > 60) return [];
    const wet = history.samples(d.id).some((x) => now - x.at < HOURS && x.value >= 70);
    return wet ? [d.roomId] : [];
  });
}

/** Rooms that heat while a window in them is open. */
export function heatsOutside(house: House, states: DeviceStates): string[] {
  const open = new Set(openToOutside(house, states).flatMap((o) => o.opening.roomIds));
  return [...open].filter((id) => roomWarmth(house, states, id).heating);
}

/** What stands open and has to be closed by hand, in the order people walk out. */
export function openByHand(house: House, summary: StatusSummary): Device[] {
  return [
    ...summary.openDoors,
    ...summary.unlocked,
    ...summary.openGates,
    ...summary.openWindows,
  ].filter((d, i, all) => all.indexOf(d) === i && countsBeforeLeaving(house, d));
}

/** The commands that turn the heating down, and what each thermostat was set to before. */
export function lowerHeating(
  house: House,
  states: DeviceStates,
): { readonly commands: readonly Command[]; readonly before: Readonly<Record<string, number>> } {
  const commands: Command[] = [];
  const before: Record<string, number> = {};
  for (const d of house.household.devices) {
    const s = states.get(d.id);
    if (d.kind !== "thermostat" || s?.kind !== "thermostat") continue;
    // Never warmer than it is: a bedroom at 16 °C stays at 16 °C.
    if (s.target === undefined || s.target <= LOWERED) continue;
    commands.push({ deviceId: d.id, action: "set_temperature", celsius: LOWERED });
    before[d.id] = s.target;
  }
  return { commands, before };
}

/** The commands that bring the heating back; a thermostat someone set since then stays as it is. */
export function raiseHeating(
  states: DeviceStates,
  before: Readonly<Record<string, number>>,
): Command[] {
  return Object.entries(before).flatMap(([deviceId, celsius]) => {
    const s = states.get(deviceId);
    return s?.kind === "thermostat" && s.target === LOWERED
      ? [{ deviceId, action: "set_temperature" as const, celsius }]
      : [];
  });
}

/** The number typed on the pad after one more key; two digits at most. */
export const typed = (before: string, digit: string): string =>
  before.length >= 2 ? digit : `${before === "0" ? "" : before}${digit}`;

/** The temperature the pad shows, or undefined if no heating takes it. */
export function padValue(text: string): number | undefined {
  const value = Number(text);
  return text !== "" && value >= COLDEST && value <= WARMEST ? value : undefined;
}

const keyOf = (home: string) => `domusvox.glance.lowered.${home}`;

/** What the thermostats were set to before this tablet turned the heating down. */
export function loadLowered(home: string, storage: Pick<Storage, "getItem">) {
  try {
    const raw = JSON.parse(storage.getItem(keyOf(home)) ?? "{}") as unknown;
    if (typeof raw !== "object" || raw === null) return {};
    return Object.fromEntries(
      Object.entries(raw).filter((e): e is [string, number] => typeof e[1] === "number"),
    );
  } catch {
    return {};
  }
}

export function saveLowered(
  home: string,
  before: Readonly<Record<string, number>>,
  storage: Pick<Storage, "setItem" | "removeItem">,
): void {
  try {
    if (Object.keys(before).length === 0) storage.removeItem(keyOf(home));
    else storage.setItem(keyOf(home), JSON.stringify(before));
  } catch {
    // Not kept; the way back holds until the page is loaded again.
  }
}
