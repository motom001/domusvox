/**
 * Which topics this device shows (#502, D65): the house's topics for
 * everyone, read from the open home, plus the ones switched on only on this
 * device. Pages ask here, so the views column, Home and the floor plan
 * editor agree.
 */
import {
  allTopics,
  houseTopics,
  parseTopicIds,
  setHouseTopics,
  shownTopics,
  topicsInUse,
  viewShown,
  type House,
  type Topic,
} from "@domusvox/core";
import { currentHome } from "./homes/store.ts";
import type { PackageRecord } from "./packages/archive.ts";
import { listInstalled } from "./packages/store.ts";
import { loadOwnHouse, loadSetup, saveSetup } from "./setup/state.ts";

let fromPackages: readonly Topic[] = [];

/** Takes the topics the installed packages bring, such as Garden (#494). */
export function setPackageTopics(records: readonly PackageRecord[]): void {
  fromPackages = records.flatMap((record) => record.manifest.topics ?? []);
}

/** Reads the installed packages once more; without storage the built-in topics stay. */
export async function loadPackageTopics(): Promise<void> {
  try {
    setPackageTopics(await listInstalled());
  } catch {
    // The built-in topics are enough to go on.
  }
}

/** All topics known here: the built-in ones, then those installed packages bring (#494). */
export function knownTopics(): Topic[] {
  return allTopics(fromPackages);
}

const mineKey = (homeId: string) => `domusvox.topics.mine.${homeId}`;

/** The topics switched on only on this device for the open home. */
export function myTopics(): string[] {
  const home = currentHome();
  if (!home) return [];
  try {
    return parseTopicIds(JSON.parse(localStorage.getItem(mineKey(home.id)) ?? "[]"));
  } catch {
    return [];
  }
}

export function setMyTopics(ids: readonly string[]): void {
  const home = currentHome();
  if (!home) return;
  try {
    if (ids.length === 0) localStorage.removeItem(mineKey(home.id));
    else localStorage.setItem(mineKey(home.id), JSON.stringify(ids));
  } catch {
    // Not kept; the choice holds for this visit.
  }
}

/** The open home's house, or none (no home yet, or one that cannot be read). */
function ownHouse(): House | undefined {
  const own = loadOwnHouse();
  return own.kind === "mine" ? own.house : undefined;
}

/** Whether the open home has a house to keep topics for everyone in. */
export function hasOwnHouse(): boolean {
  return ownHouse() !== undefined;
}

/** The topics for everyone in the open home. */
export function topicsForEveryone(): readonly string[] {
  const house = ownHouse();
  return house ? houseTopics(house) : [];
}

/** The topics in use in the open home (something entered for them). */
export function topicsUsed(): readonly string[] {
  const house = ownHouse();
  return house ? topicsInUse(house, knownTopics()) : [];
}

/** The topics shown on this device. */
export function shownHere(): Topic[] {
  const known = knownTopics();
  const house = ownHouse();
  const mine = myTopics();
  if (!house) return known.filter((t) => mine.includes(t.id));
  return shownTopics(house, mine, known);
}

/** Whether a view of the Workbench or Home is shown here (views of a topic only with it). */
export function viewShownHere(view: string): boolean {
  return viewShown(view, shownHere(), knownTopics());
}

/** Keeps the topics for everyone in the house; a version records the change. */
export function saveTopicsForEveryone(ids: readonly string[]): boolean {
  const state = loadSetup();
  const house = ownHouse();
  if (!house) return false;
  saveSetup({ ...state, house: setHouseTopics(house, ids, knownTopics()) }, "topics");
  return true;
}
