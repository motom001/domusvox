import { parseContacts, type Contact } from "@domusvox/core";
import { SyncedDoc } from "../server-docs.ts";

/**
 * The person's contact directory, for all homes: the grid operator, the
 * management, the electrician … A home only names which of them it uses in
 * which role (house.contacts) and keeps a copy to call.
 *
 * With a DomusVox server it is kept there, so every device has the same
 * directory (#685); this browser keeps a copy under the key it always had.
 */
const KEY = "domusvox.contacts";

/** Both directories in one: every contact of either, this browser's where both have it. */
export function mergeContacts(server: readonly Contact[], mine: readonly Contact[]): Contact[] {
  const own = new Map(mine.map((c) => [c.id, c]));
  return [
    ...server.map((c) => own.get(c.id) ?? c),
    ...mine.filter((c) => !server.some((s) => s.id === c.id)),
  ];
}

export const contactsDoc = new SyncedDoc<Contact[]>({
  name: "contacts",
  key: KEY,
  parse: parseContacts,
  empty: [],
  merge: mergeContacts,
});

export function loadContacts(): Contact[] {
  return contactsDoc.load();
}

export function saveContacts(directory: readonly Contact[]): void {
  void contactsDoc.save([...directory]);
}
