/**
 * The names of openPlan3D's fork additions on the wire (openPlan3D #404, docs/embedding.md).
 * Embed v1 leaves names that start with `x-` to hosts and forks, so the fork spells every kind and
 * field it adds with `x-domusvox-`. DomusVox builds its messages with the plain names and turns
 * them into the fork's names only when it posts them, and back when it reads the editor's answers.
 */
export const FORK_PREFIX = "x-domusvox-";

/** Kinds DomusVox sends that only the fork knows. */
const HOST_KINDS: ReadonlySet<unknown> = new Set([
  "states",
  "marks",
  "overlay",
  "view",
  "links",
  "show",
]);
/** Fields of `load` beside Embed v1's own. */
const LOAD_FIELDS: readonly string[] = [
  "look",
  "start",
  "address",
  "words",
  "topics",
  "catalog",
  "catalogTitle",
  "connections",
  "ai",
  "outlines",
  "north",
];
/** What the editor reports beside v1's fields: in `changed`, `done` and `loaded`. */
const EDITOR_FIELDS: readonly string[] = ["rooms", "furniture", "project"];

type Message = Record<string, unknown>;
const isMessage = (data: unknown): data is Message =>
  typeof data === "object" && data !== null && !Array.isArray(data);

/** A message for the editor, with the fork's kinds and `load` fields spelled as the fork reads them. */
export function toEditor(message: unknown): unknown {
  if (!isMessage(message) || message.type !== "openplan3d") return message;
  if (HOST_KINDS.has(message.kind))
    return { ...message, kind: `${FORK_PREFIX}${String(message.kind)}` };
  if (message.kind !== "load") return message;
  const out: Message = {};
  for (const [key, value] of Object.entries(message)) {
    out[LOAD_FIELDS.includes(key) ? `${FORK_PREFIX}${key}` : key] = value;
  }
  return out;
}

/**
 * A message from the editor with the fork's names read as the plain ones (`x-domusvox-tapped` as
 * `tapped`, `x-domusvox-rooms` as `rooms`, …). Plain names from an older editor are kept, and a
 * prefixed field wins over a plain one. Anything that is not an openPlan3D message comes back as it is.
 */
export function fromEditor(data: unknown): unknown {
  if (!isMessage(data) || data.type !== "openplan3d") return data;
  const read = new Map(EDITOR_FIELDS.map((key) => [`${FORK_PREFIX}${key}`, key]));
  const out: Message = {};
  for (const [key, value] of Object.entries(data)) if (!read.has(key)) out[key] = value;
  for (const [prefixed, key] of read) if (Object.hasOwn(data, prefixed)) out[key] = data[prefixed];
  if (typeof data.kind === "string" && data.kind.startsWith(FORK_PREFIX)) {
    out.kind = data.kind.slice(FORK_PREFIX.length);
  }
  return out;
}
