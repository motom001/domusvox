import type { ElementType, Texts } from "@domusvox/core";
import { ELEMENTS_IN_OPENPLAN3D, hostIdForElement } from "@domusvox/openplan3d";
import type { PackageRecord } from "../packages/archive.ts";

/**
 * The furniture and elements of the installed packages, as objects openPlan3D's
 * embedded editor offers beside its own catalogue (#200; its `catalog` in `load`).
 * One object per element: its versions with their own model go along as `variants`
 * (its looks, #203) and its optional parts as `parts` (#237), so a placed piece can
 * change its look and parts in its properties. It keeps its id ("package:key"), so the
 * plan coming back says which element it is.
 */
export interface EditorCatalogEntry {
  readonly id: string;
  readonly name: string;
  /** The package it comes from, shown as a small label on the card. */
  readonly category: string;
  /** Centimetres. */
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  /** Where openPlan3D fetches the model: a blob: URL of this page. */
  readonly model: string;
  readonly sha256: string;
  readonly license: string;
  readonly attribution?: string;
  readonly sourceUrl?: string;
  readonly colors?: readonly {
    readonly slot: string;
    readonly name: string;
    readonly options: readonly { readonly name: string; readonly color: string }[];
  }[];
  /** Its looks, one model each; the first is `model` itself (#203). */
  readonly variants?: readonly {
    readonly key: string;
    readonly name: string;
    readonly model: string;
    readonly sha256: string;
  }[];
  /** Parts people switch on or off: a node of the model, its name, shown when placed (#237). */
  readonly parts?: readonly {
    readonly node: string;
    readonly name: string;
    readonly on: boolean;
  }[];
  /**
   * The doors across its front, so the plan shows their swing: the hinge side of each
   * leaf, left to right, or the number of sliding panels.
   */
  readonly doors?: { readonly swing: readonly ("left" | "right")[] } | { readonly slide: number };
}

/** openPlan3D takes at most this many objects from a host. */
export const EDITOR_CATALOG_LIMIT = 1000;

/** Parts of the building, drawn with openPlan3D's own tools, not placed as objects. */
const NOT_OBJECTS: ReadonlySet<string> = new Set(["door", "window", "opening", "stairs"]);

const say = (texts: Texts, language: string): string => texts[language] ?? texts.en;
const cm = (metres: number) => Math.round(metres * 1000) / 10;

/**
 * The doors across an element's front, from its moving parts: hinged doors are the parts
 * `door_1`, `door_2` … that swing about Y (a negative turn opens a leaf hinged on the left,
 * see the registry's cabinets), sliding doors the parts that slide along X. A single door
 * that covers only part of the front, such as a stove's, is not named so and is left out.
 */
export function elementDoors(element: Pick<ElementType, "moving">): EditorCatalogEntry["doors"] {
  const moving = element.moving ?? [];
  const leaves = moving
    .filter((m) => m.motion === "swing" && m.axis === "y" && /^door_\d+$/.test(m.node))
    .sort((a, b) => Number(a.node.slice(5)) - Number(b.node.slice(5)));
  if (leaves.length > 0 && leaves.length <= 8)
    return { swing: leaves.map((m) => (m.open < 0 ? "left" : "right")) };
  const panels = moving.filter((m) => m.motion === "slide" && m.axis === "x").length;
  return panels >= 2 && panels <= 8 ? { slide: panels } : undefined;
}

/**
 * The objects for openPlan3D from the installed packages. `url` makes the address a
 * model is fetched from (one per file), `hash` its SHA-256 in hex. Elements openPlan3D
 * draws itself, parts of the building and elements without a model are left out.
 */
export async function editorCatalog(
  records: readonly PackageRecord[],
  language: string,
  url: (bytes: Uint8Array) => string,
  hash: (bytes: Uint8Array) => Promise<string>,
): Promise<EditorCatalogEntry[]> {
  const files = new Map<Uint8Array, { model: string; sha256: string }>();
  const fileOf = async (bytes: Uint8Array) => {
    let file = files.get(bytes);
    if (!file) {
      file = { model: url(bytes), sha256: await hash(bytes) };
      files.set(bytes, file);
    }
    return file;
  };
  const entries: EditorCatalogEntry[] = [];
  for (const record of records) {
    const { manifest } = record;
    for (const element of record.elements) {
      const id = `${record.id}:${element.key}`;
      if (ELEMENTS_IN_OPENPLAN3D.has(id) || NOT_OBJECTS.has(element.category)) continue;
      if (element.placement.rule === "in-wall") continue;
      if (entries.length >= EDITOR_CATALOG_LIMIT) return entries;
      const bytes = element.model ? record.files[element.model] : undefined;
      if (!bytes || bytes.length === 0) continue;
      const file = await fileOf(bytes);
      // Looks whose model is in the package; the first is the element's own model.
      const looks: { key: string; name: string; model: string; sha256: string }[] = [];
      for (const v of element.variants ?? []) {
        const own = record.files[v.model];
        if (own && own.length > 0)
          looks.push({ key: v.key, name: say(v.names, language), ...(await fileOf(own)) });
      }
      const variants = looks.length > 1 && looks[0]?.model === file.model ? looks : undefined;
      const attribution = element.attribution ?? manifest.attribution;
      const doors = elementDoors(element);
      entries.push({
        id: hostIdForElement(id),
        name: say(element.names, language),
        category: say(manifest.name, language),
        width: cm(element.size.width),
        depth: cm(element.size.depth),
        height: cm(element.size.height),
        ...file,
        license: element.licence ?? manifest.licence,
        ...(attribution ? { attribution } : {}),
        ...(manifest.source?.startsWith("https://") ? { sourceUrl: manifest.source } : {}),
        ...(element.colours?.length
          ? {
              colors: element.colours.map((c) => ({
                slot: c.slot,
                name: say(c.names, language),
                options: c.options.map((o) => ({ name: say(o.names, language), color: o.value })),
              })),
            }
          : {}),
        ...(variants ? { variants } : {}),
        ...(element.optional?.length
          ? {
              parts: element.optional.map((o) => ({
                node: o.node,
                name: say(o.names, language),
                on: o.on,
              })),
            }
          : {}),
        ...(doors ? { doors } : {}),
      });
    }
  }
  return entries;
}

/**
 * The colour key of an element's slot for a colour openPlan3D shows ("#c8a57a" → "oak"),
 * so the house keeps the person's choice as its package names it (#203).
 */
export function packageColourKey(
  records: readonly PackageRecord[],
): (element: string, slot: string, colour: string) => string | undefined {
  const keys = new Map<string, string>();
  for (const record of records)
    for (const element of record.elements)
      for (const c of element.colours ?? [])
        for (const o of c.options) {
          const at = `${record.id}:${element.key}|${c.slot}|${o.value.toLowerCase()}`;
          if (!keys.has(at)) keys.set(at, o.key);
        }
  return (element, slot, colour) => keys.get(`${element}|${slot}|${colour.toLowerCase()}`);
}
