import { parseContacts, type Contact } from "@domusvox/core";
import type { WantedPackage } from "./packages/archive.ts";
import { SyncedDoc } from "./server-docs.ts";

/**
 * The documents every device shares through the DomusVox server (#685), each
 * with its copy in this browser under the key it always had. Kept apart from
 * the pages that use them, so every page can bring them up to date at its
 * start (syncSharedDocs) without loading those pages.
 */

const strings = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
const union = (server: readonly string[], mine: readonly string[]) => [
  ...new Set([...server, ...mine]),
];

/** Both directories in one: every contact of either, this browser's where both have it. */
export function mergeContacts(server: readonly Contact[], mine: readonly Contact[]): Contact[] {
  const own = new Map(mine.map((c) => [c.id, c]));
  return [
    ...server.map((c) => own.get(c.id) ?? c),
    ...mine.filter((c) => !server.some((s) => s.id === c.id)),
  ];
}

/** The contact directory (#666), for all homes. */
export const contactsDoc = new SyncedDoc<Contact[]>({
  name: "contacts",
  key: "domusvox.contacts",
  parse: parseContacts,
  empty: [],
  merge: mergeContacts,
});

/** Which data sources the setup assistant asks (#91); checked by setup/sources.ts. */
export const sourcesDoc = new SyncedDoc<unknown>({
  name: "sources",
  key: "domusvox.sources",
  parse: (raw) => raw,
  empty: null,
});

/** Bundled packages someone removed on purpose. */
export const declinedDoc = new SyncedDoc<string[]>({
  name: "packages-declined",
  key: "domusvox.packages.declined",
  parse: strings,
  empty: [],
  merge: union,
});

/** Smart home devices someone said "later" to (#13). */
export const laterDoc = new SyncedDoc<string[]>({
  name: "devices-later",
  key: "domusvox.devices.later",
  parse: strings,
  empty: [],
  merge: union,
});

/** The packages every device installs (#685): catalogue entries, the archives stay where they are. */
export const packagesDoc = new SyncedDoc<WantedPackage[]>({
  name: "packages",
  key: "domusvox.packages.wanted",
  parse: (raw) =>
    Array.isArray(raw)
      ? (raw as Partial<WantedPackage>[]).filter(
          (w): w is WantedPackage =>
            typeof w.package?.id === "string" && typeof w.version?.sha256 === "string",
        )
      : [],
  empty: [],
  merge: (server, mine) => [
    ...server.filter((s) => !mine.some((m) => m.package.id === s.package.id)),
    ...mine,
  ],
});

const projects = new Map<string, SyncedDoc<unknown>>();

/** openPlan3D's own project of a home (#195), with furniture and materials. */
export function openPlanDoc(homeId: string): SyncedDoc<unknown> {
  let doc = projects.get(homeId);
  if (!doc) {
    doc = new SyncedDoc<unknown>({
      name: "openplan3d",
      home: homeId,
      key: `domusvox.openplan3d.project.${homeId}`,
      parse: (raw) => raw,
      empty: null,
    });
    projects.set(homeId, doc);
  }
  return doc;
}

/** Brings every shared document up to date, those of the open home too. */
export async function syncSharedDocs(homeId: string | undefined): Promise<void> {
  await Promise.all(
    [
      contactsDoc,
      sourcesDoc,
      declinedDoc,
      laterDoc,
      ...(homeId === undefined ? [] : [openPlanDoc(homeId)]),
    ].map((doc) => doc.sync().catch(() => "none")),
  );
}
