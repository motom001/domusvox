import type { House } from "@domusvox/core";
import { suggestedRoom } from "@domusvox/homey";
import type { HubDevice } from "@domusvox/hub";

/** A device of the smart home that has no room in the house yet, and where it may be. */
export interface NewDevice {
  readonly device: HubDevice;
  /** The room its zone or name suggests, if any. */
  readonly roomId?: string;
}

const SEEN_KEY = "domusvox.devices.later";

/** The devices someone said "later" to: they are not asked about again (#13). */
export function loadLater(): ReadonlySet<string> {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    const ids: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

export function saveLater(ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...ids]));
  } catch {
    // Not kept: asked again on the next visit.
  }
}

/**
 * Devices the smart home knows that have no room yet and nobody said "later"
 * to (#13), with a suggested room where its zone has the name of a room.
 * Never dropped silently: the Workbench lists every device without a room.
 */
export function newDevices(
  house: House,
  devices: readonly HubDevice[],
  later: ReadonlySet<string>,
): NewDevice[] {
  const placed = new Set(house.household.devices.map((d) => d.id));
  return devices
    .filter((d) => !placed.has(d.id) && !later.has(d.id))
    .map((device) => {
      const roomId = suggestedRoom(house, device);
      return roomId === undefined ? { device } : { device, roomId };
    });
}
