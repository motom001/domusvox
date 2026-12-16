/**
 * Every page starts from what the DomusVox server has (#685), so every device
 * shows the same homes and the same house.
 *
 * - Homes on the server that this browser does not know yet are added.
 * - The open home takes the newest house of the server's main line, unless it
 *   has it already.
 * - A house this browser changed while the server did not see it (offline, or
 *   kept before there was a server) is sent now; so is every other home the
 *   server does not have yet. If the server moved on in the
 *   meantime, this browser's house is kept as a version and the newest is taken
 *   (keepAndTake), so nothing is lost and nothing is replaced unseen.
 *
 * Without a server (the demo, GitHub Pages) nothing changes. A tablet with
 * rights per zone takes its cut-down home as before (takeZoneHome).
 */
import { activeHome, adoptHome, type House } from "@domusvox/core";
import type { Me } from "@domusvox/hub";
import {
  houseHash,
  keepAndTake,
  forgetOnServer,
  mirrorToServer,
  rememberBase,
  serverBase,
  serverHomes,
  serverHouse,
  writeHouse,
} from "./server-versions.ts";
import { syncPackages } from "../packages/server-packages.ts";
import { syncPrefs } from "../prefs.ts";
import { syncSharedDocs } from "../shared-docs.ts";
import { forgottenHomes, loadHomes, saveHomes, setForgottenHomes, setupKey } from "./store.ts";
import { takeZoneHome } from "./zone-home.ts";

/** The house this browser keeps for a home, if any. */
function localHouse(homeId: string): House | undefined {
  try {
    const stored = JSON.parse(localStorage.getItem(setupKey(homeId)) ?? "null") as {
      house?: House;
    } | null;
    return stored?.house;
  } catch {
    return undefined;
  }
}

export async function takeServerHomes(me: Me, now = () => new Date().toISOString()): Promise<void> {
  if (!me.unlockedUntil && me.tablet?.scope) {
    await takeZoneHome(me, now);
    return;
  }
  if (!me.server) return;
  const homes = await serverHomes();
  if (!homes) return;

  let index = loadHomes();
  // Homes deleted here leave the server's list too.
  const forgotten = forgottenHomes();
  const left = [];
  for (const id of forgotten) if (!(await forgetOnServer(id))) left.push(id);
  setForgottenHomes(left);
  const before = index.active;
  const gone = new Set([...(index.removed ?? []).map((h) => h.id), ...forgotten]);
  for (const home of homes) {
    if (index.homes.some((h) => h.id === home.id) || gone.has(home.id)) continue;
    index = adoptHome(index, home, now());
  }
  // A home added from the server does not take the place of the one that was open.
  if (before !== undefined) index = { ...index, active: before };
  saveHomes(index);

  const open = activeHome(index);
  // The contacts, data sources, openPlan3D's project and the rest (#685).
  await Promise.all([syncSharedDocs(open?.id), syncPrefs()]);
  // The same packages on every device; a failed download is tried again next time.
  await syncPackages().catch(() => undefined);
  // Other homes only this browser has (kept before there was a server, or a save that
  // never arrived) go to the server too, so other devices and AI assistants find them.
  for (const home of index.homes) {
    if (home.id === open?.id || homes.some((h) => h.id === home.id && h.newest)) continue;
    const house = localHouse(home.id);
    if (house) mirrorToServer(home.id, house, "device");
  }
  if (!open) return;
  const mine = localHouse(open.id);
  const newest = homes.find((h) => h.id === open.id)?.newest;
  if (!newest) {
    // Only this browser has the house: the server gets it now.
    if (mine) mirrorToServer(open.id, mine, "device");
    return;
  }
  const base = serverBase(open.id);
  const changedHere = mine !== undefined && houseHash(mine) !== base?.hash;
  try {
    if (base?.version === newest.id) {
      // The server has not moved: what changed here is sent with its parent.
      if (changedHere) mirrorToServer(open.id, mine, "device");
      return;
    }
    if (changedHere) {
      await keepAndTake(open.id, mine, newest.id);
      return;
    }
    const house = await serverHouse(open.id, newest.id);
    writeHouse(open.id, house);
    rememberBase(open.id, newest.id, house);
  } catch {
    // The server did not answer in time: this browser's house is shown until the next page.
  }
}
