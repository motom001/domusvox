/**
 * Air paths (#484): where air can go through open doors and windows.
 *
 * No flow simulation (D28). Rooms are nodes, doors and windows links, and
 * "outside" is one more node: an open or tilted opening connects, a closed
 * one separates. Rooms joined by open doors share their air; a group with an
 * open window is aired, with open windows on two sides of the house it has
 * cross ventilation. How long a change of air takes comes from common air
 * change rates, always shown as a rough estimate.
 *
 * Stage 1 tries states out by tapping ("tried", never moving a real window);
 * stage 2 reads them from the contacts on windows and doors (#210).
 */
import { openness, type DeviceStates, type Openness } from "./integration.ts";
import { roomOutline, type House, type Opening, type Point, type Room } from "./model.ts";

/** Where the state of an opening comes from. */
export type OpeningSource = "sensor" | "tried" | "unknown";

export interface OpeningAir {
  readonly opening: Opening;
  readonly state: Openness;
  readonly source: OpeningSource;
  /** True for a window or door to the outside (it has one room only). */
  readonly outside: boolean;
}

/** A state tried out for an opening, by its id. */
export type TriedStates = ReadonlyMap<string, Openness>;

/**
 * The state of every door and window: tried out, else from its sensor, else
 * unknown. An unknown opening counts as closed for the air paths.
 */
export function openingsAir(
  house: House,
  states: DeviceStates,
  tried: TriedStates = new Map(),
): OpeningAir[] {
  const sensorOf = new Map<string, Openness>();
  for (const device of house.household.devices) {
    if (!device.attachedTo) continue;
    if (device.kind !== "window" && device.kind !== "door" && device.kind !== "gate") continue;
    const state = states.get(device.id);
    if (state?.kind === "contact") sensorOf.set(device.attachedTo, openness(state));
  }
  return (house.apartment.openings ?? []).map((opening) => {
    const triedState = tried.get(opening.id);
    const sensor = sensorOf.get(opening.id);
    // A wall opening without a leaf is always open.
    const state: Openness =
      triedState ?? sensor ?? (opening.kind === "opening" ? "open" : "closed");
    const source: OpeningSource =
      triedState !== undefined
        ? "tried"
        : sensor !== undefined || opening.kind === "opening"
          ? "sensor"
          : "unknown";
    return { opening, state, source, outside: opening.roomIds.length === 1 };
  });
}

/** Air changes per hour, low and high, that people commonly quote. A rough estimate. */
export const AIR_CHANGES = {
  tilted: [0.3, 1.5],
  open: [9, 15],
  cross: [15, 40],
} as const satisfies Record<string, readonly [number, number]>;

export type AirMode = keyof typeof AIR_CHANGES;

/** How many minutes one change of the room's air takes, quickest and slowest. */
export function exchangeMinutes(mode: AirMode): readonly [number, number] {
  const [low, high] = AIR_CHANGES[mode];
  return [Math.round(60 / high), Math.round(60 / low)];
}

export type AirStatus = "cross" | "aired" | "none";

export interface RoomAir {
  readonly roomId: string;
  readonly status: AirStatus;
  /** The strongest way air changes in the room's group: tilted, open or cross. */
  readonly mode?: AirMode;
  /** True if the room has an open window of its own; otherwise air comes through a door. */
  readonly direct: boolean;
  /** Rooms that share their air through open doors, this one included. */
  readonly group: readonly string[];
  /** Openings to the outside that are open or tilted in this group. */
  readonly via: readonly string[];
}

const centre = (points: readonly Point[]): Point => ({
  x: points.reduce((s, p) => s + p.x, 0) / points.length,
  y: points.reduce((s, p) => s + p.y, 0) / points.length,
});

/** Which way an outside opening faces, away from its room, as a unit vector. */
function facing(opening: Opening, room: Room | undefined): Point | undefined {
  const dx = opening.end.x - opening.start.x;
  const dy = opening.end.y - opening.start.y;
  const length = Math.hypot(dx, dy);
  if (length === 0 || !room) return undefined;
  let n = { x: -dy / length, y: dx / length };
  const mid = {
    x: (opening.start.x + opening.end.x) / 2,
    y: (opening.start.y + opening.end.y) / 2,
  };
  const c = centre(roomOutline(room));
  if ((mid.x - c.x) * n.x + (mid.y - c.y) * n.y < 0) n = { x: -n.x, y: -n.y };
  return n;
}

/** Air paths of every room: joined by open doors, aired by open windows. */
export function airPaths(
  house: House,
  states: DeviceStates,
  tried: TriedStates = new Map(),
): RoomAir[] {
  const openings = openingsAir(house, states, tried);
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  // Union-find over rooms joined by open or tilted inner doors and wall openings.
  const parent = new Map(house.apartment.rooms.map((r) => [r.id, r.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root) ?? root;
    parent.set(id, root);
    return root;
  };
  for (const o of openings) {
    if (o.outside || o.state === "closed") continue;
    const [a, b] = o.opening.roomIds;
    if (a && b && rooms.has(a) && rooms.has(b)) parent.set(find(a), find(b));
  }
  const groups = new Map<string, string[]>();
  for (const id of rooms.keys()) groups.set(find(id), [...(groups.get(find(id)) ?? []), id]);

  const outsideOpen = openings.filter((o) => o.outside && o.state !== "closed");
  return house.apartment.rooms.map((room) => {
    const group = groups.get(find(room.id)) ?? [room.id];
    const members = new Set(group);
    const via = outsideOpen.filter((o) => members.has(o.opening.roomIds[0] ?? ""));
    const direct = via.some((o) => o.opening.roomIds[0] === room.id);
    if (via.length === 0) return { roomId: room.id, status: "none", direct, group, via: [] };
    const wide = via.filter((o) => o.state === "open");
    const faces = wide
      .map((o) => facing(o.opening, rooms.get(o.opening.roomIds[0] ?? "")))
      .filter((n): n is Point => n !== undefined);
    // Two wide open windows that face away from each other (90° or more apart).
    const cross = faces.some((a, i) =>
      faces.slice(i + 1).some((b) => a.x * b.x + a.y * b.y <= 0.01),
    );
    const mode: AirMode = cross ? "cross" : wide.length > 0 ? "open" : "tilted";
    return {
      roomId: room.id,
      status: cross ? "cross" : "aired",
      mode,
      direct,
      group,
      via: via.map((o) => o.opening.id),
    };
  });
}

/** The next state when someone taps an opening while trying out: closed → tilted → open. */
export function nextTried(state: Openness, kind: Opening["kind"]): Openness {
  if (state === "closed") return kind === "window" ? "tilted" : "open";
  if (state === "tilted") return "open";
  return "closed";
}
