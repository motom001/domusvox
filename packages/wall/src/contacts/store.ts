import { parseContacts, type Contact } from "@domusvox/core";

/**
 * The person's contact directory, for all homes of this browser: the grid
 * operator, the management, the electrician … A home only names which of
 * them it uses in which role (house.contacts) and keeps a copy to call.
 */
const KEY = "domusvox.contacts";

export function loadContacts(): Contact[] {
  try {
    return parseContacts(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export function saveContacts(directory: readonly Contact[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(directory));
  } catch {
    // Storage blocked: the directory lasts for this visit only.
  }
}
