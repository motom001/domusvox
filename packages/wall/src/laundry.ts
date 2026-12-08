import { createContext } from "preact";
import { roomClimate, type DeviceStates, type House } from "@domusvox/core";

/**
 * Laundry mode (#229, Mara): one tap in a room says "laundry dries here".
 * For a day DomusVox then watches that room more closely: humidity and
 * temperature from its sensors and its window contacts. It ends by itself
 * after a day, or with another tap. Kept on this tablet, per home.
 */
const STORAGE_KEY = "domusvox.laundry";
/** How long laundry mode lasts unless someone ends it. */
export const LAUNDRY_MS = 24 * 60 * 60_000;
/** From this humidity on, the drying room wants air (a little below the bathroom's 70 %). */
export const LAUNDRY_HUMID = 65;
/** Below this temperature with a window open, the room cools down too far. */
export const LAUNDRY_COLD = 16;

type Stored = Readonly<Record<string, Readonly<Record<string, number>>>>;

function read(storage: Pick<Storage, "getItem">): Stored {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) ?? "{}") as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Stored)
      : {};
  } catch {
    return {};
  }
}

/** The rooms of a home in laundry mode now, with the time it ends (ms since 1970). */
export function loadLaundry(
  homeId: string,
  storage: Pick<Storage, "getItem">,
  now: number,
): Map<string, number> {
  const rooms = read(storage)[homeId] ?? {};
  return new Map(
    Object.entries(rooms).filter(
      (entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] > now,
    ),
  );
}

/** Turns laundry mode on for a day, or off. Returns the rooms in laundry mode afterwards. */
export function toggleLaundry(
  homeId: string,
  roomId: string,
  storage: Pick<Storage, "getItem" | "setItem">,
  now: number,
): Map<string, number> {
  const rooms = loadLaundry(homeId, storage, now);
  if (rooms.has(roomId)) rooms.delete(roomId);
  else rooms.set(roomId, now + LAUNDRY_MS);
  try {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...read(storage), [homeId]: Object.fromEntries(rooms) }),
    );
  } catch {
    // Storage blocked: the mode lasts for this visit only.
  }
  return rooms;
}

export type LaundryHint =
  | { readonly kind: "closeWindow"; readonly roomId: string; readonly celsius: number }
  | { readonly kind: "airNow"; readonly roomId: string; readonly humidity: number }
  | { readonly kind: "drying"; readonly roomId: string; readonly until: number };

/**
 * What a drying room needs now, one hint per room: close the window when it
 * gets cold with the window open, air when it gets humid, else just that the
 * laundry dries and until when.
 */
export function laundryHints(
  house: House,
  states: DeviceStates,
  rooms: ReadonlyMap<string, number>,
): LaundryHint[] {
  const hints: LaundryHint[] = [];
  for (const [roomId, until] of rooms) {
    if (!house.apartment.rooms.some((r) => r.id === roomId)) continue;
    const climate = roomClimate(house, states, roomId);
    const windowOpen = house.household.devices.some((d) => {
      const s = states.get(d.id);
      return d.roomId === roomId && d.kind === "window" && s?.kind === "contact" && s.open;
    });
    if (windowOpen && climate.celsius !== undefined && climate.celsius < LAUNDRY_COLD) {
      hints.push({ kind: "closeWindow", roomId, celsius: climate.celsius });
    } else if (!windowOpen && climate.humidity !== undefined && climate.humidity >= LAUNDRY_HUMID) {
      hints.push({ kind: "airNow", roomId, humidity: climate.humidity });
    } else {
      hints.push({ kind: "drying", roomId, until });
    }
  }
  return hints;
}

export interface LaundryValue {
  readonly rooms: ReadonlyMap<string, number>;
  readonly toggle: (roomId: string) => void;
}

/** Laundry mode of the shown home; without a provider the room panel offers no switch. */
export const LaundryContext = createContext<LaundryValue | undefined>(undefined);
