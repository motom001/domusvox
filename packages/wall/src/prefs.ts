import { SyncedDoc } from "./server-docs.ts";

/**
 * Own settings that follow a person (#685): the language, the look and text
 * size, the favourites and the 3D look. On the DomusVox server they are kept
 * per signed-in person, per paired tablet, or, while nothing is paired, once
 * for every browser. The pages keep reading them from their usual places in
 * this browser; this only brings those places and the server together.
 *
 * What only fits one screen (the width of the views column, the wall tablet
 * mode, the address of openPlan3D) stays on the device.
 */
export const PERSONAL_KEYS = [
  "domusvox.language",
  "domusvox.wall.settings",
  "domusvox.favourites",
  "domusvox.house3d.look",
] as const;

type Prefs = Readonly<Partial<Record<(typeof PERSONAL_KEYS)[number], string>>>;

const COPY_KEY = "domusvox.prefs";

function parse(raw: unknown): Prefs {
  if (typeof raw !== "object" || raw === null) return {};
  const out: Partial<Record<(typeof PERSONAL_KEYS)[number], string>> = {};
  for (const key of PERSONAL_KEYS) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

export const prefsDoc = new SyncedDoc<Prefs>({
  name: "prefs",
  url: "./api/me/prefs",
  key: COPY_KEY,
  parse,
  empty: {},
  // The settings a person already has elsewhere win; this browser's fill the gaps.
  merge: (server, mine) => ({ ...mine, ...server }),
});

/** The settings as this browser has them now. */
function collect(): Prefs {
  const out: Partial<Record<(typeof PERSONAL_KEYS)[number], string>> = {};
  try {
    for (const key of PERSONAL_KEYS) {
      const value = localStorage.getItem(key);
      if (value !== null) out[key] = value;
    }
  } catch {
    // Storage blocked.
  }
  return out;
}

/** Puts the settings into their usual places in this browser. */
function apply(prefs: Prefs): void {
  try {
    for (const key of PERSONAL_KEYS) {
      const value = prefs[key];
      if (value !== undefined) localStorage.setItem(key, value);
    }
  } catch {
    // Storage blocked: the settings of this visit stay.
  }
}

/** At the start of a page: the own settings from the server, or this browser's sent there once. */
export async function syncPrefs(): Promise<void> {
  try {
    // Settings kept before there was a server copy go along the first time.
    if (localStorage.getItem(COPY_KEY) === null) {
      const now = collect();
      if (Object.keys(now).length > 0) localStorage.setItem(COPY_KEY, JSON.stringify(now));
    }
  } catch {
    return;
  }
  await prefsDoc.sync().catch(() => "none");
  apply(prefsDoc.load());
}

/** After a setting changed in this browser: the server gets it too. */
export function notePrefs(): void {
  prefsDoc.saveQuietly({ ...prefsDoc.load(), ...collect() }, 1000);
}
