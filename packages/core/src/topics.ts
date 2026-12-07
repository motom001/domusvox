/**
 * Topics: electrical, water, heating, network … shown only when wanted (D65).
 *
 * A home can hold a lot of building services, but most people never need to
 * see them. A topic bundles what belongs to one trade: the views it brings
 * (the fuse box for electrical), the kinds of service lines drawn in the
 * editor, the catalogue categories and controls of its own in the editor's
 * bar. Two questions are kept apart, as in Ablago's "Customise the
 * Workbench" (#281):
 *
 * - Which topics does this home have? Kept in the house (`House.topics`) for
 *   everyone, plus topics a person switched on only for themselves on their
 *   device. A new home has none, so Mara and Renate see none of it.
 * - What am I working on right now? One topic chosen in the floor plan
 *   editor's "Topic" menu filters layers, catalogue and the line tool.
 *
 * Hiding a topic switches nothing off: what was entered stays, links and the
 * search still lead there.
 */
import type { Trade } from "./connections.ts";
import { electricalOf } from "./electrical.ts";
import type { House, LocalizedName } from "./model.ts";
import { networkOf } from "./network.ts";

/** Kinds of service lines the floor plan editor draws (openPlan3D fork #83). */
export const LINE_KINDS = [
  "electrical",
  "water",
  "heating",
  "gas",
  "air",
  "ventilation",
  "conduit",
  "network",
  "other",
] as const;
export type LineKind = (typeof LINE_KINDS)[number];

export interface Topic {
  /** Stable, [a-z0-9-]; for built-in topics the trade's id. */
  readonly id: string;
  readonly name: LocalizedName;
  /** One line on what it brings, shown next to the name ("Fuse box, circuits, lines"). */
  readonly about: LocalizedName;
  /** The trades of connections and routes it covers (D63). */
  readonly trades: readonly Trade[];
  /** Service line kinds shown when the topic is chosen; the first is the line tool's default. */
  readonly lineKinds: readonly LineKind[];
  /** Catalogue categories the editor opens with when the topic is chosen. */
  readonly catalogCategories: readonly string[];
  /** DomusVox views that belong to it, listed in its group in the views column. */
  readonly views: readonly string[];
  /** Controls of its own in the editor's bar, by id (e.g. "wifi" for the Wi-Fi coverage choice). */
  readonly barControls: readonly string[];
  /** The registry package that brought it; built-in topics have none. */
  readonly package?: string;
}

/** The topics DomusVox brings, in the order they are listed. */
export const BUILT_IN_TOPICS: readonly Topic[] = [
  {
    id: "electrical",
    name: { en: "Electrical", de: "Elektrik" },
    about: { en: "Fuse box, circuits, lines", de: "Sicherungskasten, Stromkreise, Leitungen" },
    trades: ["electrical"],
    lineKinds: ["electrical", "conduit"],
    catalogCategories: ["electrical", "lighting"],
    views: ["fuse-box"],
    barControls: [],
  },
  {
    id: "water",
    name: { en: "Water", de: "Wasser" },
    about: { en: "Pipes, shut-off valves, meters", de: "Leitungen, Absperrungen, Zähler" },
    trades: ["water"],
    lineKinds: ["water"],
    catalogCategories: ["plumbing", "bathroom"],
    views: ["water"],
    barControls: [],
  },
  {
    id: "heating",
    name: { en: "Heating", de: "Heizung" },
    about: { en: "Heating circuits, radiators, pipes", de: "Heizkreise, Heizkörper, Leitungen" },
    trades: ["heating"],
    lineKinds: ["heating"],
    catalogCategories: ["heating"],
    views: ["heating"],
    barControls: [],
  },
  {
    id: "gas",
    name: { en: "Gas", de: "Gas" },
    about: { en: "Pipes, gas appliances", de: "Leitungen, Gasgeräte" },
    trades: ["gas"],
    lineKinds: ["gas"],
    catalogCategories: ["gas"],
    views: ["gas"],
    barControls: [],
  },
  {
    id: "network",
    name: { en: "Network", de: "Netzwerk" },
    about: { en: "Sockets, conduits, network devices", de: "Dosen, Leerrohre, Netzwerkgeräte" },
    trades: ["network"],
    lineKinds: ["network", "conduit"],
    catalogCategories: ["network"],
    views: ["network"],
    barControls: [],
  },
  {
    id: "ventilation",
    name: { en: "Ventilation", de: "Lüftung" },
    about: { en: "Fans, ducts, humidity, mould", de: "Lüfter, Kanäle, Luftfeuchte, Schimmel" },
    trades: ["ventilation"],
    lineKinds: ["ventilation"],
    catalogCategories: ["ventilation"],
    views: [],
    barControls: [],
  },
  {
    id: "workshop",
    name: { en: "Workshop", de: "Werkstatt" },
    about: { en: "Compressed air, workshop furniture", de: "Druckluft, Werkstatt-Einrichtung" },
    trades: ["other"],
    lineKinds: ["air"],
    catalogCategories: ["workshop"],
    views: [],
    barControls: [],
  },
];

