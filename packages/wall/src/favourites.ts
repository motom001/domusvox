import { createContext } from "preact";

/**
 * The favourites of this tablet (#332): a few devices shown as large buttons
 * at the top of Home, per home. With a DomusVox server they follow the
 * signed-in person, or stay with this tablet (prefs.ts).
 */
const STORAGE_KEY = "domusvox.favourites";

type Stored = Readonly<Record<string, readonly string[]>>;

function read(storage: Pick<Storage, "getItem">): Stored {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) ?? "{}") as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).map(([home, ids]) => [
        home,
        Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [],
      ]),
    );
  } catch {
    return {};
  }
}

/** The favourite device ids of one home, in the order they were added. */
export function loadFavourites(homeId: string, storage: Pick<Storage, "getItem">): string[] {
  return [...(read(storage)[homeId] ?? [])];
}

/** Adds the device to the favourites of a home, or takes it away again. Returns the new list. */
export function toggleFavourite(
  homeId: string,
  deviceId: string,
  storage: Pick<Storage, "getItem" | "setItem">,
): string[] {
  const all = read(storage);
  const now = all[homeId] ?? [];
  const next = now.includes(deviceId) ? now.filter((id) => id !== deviceId) : [...now, deviceId];
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ ...all, [homeId]: next }));
  } catch {
    // Storage blocked: the favourites last for this visit only.
  }
  return next;
}

export interface FavouritesValue {
  readonly ids: readonly string[];
  readonly toggle: (deviceId: string) => void;
}

/** Favourites of the shown home; without a provider there are none and no star shows. */
export const FavouritesContext = createContext<FavouritesValue | undefined>(undefined);
