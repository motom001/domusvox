import {
  circuitsOf,
  electricalOf,
  fieldOf,
  firstFreeSlot,
  fits,
  modulesOn,
  upstreamOf,
  type BoardModule,
  type DistributionBoard,
  type House,
  type ModuleKind,
} from "@domusvox/core";
import { partProblems } from "./checks.ts";
import { feedParts } from "./parts.ts";

/**
 * The families of parts, each with its own colour in the box and in the key
 * above it: one look for what does the same job, so a glance tells the RCDs
 * from the breakers and the meter from the relays.
 */
export const KIND_GROUPS = [
  "main",
  "rcd",
  "rcbo",
  "breaker",
  "afdd",
  "surge",
  "meter",
  "control",
  "supply",
  "bus",
  "terminals",
  "other",
] as const;
export type KindGroup = (typeof KIND_GROUPS)[number];

const GROUP_OF: Record<ModuleKind, KindGroup | undefined> = {
  main_switch: "main",
  rcd: "rcd",
  rcbo: "rcbo",
  mcb: "breaker",
  fuse: "breaker",
  afdd: "afdd",
  surge: "surge",
  meter: "meter",
  impulse_relay: "control",
  staircase_timer: "control",
  contactor: "control",
  actuator: "bus",
  transformer: "supply",
  terminals: "terminals",
  busbar: "terminals",
  other: "other",
  blank: undefined,
  voltage_monitor: "surge",
  time_switch: "control",
  dimmer: "control",
  din_socket: "supply",
  power_supply: "supply",
  transfer_switch: "supply",
  ups: "supply",
  bus_power_supply: "bus",
  bus_gateway: "bus",
  input_module: "bus",
  distribution_block: "terminals",
};

/** The family of a kind; a blank cover belongs to none. */
export function kindGroup(kind: ModuleKind): KindGroup | undefined {
  return GROUP_OF[kind];
}

/** What is lit in the box: one part and all it belongs to, a family, or the parts to check. */
export type Spot =
  | { readonly type: "part"; readonly id: string }
  | { readonly type: "group"; readonly group: KindGroup }
  | { readonly type: "problems" }
  | { readonly type: "room"; readonly roomId: string }
  | { readonly type: "tag"; readonly tag: string };

export const sameSpot = (a: Spot | undefined, b: Spot | undefined): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** The tags given to the parts of a board, in alphabetical order. */
export function tagsOn(house: House, boardId: string): string[] {
  return [...new Set(modulesOn(house, boardId).flatMap((m) => m.tags ?? []))].sort((a, b) =>
    a.localeCompare(b),
  );
}

/** Every part that hangs on `id`, directly or further down, in any board. */
export function below(house: House, id: string): BoardModule[] {
  return electricalOf(house).modules.filter((m) =>
    upstreamOf(house, m.id).some((up) => up.id === id),
  );
}

/**
 * A part and what belongs to it: what it hangs on, up to the feed, and
 * everything that hangs on it. For an RCD that is its breakers, for a breaker
 * its RCD and the main switch in front.
 */
export function belongsTo(house: House, id: string): Set<string> {
  return new Set([
    id,
    ...upstreamOf(house, id).map((m) => m.id),
    ...below(house, id).map((m) => m.id),
  ]);
}

/** The ids lit for a spot on a board. */
export function litBy(house: House, boardId: string, spot: Spot | undefined): Set<string> {
  if (!spot) return new Set();
  const modules = modulesOn(house, boardId);
  if (spot.type === "part") return belongsTo(house, spot.id);
  if (spot.type === "group")
    return new Set(modules.filter((m) => kindGroup(m.kind) === spot.group).map((m) => m.id));
  if (spot.type === "tag")
    return new Set(modules.filter((m) => m.tags?.includes(spot.tag)).map((m) => m.id));
  if (spot.type === "room")
    return new Set(
      modules
        .filter((m) => roomsSupplied(house, m.id, "en").includes(spot.roomId))
        .map((m) => m.id),
    );
  return new Set(modules.filter((m) => partProblems(house, m).length > 0).map((m) => m.id));
}

/**
 * The rooms a part supplies, with everything that hangs on it: the rooms its
 * circuits feed as a whole, and the rooms of the sockets, lights and
 * appliances they feed. In the order of the plan.
 */
