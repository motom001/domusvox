/**
 * The house memory (#405, #406): what the house should remember about a room,
 * a device, a building part or itself. Maintenance with an interval, links to
 * documents (a manual, a warranty, a photo) and short notes.
 *
 * Documents are never copied into the house: an entry links to a web address
 * or to a folder or document in Ablago, the self-hosted filing system that is
 * DomusVox's partner for documents (docs/concept/15-house-memory.md).
 *
 * Dates are calendar days as "YYYY-MM-DD", without a time or a time zone:
 * "the heating was serviced on 3 March" is a day, not an instant.
 */
import { modulesOn, type ModuleKind } from "./electrical.ts";
import type { DeviceKind, House, LocalizedName, RoomUse } from "./model.ts";

/** An entry about the whole house rather than one part of it. */
export const WHOLE_HOUSE = "house";

/** What kind of document a link points to. */
export const DOCUMENT_KINDS = [
  "manual",
  "datasheet",
  "warranty",
  "invoice",
  "contract",
  "photo",
  "other",
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/**
 * Where a document is: a web address, a folder (and maybe one document) in
 * Ablago, or a photo kept on the DomusVox server at home (#410), named by
 * the server's id for it.
 */
export type DocumentTarget =
  | { readonly url: string }
  | { readonly ablago: { readonly folderId: string; readonly documentId?: string } }
  | { readonly photo: string };

/** One time a maintenance was done. */
export interface MaintenanceDone {
  readonly date: string;
  readonly note?: string;
  /** The proof, e.g. the invoice of the heating engineer in Ablago. */
  readonly proof?: DocumentTarget;
}

interface EntryBase {
  readonly id: string;
  /** The id of the room, device, piece of furniture, opening, wall or floor; "house" for the whole house. */
  readonly about: string;
  readonly title: LocalizedName;
}

/** Something to do again and again, e.g. "Check the smoke alarms" every 12 months. */
export interface Maintenance extends EntryBase {
  readonly kind: "maintenance";
  readonly everyMonths: number;
  /** When it was done, oldest first. Empty: not known, so it counts as due. */
  readonly done: readonly MaintenanceDone[];
}

/** A link to a manual, data sheet, warranty, invoice, contract or photo. */
export interface DocumentLink extends EntryBase {
  readonly kind: "document";
  readonly documentKind: DocumentKind;
  readonly target: DocumentTarget;
}

/** A short note, e.g. "Water pipe runs 30 cm left of the socket". */
export interface Note extends EntryBase {
  readonly kind: "note";
  readonly text: LocalizedName;
  readonly date: string;
}

/**
 * What is known about a device or appliance (device life story): maker and
 * model, when it was bought or put in, until when the warranty runs. Every
 * field is optional; one per part is enough.
 */
export interface PartFacts extends EntryBase {
  readonly kind: "facts";
  readonly maker?: string;
  readonly model?: string;
  /** When it was bought or put in, YYYY-MM-DD. */
  readonly installed?: string;
  /** The last day of the warranty, YYYY-MM-DD. */
  readonly warrantyUntil?: string;
}

export type MemoryEntry = Maintenance | DocumentLink | Note | PartFacts;
export const MEMORY_ENTRY_KINDS = ["maintenance", "document", "note", "facts"] as const;

/** Due: the date has come or was never known. Soon: within SOON_DAYS. */
export type MaintenanceStatus = "due" | "soon" | "ok";
export const SOON_DAYS = 30;

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar day written as YYYY-MM-DD. */
export function isDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = DAY_PATTERN.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** The calendar day of a moment in the place's own time, as YYYY-MM-DD. */
export function dayOf(moment: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(moment.getFullYear())}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;
}

const toUtc = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1);
};

