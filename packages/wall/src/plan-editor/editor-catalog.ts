import type { ElementType, Texts } from "@domusvox/core";
import { ELEMENTS_IN_OPENPLAN3D, hostIdForElement } from "@domusvox/openplan3d";
import type { PackageRecord } from "../packages/archive.ts";

/**
 * The furniture and elements of the installed packages, as objects openPlan3D's
 * embedded editor offers beside its own catalogue (#200; its `catalog` in `load`).
 * A placed piece keeps its id ("package:key", or "package:key:variant" for a
 * version with its own model), so the plan coming back says which element it is.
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
}

/** openPlan3D takes at most this many objects from a host. */
export const EDITOR_CATALOG_LIMIT = 1000;

/** Parts of the building, drawn with openPlan3D's own tools, not placed as objects. */
const NOT_OBJECTS: ReadonlySet<string> = new Set(["door", "window", "opening", "stairs"]);

const say = (texts: Texts, language: string): string => texts[language] ?? texts.en;
const cm = (metres: number) => Math.round(metres * 1000) / 10;

/** An element's own model and its versions with another model, each as one object. */
function models(element: ElementType): { model: string; variant?: string; names?: Texts }[] {
  if (!element.model) return [];
  const [, ...others] = element.variants ?? [];
  return [
    { model: element.model },
    ...others.map((v) => ({ model: v.model, variant: v.key, names: v.names })),
  ];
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
  const entries: EditorCatalogEntry[] = [];
  for (const record of records) {
    const { manifest } = record;
    for (const element of record.elements) {
      const id = `${record.id}:${element.key}`;
      if (ELEMENTS_IN_OPENPLAN3D.has(id) || NOT_OBJECTS.has(element.category)) continue;
      if (element.placement.rule === "in-wall") continue;
      for (const version of models(element)) {
        if (entries.length >= EDITOR_CATALOG_LIMIT) return entries;
        const bytes = record.files[version.model];
        if (!bytes || bytes.length === 0) continue;
        let file = files.get(bytes);
        if (!file) {
          file = { model: url(bytes), sha256: await hash(bytes) };
          files.set(bytes, file);
        }
        const name = say(element.names, language);
        const attribution = element.attribution ?? manifest.attribution;
        entries.push({
          id: hostIdForElement(id, version.variant),
          name: version.names ? `${name}, ${say(version.names, language)}` : name,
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
        });
      }
    }
  }
  return entries;
}