export function roomsSupplied(house: House, id: string, language: string): string[] {
  const ids = [id, ...below(house, id).map((m) => m.id)];
  const feeds = new Set(ids.flatMap((m) => circuitsOf(house, m).flatMap((c) => c.feeds)));
  const rooms = new Set(
    feedParts(house, language)
      .filter((p) => feeds.has(p.id))
      .map((p) => p.roomId),
  );
  return house.apartment.rooms.filter((r) => rooms.has(r.id)).map((r) => r.id);
}

/** The ids of what a part feeds: rooms, sockets, lights, with everything behind it. */
export function pointsSupplied(house: House, id: string): Set<string> {
  const ids = [id, ...below(house, id).map((m) => m.id)];
  return new Set(ids.flatMap((m) => circuitsOf(house, m).flatMap((c) => c.feeds)));
}

/** Figures for the top of the box: circuits, RCDs, places taken and parts to check. */
export interface BoardFigures {
  readonly circuits: number;
  readonly rcds: number;
  readonly taken: number;
  readonly places: number;
  readonly problems: number;
}

export function boardFigures(house: House, board: DistributionBoard): BoardFigures {
  const modules = modulesOn(house, board.id);
  return {
    circuits: modules.reduce((n, m) => n + circuitsOf(house, m.id).length, 0),
    rcds: modules.filter((m) => m.kind === "rcd" || m.kind === "rcbo").length,
    taken: modules.filter((m) => m.kind !== "blank").reduce((n, m) => n + m.width, 0),
    places: board.rows.reduce((n, r) => n + r.modules, 0),
    problems: modules.filter((m) => partProblems(house, m).length > 0).length,
  };
}

/** Where a part sits, in words a person counts in front of the box: field, row, place. */
export function placeIn(
  board: DistributionBoard,
  module: BoardModule,
): {
  readonly field: number;
  readonly row: number;
  readonly slot: number;
  readonly fields: number;
} {
  const field = fieldOf(board, module.row);
  const row = board.rows
    .slice(0, module.row + 1)
    .filter((_, r) => fieldOf(board, r) === field).length;
  const fields = Math.max(...board.rows.map((_, r) => fieldOf(board, r))) + 1;
  return { field: field + 1, row, slot: module.slot + 1, fields };
}

/**
 * Where a part lands one step left, right, up or down (#455, #654): up and
 * down stay in its field. Undefined when there is no row or no room there.
 */
export function stepTarget(
  house: House,
  board: DistributionBoard,
  module: BoardModule,
  dRow: number,
  dSlot: number,
): { readonly row: number; readonly slot: number } | undefined {
  const field = fieldOf(board, module.row);
  const own = board.rows.flatMap((_, r) => (fieldOf(board, r) === field ? [r] : []));
  const row = dRow === 0 ? module.row : own[own.indexOf(module.row) + dRow];
  if (row === undefined) return undefined;
  const target = { row, slot: module.slot + dSlot };
  return fits(house, board.id, { ...target, width: module.width }, module.id) ? target : undefined;
}

/** How many places are free from `slot` on, up to the next part or the end of the row. */
export function freeFrom(
  house: House,
  board: DistributionBoard,
  row: number,
  slot: number,
): number {
  const length = board.rows[row]?.modules ?? 0;
  const next = Math.min(
    length,
    ...modulesOn(house, board.id)
      .filter((m) => m.row === row && m.slot >= slot)
      .map((m) => m.slot),
  );
  return Math.max(0, next - slot);
}

/**
 * A copy of a part with all its values, for many breakers of the same kind:
 * right beside the original when there is room, else on the first free place
 * of the board. What belongs to the one device stays behind: its own label
 * (so the counting goes on), meter number, notes, bus address and the group
 * addresses and points of its channels. Undefined when the board is full.
 */
export function copyBeside(
  house: House,
  board: DistributionBoard,
  module: BoardModule,
  id: string,
): BoardModule | undefined {
  const beside = { row: module.row, slot: module.slot + module.width };
  const at = fits(house, board.id, { ...beside, width: module.width })
    ? beside
    : firstFreeSlot(house, board.id, module.width);
  if (!at) return undefined;
  const own = new Set(["label", "notes", "serial", "bus"]);
  const rest = Object.fromEntries(Object.entries(module).filter(([k]) => !own.has(k)));
  const copy = { ...rest, ...at, id } as BoardModule;
  const bus = module.bus;
  if (!bus) return copy;
  return {
    ...copy,
    bus: {
      system: bus.system,
      ...(bus.channels && {
        channels: bus.channels.map((c) => ({
          function: c.function,
          ...(c.name !== undefined && { name: c.name }),
        })),
      }),
    },
  };
}
