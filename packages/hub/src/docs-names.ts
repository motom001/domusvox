/**
 * The documents the DomusVox server keeps for the pages (#685), by name. Kept
 * apart from docs.ts so pages in the browser can use the names too.
 */
import { isHomeId } from "@domusvox/core";
import type { Role } from "./tablets.ts";

/** Where a document belongs, and the role saving it needs. */
export interface DocKind {
  readonly scope: "all" | "home" | "own";
  /** "switch" for what people change in daily use, e.g. laundry mode. */
  readonly save: Role;
}

/** The documents the server keeps. */
export const DOCS = {
  /** The contact directory (#666), for all homes. */
  contacts: { scope: "all", save: "setup" },
  /** Which data sources the setup assistant asks (#91, #299). */
  sources: { scope: "all", save: "setup" },
  /** The packages installed on every device: catalogue entries, no archives (#685). */
  packages: { scope: "all", save: "setup" },
  /** One person's or tablet's own settings: language, look, favourites (#685), at /api/me/prefs. */
  prefs: { scope: "own", save: "view" },
  /** Built-in packages someone said no to. */
  "packages-declined": { scope: "all", save: "setup" },
  /** The openPlan3D project of a home (#676). */
  openplan3d: { scope: "home", save: "setup" },
  /** Smart home devices someone said "later" to (#13). */
  "devices-later": { scope: "all", save: "setup" },
  /** Rooms in laundry mode (#229). */
  laundry: { scope: "home", save: "switch" },
} as const satisfies Record<string, DocKind>;

export type DocName = keyof typeof DOCS;

export function isDocName(name: unknown): name is DocName {
  return typeof name === "string" && Object.hasOwn(DOCS, name);
}

/** Where a document is: its name, and its home unless it is for all homes. */
export interface DocPlace {
  readonly name: DocName;
  readonly home?: string | undefined;
  /** For one person's or tablet's own documents: a hash of who it is. */
  readonly owner?: string | undefined;
}

/** The document a path names, or undefined if the path is not one. */
export function docPlaceOf(path: string): DocPlace | "unknown" | undefined {
  const all = /^\/api\/docs\/([^/]+)$/u.exec(path);
  const home = /^\/api\/homes\/([^/]+)\/docs\/([^/]+)$/u.exec(path);
  if (!all && !home) return undefined;
  const name = all ? all[1] : home?.[2];
  if (!isDocName(name)) return "unknown";
  const kind: DocKind = DOCS[name];
  if (all) return kind.scope === "all" ? { name } : "unknown";
  const homeId = home?.[1];
  return kind.scope === "home" && isHomeId(homeId) ? { name, home: homeId } : "unknown";
}

/** Where a person or tablet keeps its own settings. */
export const PREFS_PATH = "/api/me/prefs";

/** The role reading (view) or saving a document needs; undefined for other paths. */
export function docRole(method: string, path: string): Role | undefined {
  // Everyone's own settings: anyone this server knows may read and keep their own.
  if (path === PREFS_PATH) return "view";
  const place = docPlaceOf(path);
  if (place === undefined) return undefined;
  if (method === "GET" || method === "HEAD" || place === "unknown") return "view";
  return DOCS[place.name].save;
}
