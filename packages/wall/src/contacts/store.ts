import type { Contact } from "@domusvox/core";
import { contactsDoc } from "../shared-docs.ts";

/**
 * The person's contact directory, for all homes: the grid operator, the
 * management, the electrician … A home only names which of them it uses in
 * which role (house.contacts) and keeps a copy to call.
 *
 * With a DomusVox server it is kept there, so every device has the same
 * directory (#685); this browser keeps a copy under the key it always had.
 */
export { contactsDoc, mergeContacts } from "../shared-docs.ts";

export function loadContacts(): Contact[] {
  return contactsDoc.load();
}

export function saveContacts(directory: readonly Contact[]): void {
  void contactsDoc.save([...directory]);
}
