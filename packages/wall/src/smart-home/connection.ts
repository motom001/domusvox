import type { HomeIndex } from "@domusvox/core";
import { homeyStatus, HomeyIntegration } from "@domusvox/homey";
import { loadHomes } from "../homes/store.ts";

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

/**
 * The smart home of the open home, if it is the connected one and the DomusVox
 * server this page came from talks to Homey; started and ready to subscribe.
 * A static copy of DomusVox (the demo on GitHub Pages) has no /api: undefined.
 */
export async function connectSmartHome(): Promise<HomeyIntegration | undefined> {
  const index = loadHomes();
  if (connectedHomeId(index) !== index.active) return undefined;
  const status = await homeyStatus({ base: "." });
  if (!status) return undefined;
  const integration = new HomeyIntegration(status, { base: "." });
  integration.start();
  return integration;
}
