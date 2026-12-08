import {
  WHOLE_HOUSE,
  dueMaintenance,
  localize,
  maintenanceStatus,
  nextDue,
  type DocumentTarget,
  type House,
  type Maintenance,
  type MemoryEntry,
  type PartFacts,
  warrantyStatus,
} from "@domusvox/core";
import { formatList, type Language, type Translate } from "../i18n/index.ts";

/** A day as people read it, e.g. "15 November 2026"; the day stays the day in every time zone. */
export function formatDay(language: Language, day: string): string {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  return new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/** When a maintenance is due, in words, with "due" or "soon" leading so it is read first. */
export function maintenanceText(
  entry: Maintenance,
  today: string,
  language: Language,
  t: Translate,
): string {
  const next = nextDue(entry);
  if (next === undefined) return t("memory.dueNever");
  const date = formatDay(language, next);
  switch (maintenanceStatus(entry, today)) {
    case "due":
      return t("memory.dueSince", { date });
    case "soon":
      return t("memory.dueSoon", { date });
    default:
      return t("memory.dueNext", { date });
  }
}

/** How often, e.g. "every 12 months". */
export function intervalText(months: number, t: Translate): string {
  return months % 12 === 0
    ? t("memory.everyYears", { count: months / 12 })
    : t("memory.everyMonths", { count: months });
}

/** The name of the part an entry is about: a room, device, piece of furniture, door or window. */
export function partName(house: House, about: string, language: Language, t: Translate): string {
  if (about === WHOLE_HOUSE) return t("memory.wholeHouse");
  const named = [
    ...house.apartment.rooms,
    ...house.household.devices,
    ...house.building.floors,
    ...(house.electrical?.boards ?? []),
  ].find((part) => part.id === about);
  if (named) return localize(named.name, language);
  const furniture = (house.apartment.furniture ?? []).find((f) => f.id === about);
  if (furniture) return furniture.category;
  const opening = (house.apartment.openings ?? []).find((o) => o.id === about);
  if (opening) return t(opening.kind === "window" ? "memory.window" : "memory.door");
  return about;
}

/** Where a kept photo is on the DomusVox server (#410). */
export function photoHref(homeId: string, photo: string): string {
  return `./api/homes/${encodeURIComponent(homeId)}/photos/${encodeURIComponent(photo)}`;
}

/**
 * Where a link leads; Ablago folders need the Ablago address, photos the
 * home they are kept for, else they cannot be opened here.
 */
export function documentHref(
  target: DocumentTarget,
  ablago: string | undefined,
  homeId?: string,
): string | undefined {
  if ("url" in target) return target.url;
  if ("photo" in target) return homeId ? photoHref(homeId, target.photo) : undefined;
  if (!ablago) return undefined;
  const base = ablago.replace(/\/+$/, "");
  return `${base}/mappen/${encodeURIComponent(target.ablago.folderId)}`;
}

const RANK = { due: 0, soon: 1, ok: 2 } as const;
const GROUP = { facts: 3, document: 4, note: 5 } as const;

/**
 * Maintenance first, the most urgent on top; then what is known about a
 * device; then documents by title; then notes, newest first.
 */
export function memoryOrder(entries: readonly MemoryEntry[], today: string): MemoryEntry[] {
  const group = (e: MemoryEntry) =>
    e.kind === "maintenance" ? RANK[maintenanceStatus(e, today)] : GROUP[e.kind];
  return [...entries].sort((a, b) => {
    const g = group(a) - group(b);
    if (g !== 0) return g;
    if (a.kind === "maintenance" && b.kind === "maintenance") {
      return (nextDue(a) ?? "").localeCompare(nextDue(b) ?? "");
    }
    if (a.kind === "note" && b.kind === "note") return b.date.localeCompare(a.date);
    return localize(a.title, "en").localeCompare(localize(b.title, "en"));
  });
}

/**
 * One calm line about the house memory (#408): what is due, with where, or
 * undefined when nothing is due.
 */
export function dueLine(
  house: House,
  today: string,
  language: Language,
  t: Translate,
): string | undefined {
  const due = dueMaintenance(house.memory ?? [], today);
  if (due.length === 0) return undefined;
  const items = due.map(({ entry }) =>
    t("memory.dueItem", {
      title: localize(entry.title, language),
      place: partName(house, entry.about, language, t),
    }),
  );
  return t("memory.dueLine", { count: due.length, items: formatList(language, items) });
}

/**
 * What is known about a device in one line, e.g. "Acme W 100 · put in on
 * 3 March 2024 · warranty until 2 January 2027"; the end of the warranty
 * leads when it is near.
 */
export function factsText(
  facts: PartFacts,
  today: string,
  language: Language,
  t: Translate,
): string {
  const parts: string[] = [];
  const name = [facts.maker, facts.model].filter(Boolean).join(" ");
  if (name) parts.push(name);
  if (facts.installed) {
    parts.push(t("memory.installedOn", { date: formatDay(language, facts.installed) }));
  }
  if (facts.warrantyUntil) {
    const date = formatDay(language, facts.warrantyUntil);
    const status = warrantyStatus(facts, today);
    const said =
      status === "ended"
        ? t("memory.warrantyEnded", { date })
        : status === "ends"
          ? t("memory.warrantyEnds", { date })
          : t("memory.warrantyRuns", { date });
    if (status === "ends") parts.unshift(said);
    else parts.push(said);
  }
  return parts.join(" · ");
}