/** At most this many topics stand in the list at once (Ablago C2: groups of about seven). */
export const MAX_TOPICS = 7;

const TOPIC_ID = /^[a-z0-9-]{1,40}$/;
export const isTopicId = (id: unknown): id is string => typeof id === "string" && TOPIC_ID.test(id);

/**
 * All known topics: the built-in ones, then those packages bring. A package
 * topic with a built-in id adds to it (more views, categories, bar controls)
 * instead of standing twice.
 */
export function allTopics(fromPackages: readonly Topic[] = []): Topic[] {
  const out = new Map(BUILT_IN_TOPICS.map((t) => [t.id, t]));
  for (const t of fromPackages) {
    const known = out.get(t.id);
    out.set(
      t.id,
      known
        ? {
            ...known,
            lineKinds: union(known.lineKinds, t.lineKinds),
            catalogCategories: union(known.catalogCategories, t.catalogCategories),
            views: union(known.views, t.views),
            barControls: union(known.barControls, t.barControls),
            trades: union(known.trades, t.trades),
          }
        : t,
    );
  }
  return [...out.values()];
}

const union = <T>(a: readonly T[], b: readonly T[]): T[] => [...new Set([...a, ...b])];

/** The topics switched on for everyone in this home; none if never set. */
export function houseTopics(house: House): readonly string[] {
  return house.topics ?? [];
}

/** Switches the topics for everyone; unknown ids are dropped, the order follows `known`. */
export function setHouseTopics(
  house: House,
  ids: readonly string[],
  known: readonly Topic[] = BUILT_IN_TOPICS,
): House {
  const wanted = new Set(ids);
  const topics = known.filter((t) => wanted.has(t.id)).map((t) => t.id);
  if (topics.length === 0) {
    return Object.fromEntries(
      Object.entries(house).filter(([key]) => key !== "topics"),
    ) as unknown as House;
  }
  return { ...house, topics };
}

/**
 * The topics shown here: those for everyone plus those this person switched
 * on for themselves, in the order of `known`.
 */
export function shownTopics(
  house: House,
  mine: readonly string[],
  known: readonly Topic[] = BUILT_IN_TOPICS,
): Topic[] {
  const on = new Set([...houseTopics(house), ...mine]);
  return known.filter((t) => on.has(t.id));
}

/**
 * Topics this home already has something entered for. "Customise the
 * Workbench" marks them "set up, but hidden" while they are not shown, and a
 * later hint can suggest them.
 */
export function topicsInUse(house: House, known: readonly Topic[] = BUILT_IN_TOPICS): string[] {
  const used = new Set<string>();
  if (electricalOf(house).boards.length > 0) used.add("electrical");
  const n = networkOf(house);
  if (n.devices.length + n.links.length > 0) used.add("network");
  return known.filter((t) => used.has(t.id)).map((t) => t.id);
}

/** The topic a view belongs to, if any: opening the fuse box chooses electrical. */
export function topicOfView(
  view: string,
  known: readonly Topic[] = BUILT_IN_TOPICS,
): Topic | undefined {
  return known.find((t) => t.views.includes(view));
}

/** Whether a view is shown: views of no topic always, views of a topic only while it is shown. */
export function viewShown(
  view: string,
  shown: readonly Topic[],
  known: readonly Topic[] = BUILT_IN_TOPICS,
): boolean {
  const owner = topicOfView(view, known);
  return !owner || shown.some((t) => t.id === owner.id);
}

/**
 * What the floor plan editor gets to offer the "Topic" menu: one entry per
 * shown topic with the layers, categories and controls it switches. Without
 * shown topics the editor shows no menu.
 */
export interface EditorTopic {
  readonly id: string;
  readonly name: string;
  readonly lineKinds: readonly LineKind[];
  readonly catalogCategories: readonly string[];
  readonly barControls: readonly string[];
}

export function editorTopics(shown: readonly Topic[], language: string): EditorTopic[] {
  return shown.map((t) => ({
    id: t.id,
    name: typeof t.name === "string" ? t.name : (t.name[language] ?? t.name.en ?? t.id),
    lineKinds: t.lineKinds,
    catalogCategories: t.catalogCategories,
    barControls: t.barControls,
  }));
}

/** Reads a stored list of topic ids (the house field or a device's own choice). */
export function parseTopicIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter(isTopicId))];
}
