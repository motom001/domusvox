/**
 * Setting up one flat from its own tablet (#506, D70). The tablet only ever
 * has its own flat (houseForRooms, #500), so what it saves is the house cut
 * down to the rooms it sees. The server merges it into the whole house here:
 * furniture, devices and notes in the rooms the tablet may set up are taken
 * from it, everything else stays as the whole house has it.
 *
 * A save that changes anything else (a wall, a door, a room, a zone, a lamp
 * in a room the tablet only sees) is refused as a whole, so nothing of the
 * house outside the flat can change from that tablet, not even by mistake.
 */
import { houseToIfcx } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import type { MemoryEntry } from "./memory.ts";
import type { House } from "./model.ts";
import { HouseValidationError, parseHouse } from "./validate.ts";
import { houseForRooms } from "./zones.ts";

/**
 * Why a save was refused: it changed something outside the rooms the tablet
 * may set up ("outside"), or the merged house would not be a valid house
 * ("invalid", e.g. an id that is taken).
 */
export type FlatSaveRefusal = "outside" | "invalid";

export type FlatSaveResult =
  | { readonly ok: true; readonly house: House; readonly changed: boolean }
  | { readonly ok: false; readonly reason: FlatSaveRefusal };

/**
 * Merges what a tablet with rights for some rooms saved into the whole house.
 *
 * - `see`: the rooms the tablet sees; `part` is the house cut down to them.
 * - `setup`: the rooms in which it may place furniture, devices and notes.
 */
export function mergeRoomsSave(
  house: House,
  part: House,
  see: ReadonlySet<string>,
  setup: ReadonlySet<string>,
): FlatSaveResult {
  const mine = (roomId: string) => setup.has(roomId) && see.has(roomId);
  const refuse = (reason: FlatSaveRefusal): FlatSaveResult => ({ ok: false, reason });

  const furnitureBefore = house.apartment.furniture ?? [];
  const devicesBefore = house.household.devices;
  const furnitureSent = (part.apartment.furniture ?? []).filter((f) => mine(f.roomId));
  const devicesSent = part.household.devices.filter((d) => mine(d.roomId));

  // Something the tablet may not change keeps its id: a sofa from the shared
  // hallway cannot be moved into the flat, nor a hidden lamp taken over.
  const fixed = new Set([
    ...furnitureBefore.filter((f) => !mine(f.roomId)).map((f) => f.id),
    ...devicesBefore.filter((d) => !mine(d.roomId)).map((d) => d.id),
  ]);
  if ([...furnitureSent, ...devicesSent].some((item) => fixed.has(item.id))) {
    return refuse("outside");
  }

  // A sensor on a part the tablet does not see (houseForRooms left it out) keeps that part.
  const shown = new Map(houseForRooms(house, see).household.devices.map((d) => [d.id, d]));
  const devices = replaceIn(
    devicesBefore,
    devicesSent.map((sent) => {
      const before = devicesBefore.find((d) => d.id === sent.id);
      return before?.attachedTo !== undefined &&
        sent.attachedTo === undefined &&
        shown.get(sent.id)?.attachedTo === undefined
        ? { ...sent, attachedTo: before.attachedTo }
        : sent;
    }),
    (d) => mine(d.roomId),
  );
  const furniture = replaceIn(furnitureBefore, furnitureSent, (f) => mine(f.roomId));

  // Notes about the flat's rooms and about what stands in them, before and after.
  const ours = new Set<string>([
    ...[...setup].filter((id) => see.has(id)),
    ...[...furnitureBefore, ...devicesBefore].filter((x) => mine(x.roomId)).map((x) => x.id),
    ...[...furnitureSent, ...devicesSent].map((x) => x.id),
  ]);
  const ourNote = (entry: MemoryEntry) => ours.has(entry.about);
  const memory = replaceIn(house.memory ?? [], (part.memory ?? []).filter(ourNote), ourNote);

  const apartment = { ...house.apartment, furniture };
  if (furniture.length === 0) delete (apartment as { furniture?: unknown }).furniture;
  const merged: { -readonly [K in keyof House]: House[K] } = {
    ...house,
    apartment,
    household: { ...house.household, devices },
    memory,
  };
  if (memory.length === 0) delete merged.memory;

  // Everything the tablet sees but may not change must come back as it was.
  if (canonical(roundTrip(houseForRooms(merged, see))) !== canonical(roundTrip(part))) {
    return refuse("outside");
  }
  try {
    parseHouse(merged);
  } catch (error) {
    if (error instanceof HouseValidationError) return refuse("invalid");
    throw error;
  }
  return { ok: true, house: merged, changed: canonical(merged) !== canonical(house) };
}

/**
 * The list with the items `owned` replaced by `sent`: kept items in their
 * place, removed ones dropped, new ones at the end.
 */
function replaceIn<T extends { readonly id: string }>(
  before: readonly T[],
  sent: readonly T[],
  owned: (item: T) => boolean,
): T[] {
  const byId = new Map(sent.map((item) => [item.id, item]));
  const kept = before.flatMap((item) => {
    if (!owned(item)) return [item];
    const now = byId.get(item.id);
    return now ? [now] : [];
  });
  const known = new Set(kept.map((item) => item.id));
  return [...kept, ...sent.filter((item) => !known.has(item.id))];
}

/** The house as it comes back from its IFCX layers, so both sides are compared alike. */
function roundTrip(house: House): House {
  return ifcxToHouse(Object.values(houseToIfcx(house)));
}

/** JSON with sorted keys, and lists of parts with ids sorted by id: equal houses give equal text. */
function canonical(value: unknown): string {
  return JSON.stringify(sorted(value));
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map(sorted);
    const withIds = items.every(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as { id?: unknown }).id === "string",
    );
    return withIds && items.length > 1
      ? [...items].sort((a, b) => (a as { id: string }).id.localeCompare((b as { id: string }).id))
      : items;
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, sorted(v)]),
    );
  }
  return value;
}
