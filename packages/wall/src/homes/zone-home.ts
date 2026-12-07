/**
 * A tablet with rights per zone (#500, D66) keeps only its own home, as the
 * server hands it out: cut down to the rooms of its zones. A house this
 * browser kept from before (the whole house, other homes) is dropped, so the
 * tablet of one flat never shows another flat, even from its own storage.
 *
 * The server checks every request on its own; this is so the pages show the
 * same as the server allows.
 */
import { adoptHome, type HomeIndex } from "@domusvox/core";
import type { Me } from "@domusvox/hub";
import { serverHomes, serverHouse } from "./server-versions.ts";
import { loadHomes, saveHomes, setupKey, versionStore } from "./store.ts";

/** The home and version this browser took last, so an unchanged house is not fetched again. */
export const TAKEN_KEY = "domusvox.zones.taken";

/** Keeps only the scope's home in this browser, with the newest house the server gives it. */
export async function takeZoneHome(me: Me, now = () => new Date().toISOString()): Promise<void> {
  const scope = me.unlockedUntil ? undefined : me.tablet?.scope;
  if (!scope) return;
  const index = loadHomes();
  const others = [...index.homes, ...(index.removed ?? [])].filter((h) => h.id !== scope.home);
  for (const other of others) {
    localStorage.removeItem(setupKey(other.id));
    await versionStore()
      .removeHome(other.id)
      .catch(() => undefined);
  }
  const own: HomeIndex = {
    homes: index.homes.filter((h) => h.id === scope.home),
    active: index.active === scope.home ? scope.home : undefined,
  };
  // What this browser keeps of its own home is safe only if it came from the server, cut down.
  const fromServer = localStorage.getItem(TAKEN_KEY)?.startsWith(`${scope.home}:`) ?? false;
  const keepWhatIsSafe = () => {
    if (fromServer && own.homes.length > 0) {
      saveHomes({ ...own, active: scope.home });
      return;
    }
    localStorage.removeItem(setupKey(scope.home));
    saveHomes({ homes: [] });
  };
  const home = (await serverHomes())?.find((h) => h.id === scope.home);
  if (!home?.newest) {
    keepWhatIsSafe();
    return;
  }
  const taken = `${scope.home}:${home.newest.id}`;
  if (localStorage.getItem(TAKEN_KEY) === taken && own.homes.length > 0) {
    saveHomes({ ...own, active: scope.home });
    return;
  }
  try {
    const house = await serverHouse(home.id, home.newest.id);
    localStorage.setItem(
      setupKey(home.id),
      JSON.stringify({ step: "done", example: false, house }),
    );
    // Versions from before may hold the whole house: this tablet keeps none.
    await versionStore()
      .removeHome(home.id)
      .catch(() => undefined);
    saveHomes(adoptHome(own, home, now()));
    localStorage.setItem(TAKEN_KEY, taken);
  } catch {
    // The server did not answer in time: keep only what came from it before.
    keepWhatIsSafe();
  }
}
