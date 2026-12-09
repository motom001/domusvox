/**
 * Who to call (#666): emergency and service contacts of a home.
 *
 * Many homes share the same people to call: the grid operator's fault line,
 * the property management, the electrician of the family. So contacts are
 * kept once, in a directory of the person (as companies in Ablago), and a
 * home only says which of them it uses and in which role. The home keeps a
 * copy of name and phone with each role, so the box sticker shows them on a
 * phone that has only the house, and a contact deleted from the directory
 * stays in the homes that use it.
 */
import type { House } from "./model.ts";

/** The roles a contact has in a home, in the order they are shown. */
export const CONTACT_ROLES = [
  "grid_operator",
  "electrician",
  "management",
  "caretaker",
  "landlord",
  "gas_emergency",
  "water_emergency",
  "heating",
  "other",
] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number];

export const CONTACT_KINDS = ["company", "person"] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

/** One entry of the directory, for all homes. */
export interface Contact {
  /** Stable and safe in keys: [a-z0-9-], at most 40 characters. */
  readonly id: string;
  readonly kind: ContactKind;
  readonly name: string;
  readonly phone?: string;
  readonly email?: string;
}

/** A contact in one role of one home, with a copy of what is needed to call. */
export interface HouseContact {
  readonly contactId: string;
  readonly role: ContactRole;
  readonly kind: ContactKind;
  readonly name: string;
  readonly phone?: string;
  readonly email?: string;
}

const ID_PATTERN = /^[a-z0-9-]{1,40}$/;
export const MAX_CONTACT_NAME = 80;
const MAX_PHONE = 40;
const MAX_EMAIL = 120;

export function isContactRole(role: unknown): role is ContactRole {
  return typeof role === "string" && (CONTACT_ROLES as readonly string[]).includes(role);
}

function isKind(kind: unknown): kind is ContactKind {
  return typeof kind === "string" && (CONTACT_KINDS as readonly string[]).includes(kind);
}

function tidy(text: string, max: number): string {
  return (
    text
      // eslint-disable-next-line no-control-regex -- control characters are exactly what goes
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max)
      .trim()
  );
}

/** A phone number as typed, kept to digits, spaces, "+", "/", "-", "(", ")" and ".". */
export function cleanPhone(phone: string): string {
  return tidy(phone.replace(/[^0-9+/\-(). ]/g, ""), MAX_PHONE);
}

/** The link that dials a number, or undefined when it holds too few digits to call. */
export function phoneHref(phone: string | undefined): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/[^0-9+]/g, "").replace(/(?!^)\+/g, "");
  return digits.replace("+", "").length >= 3 ? `tel:${digits}` : undefined;
}

/** A contact with tidy fields; undefined when it has no name or id. */
export function cleanContact(input: {
  readonly id: string;
  readonly kind: ContactKind;
  readonly name: string;
  readonly phone?: string | undefined;
  readonly email?: string | undefined;
}): Contact | undefined {
  const name = tidy(input.name, MAX_CONTACT_NAME);
  if (!ID_PATTERN.test(input.id) || !name || !isKind(input.kind)) return undefined;
  const phone = input.phone ? cleanPhone(input.phone) : "";
  const email = input.email ? tidy(input.email, MAX_EMAIL) : "";
  return {
    id: input.id,
    kind: input.kind,
    name,
    ...(phone ? { phone } : {}),
    ...(email ? { email } : {}),
  };
}

/** The directory as stored; entries that cannot be read are left out. */
export function parseContacts(raw: unknown): Contact[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.flatMap((entry: unknown): Contact[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const { id, kind, name, phone, email } = entry as Record<string, unknown>;
    if (typeof id !== "string" || typeof name !== "string" || !isKind(kind)) return [];
    const contact = cleanContact({
      id,
      kind,
      name,
      phone: typeof phone === "string" ? phone : undefined,
      email: typeof email === "string" ? email : undefined,
    });
    if (!contact || seen.has(contact.id)) return [];
    seen.add(contact.id);
    return [contact];
  });
}

/** A new id for the directory: "contact-" and six random characters. */
export function newContactId(
  directory: readonly Contact[],
  random: () => number = Math.random,
): string {
  for (;;) {
    const id = `contact-${Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, "0")}`;
    if (!directory.some((c) => c.id === id)) return id;
  }
}

/** Adds a contact to the directory, or replaces the one with its id. */
export function putContact(directory: readonly Contact[], contact: Contact): Contact[] {
  const at = directory.findIndex((c) => c.id === contact.id);
  if (at < 0) return [...directory, contact];
  return directory.map((c, i) => (i === at ? contact : c));
}

export function removeContact(directory: readonly Contact[], id: string): Contact[] {
  return directory.filter((c) => c.id !== id);
}

function copyOf(contact: Contact, role: ContactRole): HouseContact {
  return {
    contactId: contact.id,
    role,
    kind: contact.kind,
    name: contact.name,
    ...(contact.phone ? { phone: contact.phone } : {}),
    ...(contact.email ? { email: contact.email } : {}),
  };
}

/** The contacts of a home, by role in the order of {@link CONTACT_ROLES}. */
export function houseContacts(house: House): readonly HouseContact[] {
  const order = (c: HouseContact) => CONTACT_ROLES.indexOf(c.role);
  return [...(house.contacts ?? [])].sort((a, b) => order(a) - order(b));
}

/** Gives a contact a role in the home; the same contact in the same role is kept once. */
export function assignContact(house: House, contact: Contact, role: ContactRole): House {
  const rest = (house.contacts ?? []).filter(
    (c) => !(c.contactId === contact.id && c.role === role),
  );
  return { ...house, contacts: [...rest, copyOf(contact, role)] };
}

/** Takes a contact out of one role of the home; the directory keeps it. */
export function unassignContact(house: House, contactId: string, role: ContactRole): House {
  const contacts = (house.contacts ?? []).filter(
    (c) => !(c.contactId === contactId && c.role === role),
  );
  if (contacts.length > 0) return { ...house, contacts };
  const without: { -readonly [K in keyof House]: House[K] } = { ...house };
  delete without.contacts;
  return without;
}

/**
 * Brings the home's copies up to date with the directory: a changed name or
 * number reaches every home that uses the contact. Contacts no longer in the
 * directory keep their copy. Returns the same house when nothing changed.
 */
export function refreshContacts(house: House, directory: readonly Contact[]): House {
  if (!house.contacts?.length) return house;
  const contacts = house.contacts.map((c) => {
    const now = directory.find((d) => d.id === c.contactId);
    if (!now) return c;
    const next = copyOf(now, c.role);
    if (
      next.name === c.name &&
      next.kind === c.kind &&
      next.phone === c.phone &&
      next.email === c.email
    )
      return c;
    return next;
  });
  return contacts.every((c, i) => c === house.contacts?.[i]) ? house : { ...house, contacts };
}