/** Adds whole months; the 31st becomes the last day of a shorter month. */
export function addMonths(day: string, months: number): string {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/** Days from one day to another; negative if the second lies before the first. */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

/** The last time it was done, if ever. */
export function lastDone(entry: Maintenance): MaintenanceDone | undefined {
  return [...entry.done].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
}

/** When it is due next; undefined if it was never done (then it is due now). */
export function nextDue(entry: Maintenance): string | undefined {
  const last = lastDone(entry);
  return last ? addMonths(last.date, entry.everyMonths) : undefined;
}

export function maintenanceStatus(entry: Maintenance, today: string): MaintenanceStatus {
  const next = nextDue(entry);
  if (next === undefined) return "due";
  const days = daysBetween(today, next);
  if (days <= 0) return "due";
  return days <= SOON_DAYS ? "soon" : "ok";
}

export function memoryOf(house: House): readonly MemoryEntry[] {
  return house.memory ?? [];
}

/** The entries about one part of the house (or "house"), in the order they were added. */
export function memoryAbout(house: House, about: string): MemoryEntry[] {
  return memoryOf(house).filter((entry) => entry.about === about);
}

/** The ids an entry in a room is about: the room and everything in it. */
export function partsInRoom(house: House, roomId: string): Set<string> {
  const ids = new Set<string>([roomId]);
  for (const device of house.household.devices) if (device.roomId === roomId) ids.add(device.id);
  for (const item of house.apartment.furniture ?? []) if (item.roomId === roomId) ids.add(item.id);
  for (const wall of house.apartment.walls ?? [])
    if (wall.roomIds.includes(roomId)) ids.add(wall.id);
  for (const opening of house.apartment.openings ?? []) {
    if (opening.roomIds.includes(roomId)) ids.add(opening.id);
  }
  for (const board of house.electrical?.boards ?? [])
    if (board.roomId === roomId) ids.add(board.id);
  return ids;
}

/** Everything the house remembers about a room and what is in it. */
export function memoryInRoom(house: House, roomId: string): MemoryEntry[] {
  const ids = partsInRoom(house, roomId);
  return memoryOf(house).filter((entry) => ids.has(entry.about));
}

export interface DueMaintenance {
  readonly entry: Maintenance;
  readonly status: Exclude<MaintenanceStatus, "ok">;
  /** Undefined: never done, so due now. */
  readonly next: string | undefined;
}

/** Maintenance that is due or soon due, most urgent first. */
export function dueMaintenance(
  entries: readonly MemoryEntry[],
  today: string,
  options: { readonly includeSoon?: boolean } = {},
): DueMaintenance[] {
  const result: DueMaintenance[] = [];
  for (const entry of entries) {
    if (entry.kind !== "maintenance") continue;
    const status = maintenanceStatus(entry, today);
    if (status === "ok" || (status === "soon" && !options.includeSoon)) continue;
    result.push({ entry, status, next: nextDue(entry) });
  }
  return result.sort((a, b) => (a.next ?? "").localeCompare(b.next ?? ""));
}

const withMemory = (house: House, memory: readonly MemoryEntry[]): House => ({
  ...house,
  memory,
});

/** Adds an entry, or replaces the one with the same id. */
export function putMemoryEntry(house: House, entry: MemoryEntry): House {
  const memory = memoryOf(house);
  const at = memory.findIndex((e) => e.id === entry.id);
  return withMemory(
    house,
    at < 0 ? [...memory, entry] : memory.map((e, i) => (i === at ? entry : e)),
  );
}

export function removeMemoryEntry(house: House, id: string): House {
  return withMemory(
    house,
    memoryOf(house).filter((e) => e.id !== id),
  );
}

/** Notes that a maintenance was done; the next date follows from it. */
export function markMaintenanceDone(house: House, id: string, done: MaintenanceDone): House {
  return withMemory(
    house,
    memoryOf(house).map((e) =>
      e.id === id && e.kind === "maintenance" ? { ...e, done: [...e.done, done] } : e,
    ),
  );
}

/** A new id for an entry, unused in the house. */
export function newMemoryId(house: House, random: () => number = Math.random): string {
  const used = new Set<string>(memoryOf(house).map((e) => e.id));
  for (;;) {
    const id = `memory-${Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, "0")}`;
    if (!used.has(id)) return id;
  }
}

/** Entries whose part no longer exists, e.g. after a device was removed. */
export function orphanedMemory(house: House): MemoryEntry[] {
  const ids = new Set<string>([WHOLE_HOUSE]);
  for (const f of house.building.floors) ids.add(f.id);
  for (const r of house.apartment.rooms) ids.add(r.id);
  for (const w of house.apartment.walls ?? []) ids.add(w.id);
  for (const o of house.apartment.openings ?? []) ids.add(o.id);
  for (const f of house.apartment.furniture ?? []) ids.add(f.id);
  for (const d of house.household.devices) ids.add(d.id);
  for (const b of house.electrical?.boards ?? []) ids.add(b.id);
  return memoryOf(house).filter((e) => !ids.has(e.about));
}

/**
 * A maintenance that is common for a kind of part, offered when someone adds
 * one; never set on its own. `why` names the rule or the usual advice.
 */
export interface MaintenanceSuggestion {
  readonly key: string;
  readonly title: LocalizedName;
  readonly everyMonths: number;
  readonly why: LocalizedName;
  readonly forDevice?: readonly DeviceKind[];
  readonly forFurniture?: readonly string[];
  readonly forRoom?: readonly RoomUse[];
  /** A distribution board that holds one of these modules, e.g. an RCD (#463). */
  readonly forBoardWith?: readonly ModuleKind[];
  readonly forHouse?: boolean;
}

export const MAINTENANCE_SUGGESTIONS: readonly MaintenanceSuggestion[] = [
  {
    key: "smoke-alarms",
    title: { en: "Check the smoke alarms", de: "Rauchmelder prüfen" },
    everyMonths: 12,
    why: { en: "Once a year, DIN 14676", de: "Einmal im Jahr, DIN 14676" },
    forRoom: ["bedroom", "children", "hallway", "living"],
    forHouse: true,
  },
  {
    key: "heating-service",
    title: { en: "Service the heating", de: "Heizung warten lassen" },
    everyMonths: 12,
    why: {
      en: "Once a year, as most makers ask for the warranty",
      de: "Einmal im Jahr, wie es die meisten Hersteller für die Garantie verlangen",
    },
    forHouse: true,
  },
  {
    key: "gutters",
    title: { en: "Clean the gutters", de: "Dachrinnen reinigen" },
    everyMonths: 12,
    why: { en: "Every autumn, after the leaves", de: "Jeden Herbst, nach dem Laub" },
    forHouse: true,
  },
  {
    key: "water-filter",
    title: { en: "Backwash the water filter", de: "Wasserfilter rückspülen" },
    everyMonths: 6,
    why: { en: "Every six months, DIN EN 806-5", de: "Alle sechs Monate, DIN EN 806-5" },
    forRoom: ["laundry", "storage"],
    forHouse: true,
  },
  {
    key: "window-fittings",
    title: { en: "Oil the window fittings", de: "Fensterbeschläge ölen" },
    everyMonths: 12,
    why: { en: "Once a year, makers' advice", de: "Einmal im Jahr, Rat der Hersteller" },
    forDevice: ["window"],
  },
  {
    key: "gate-check",
    title: { en: "Check the gate drive", de: "Torantrieb prüfen" },
    everyMonths: 12,
    why: { en: "Once a year, makers' advice", de: "Einmal im Jahr, Rat der Hersteller" },
    forDevice: ["gate"],
  },
  {
    key: "joints",
    title: { en: "Check the silicone joints", de: "Silikonfugen prüfen" },
    everyMonths: 12,
    why: {
      en: "Once a year, so no water gets behind the tiles",
      de: "Einmal im Jahr, damit kein Wasser hinter die Fliesen läuft",
    },
    forRoom: ["bathroom"],
    forFurniture: ["bathtub", "shower"],
  },
  {
    key: "washer-filter",
    title: { en: "Clean the lint filter", de: "Flusensieb reinigen" },
    everyMonths: 3,
    why: { en: "Every few months, makers' advice", de: "Alle paar Monate, Rat der Hersteller" },
    forFurniture: ["washerDryer"],
  },
  {
    key: "fridge-defrost",
    title: { en: "Clean the fridge drain", de: "Tauwasserablauf im Kühlschrank reinigen" },
    everyMonths: 6,
    why: { en: "Twice a year, makers' advice", de: "Zweimal im Jahr, Rat der Hersteller" },
    forFurniture: ["refrigerator"],
  },
  {
    key: "rcd-test",
    title: { en: "Press the RCD test button", de: "Prüftaste am FI-Schutzschalter drücken" },
    everyMonths: 6,
    why: {
      en: "Every six months, as the makers and VDE ask; the power goes off briefly",
      de: "Alle sechs Monate, wie Hersteller und VDE es verlangen; der Strom ist kurz weg",
    },
    forBoardWith: ["rcd", "rcbo"],
  },
];

/**
 * The suggestions that fit a part of the house, leaving out those already
 * there with the same title.
 */
export function maintenanceSuggestions(house: House, about: string): MaintenanceSuggestion[] {
  const device = house.household.devices.find((d) => d.id === about);
  const furniture = (house.apartment.furniture ?? []).find((f) => f.id === about);
  const room = house.apartment.rooms.find((r) => r.id === about);
  const board = (house.electrical?.boards ?? []).find((b) => b.id === about);
  // A window or door without a sensor gets what a window or door device would get.
  const opening = (house.apartment.openings ?? []).find((o) => o.id === about);
  const kind: DeviceKind | undefined =
    device?.kind ?? (opening ? (opening.kind === "window" ? "window" : "door") : undefined);
  const fits = (s: MaintenanceSuggestion) =>
    about === WHOLE_HOUSE
      ? s.forHouse === true
      : board
        ? modulesOn(house, board.id).some((m) => s.forBoardWith?.includes(m.kind) ?? false)
        : kind
          ? (s.forDevice?.includes(kind) ?? false)
          : furniture
            ? (s.forFurniture?.includes(furniture.category) ?? false)
            : room?.use
              ? (s.forRoom?.includes(room.use) ?? false)
              : false;
  const have = new Set(
    memoryAbout(house, about)
      .filter((e) => e.kind === "maintenance")
      .map((e) => JSON.stringify(e.title)),
  );
  return MAINTENANCE_SUGGESTIONS.filter((s) => fits(s) && !have.has(JSON.stringify(s.title)));
}

/** A web address that may be opened from the house memory: http or https only. */
export function isDocumentUrl(value: unknown): value is string {
  return typeof value === "string" && /^https?:\/\/[^\s/?#]/i.test(value) && !/\s/.test(value);
}

/** A deadline Ablago knows for a linked folder (#412): Ablago reminds of it, DomusVox only shows it. */
export interface FolderDeadline {
  readonly kind: "reminder" | "task";
  /** YYYY-MM-DD */
  readonly date: string;
  readonly text: string;
}

export interface PartDeadline extends FolderDeadline {
  /** The part whose document links to the folder. */
  readonly about: string;
  readonly folderId: string;
}

/** The Ablago folders the document links of these entries point to, each once. */
export function linkedFolders(entries: readonly MemoryEntry[]): string[] {
  const ids = new Set<string>();
  for (const entry of entries) {
    if (entry.kind === "document" && "ablago" in entry.target)
      ids.add(entry.target.ablago.folderId);
  }
  return [...ids];
}

/**
 * The Ablago deadlines to show at the parts (#412), soonest first. Only what
 * lies ahead; each deadline once, even if two links point to the folder. The
 * same thing never reminds twice: a deadline on the day a maintenance of the
 * same part is due, or on the last day of its warranty, belongs to that entry,
 * and DomusVox already shows it.
 */
export function deadlinesAtParts(
  entries: readonly MemoryEntry[],
  byFolder: ReadonlyMap<string, readonly FolderDeadline[]>,
  today: string,
): PartDeadline[] {
  const maintenanceDays = new Set<string>();
  for (const entry of entries) {
    if (entry.kind === "facts" && entry.warrantyUntil) {
      // The end of the warranty DomusVox already shows at the part.
      maintenanceDays.add(`${entry.about} ${entry.warrantyUntil}`);
    }
    if (entry.kind !== "maintenance") continue;
    const next = nextDue(entry);
    if (next) maintenanceDays.add(`${entry.about} ${next}`);
  }
  const seen = new Set<string>();
  const result: PartDeadline[] = [];
  for (const entry of entries) {
    if (entry.kind !== "document" || !("ablago" in entry.target)) continue;
    const folderId = entry.target.ablago.folderId;
    for (const deadline of byFolder.get(folderId) ?? []) {
      if (deadline.date < today) continue;
      if (maintenanceDays.has(`${entry.about} ${deadline.date}`)) continue;
      const key = `${folderId} ${deadline.date} ${deadline.text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ ...deadline, about: entry.about, folderId });
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

/** The id the DomusVox server gives a kept photo (#410): the SHA-256 of its bytes and its type. */
export function isPhotoId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}\.(jpg|png|webp)$/u.test(value);
}

/**
 * Whether the warranty still runs: "ends" within SOON_DAYS (shown calmly in
 * the room, never in the status line), "ended" after its last day.
 */
export function warrantyStatus(
  facts: PartFacts,
  today: string,
): "ok" | "ends" | "ended" | undefined {
  if (!facts.warrantyUntil) return undefined;
  const days = daysBetween(today, facts.warrantyUntil);
  if (days < 0) return "ended";
  return days <= SOON_DAYS ? "ends" : "ok";
}

/** One step in the life of a part, for its life story. */
export type LifeEvent =
  | { readonly date: string; readonly kind: "installed"; readonly entry: PartFacts }
  | { readonly date: string; readonly kind: "warrantyEnds"; readonly entry: PartFacts }
  | {
      readonly date: string;
      readonly kind: "done";
      readonly entry: Maintenance;
      readonly done: MaintenanceDone;
    }
  | { readonly date: string; readonly kind: "note"; readonly entry: Note };

/**
 * The life story of a part (device life story): when it was put in, every
 * maintenance done, every note and the end of the warranty, newest first.
 * Documents have no day and are listed beside it, not in it.
 */
export function lifeStory(house: House, about: string): LifeEvent[] {
  const events: LifeEvent[] = [];
  for (const entry of memoryAbout(house, about)) {
    if (entry.kind === "facts") {
      if (entry.installed) events.push({ date: entry.installed, kind: "installed", entry });
      if (entry.warrantyUntil) {
        events.push({ date: entry.warrantyUntil, kind: "warrantyEnds", entry });
      }
    } else if (entry.kind === "maintenance") {
      for (const done of entry.done) events.push({ date: done.date, kind: "done", entry, done });
    } else if (entry.kind === "note") {
      events.push({ date: entry.date, kind: "note", entry });
    }
  }
  return events.sort((a, b) => b.date.localeCompare(a.date));
}
