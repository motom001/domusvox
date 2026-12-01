import type { HomeIndex } from "@domusvox/core";

/**
 * Which home in this browser shows the devices of the smart home (#47). Until
 * the person chooses, it is the open home. Kept in this browser, like the homes.
 */
const KEY = "domusvox.homey.home";

export function storedConnectedHome(): string | null | undefined {
  try {
    const value = localStorage.getItem(KEY);
    // "" means: no home is connected.
    return value === null ? undefined : value === "" ? null : value;
  } catch {
    return undefined;
  }
}

/** The id of the connected home, or undefined when none is. */
export function connectedHomeId(index: HomeIndex): string | undefined {
  const stored = storedConnectedHome();
  if (stored === null) return undefined;
  if (stored && index.homes.some((h) => h.id === stored)) return stored;
  return index.active;
}

export function setConnectedHome(id: string | null): void {
  try {
    localStorage.setItem(KEY, id ?? "");
  } catch {
    // Storage blocked: the choice lasts for this visit only.
  }
}
