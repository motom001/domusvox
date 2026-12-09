/**
 * Package format (D50, #168): the manifest and the element types a content
 * package brings. The JSON Schemas in packages/core/schema describe the same
 * rules for package authors; the functions here check untrusted input in
 * DomusVox itself. Unknown fields are ignored, another schema number is
 * rejected, so new optional fields never break older DomusVox versions. A
 * category it does not know yet counts as "other" for the same reason.
 */

import { openness, type DeviceState } from "./integration.ts";
import { parsePackageTopic, type Topic } from "./topics.ts";

/** The package format this DomusVox understands. */
export const PACKAGE_SCHEMA = 1;

export const PACKAGE_KINDS = [
  "foundation",
  "elements",
  "furniture",
  "materials",
  "look",
  "language",
] as const;
export type PackageKind = (typeof PACKAGE_KINDS)[number];

export const CONTENT_LICENCES = ["CC0-1.0", "CC-BY-4.0", "CC-BY-3.0"] as const;
export const PACKAGE_LICENCES = [
  ...CONTENT_LICENCES,
  "MIT",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
] as const;
export type PackageLicence = (typeof PACKAGE_LICENCES)[number];
export type ContentLicence = (typeof CONTENT_LICENCES)[number];

export const ELEMENT_CATEGORIES = [
  "door",
  "window",
  "opening",
  "stairs",
  "seating",
  "table",
  "bed",
  "storage",
  "kitchen",
  "appliance",
  "bath",
  "heating",
  "fireplace",
  "ventilation",
  "lighting",
  "electrical",
  "media",
  "plant",
  "decor",
  "other",
] as const;
export type ElementCategory = (typeof ELEMENT_CATEGORIES)[number];

export const PLACEMENT_RULES = ["in-wall", "at-wall", "free", "under", "on", "ceiling"] as const;
export type PlacementRule = (typeof PLACEMENT_RULES)[number];

export const SWINGS = ["none", "single", "double", "sliding"] as const;
export type Swing = (typeof SWINGS)[number];

export const MODEL_FITS = ["stretch", "uniform"] as const;
export type ModelFit = (typeof MODEL_FITS)[number];

/**
 * How a moving part moves: "swing" and "tilt" turn about an axis (degrees),
 * "slide" and "lift" move along it (metres).
 */
export const MOVING_MOTIONS = ["swing", "tilt", "slide", "lift"] as const;
export type MovingMotion = (typeof MOVING_MOTIONS)[number];
export const MOVING_AXES = ["x", "y", "z"] as const;
export type MovingAxis = (typeof MOVING_AXES)[number];

export const CLEARANCE_SIDES = ["front", "back", "left", "right", "swing"] as const;
export type ClearanceSide = (typeof CLEARANCE_SIDES)[number];

/** Room scan categories (Apple RoomPlan) an element may stand in for. */
export const SCAN_CATEGORIES = [
  "bathtub",
  "bed",
  "chair",
  "dishwasher",
  "fireplace",
  "oven",
  "refrigerator",
  "sink",
  "sofa",
  "stairs",
  "storage",
  "stove",
  "table",
  "television",
  "toilet",
  "washerDryer",
] as const;
export type ScanCategory = (typeof SCAN_CATEGORIES)[number];

/** Text per language; English and German are always there. */
export type Texts = Readonly<Record<string, string>> & { readonly en: string; readonly de: string };

export interface PackageAuthor {
  readonly name: string;
  readonly url?: string;
}

export interface PackageManifest {
  readonly schema: typeof PACKAGE_SCHEMA;
  /** e.g. "basis", "furniture_kenney"; one dot marks an add-on ("furniture_kenney.colours"). */
  readonly id: string;
  /** "domusvox" for official packages, otherwise a reversed domain ("org.example"). */
  readonly publisher: string;
  readonly kind: PackageKind;
  /** SemVer. */
  readonly version: string;
  readonly name: Texts;
  readonly description: Texts;
  readonly licence: PackageLicence;
  readonly attribution?: string;
  readonly authors: readonly PackageAuthor[];
  readonly source?: string;
  /** Range of DomusVox versions the package needs, e.g. ">=0.6.0". */
  readonly domusvox: string;
  /** Package id → version range. */
  readonly dependencies: Readonly<Record<string, string>>;
  /** For an add-on: the package it extends. */
  readonly extends: string | null;
  /** Renamed element keys: old key → new key. */
  readonly replaces: Readonly<Record<string, string>>;
  /** Paths inside the package. */
  readonly content: { readonly elements?: string };
  /** Hosts the package talks to; always empty for content packages. */
  readonly network: readonly string[];
  /** "*", "DE", "DE-SN" (D45). */
  readonly regions: readonly string[];
  readonly icon?: string;
  /**
   * Topics the package brings (#494, D65), e.g. "Garden" with its catalogue
   * categories. Older DomusVox versions ignore the field.
   */
  readonly topics?: readonly Topic[];
}

export interface ElementSize {
  /** Metres. For elements in a wall, depth follows the wall. */
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  /** Height above the floor, e.g. a window sill. */
  readonly elevation?: number;
}

/** Allowed range per side in metres, [min, max]. A side without a range keeps its size. */
export type ElementResize = Readonly<
  Partial<Record<"width" | "depth" | "height", readonly [number, number]>>
>;

export interface ElementPlacement {
  readonly rule: PlacementRule;
  /** at-wall: distance to the wall in metres. */
  readonly gap?: number;
  /** under / on: the categories this element fits under or stands on. */
  readonly categories?: readonly ElementCategory[];
  /** in-wall: how a door or window opens. */
  readonly swing?: Swing;
}

export interface ElementClearance {
  readonly side: ClearanceSide;
  readonly depth: number;
}

/** A version of an element that differs in looks only, e.g. mirror fronts (#203). */
export interface ElementVariant {
  readonly key: string;
  readonly names: Texts;
  /** Its own model (.glb) inside the package. */
  readonly model: string;
  readonly symbol?: string;
}

/** One colour people can pick for a colour slot. */
export interface ElementColourOption {
  readonly key: string;
  readonly names: Texts;
  /** sRGB, "#rrggbb". */
  readonly value: string;
}

/**
 * A part whose colour people choose, e.g. the body or the fronts of a cupboard.
 * `slot` is the name of a material in the element's models; the 3D view
 * recolours only that material. The first option is the default.
 */
export interface ElementColours {
  readonly slot: string;
  readonly names: Texts;
  readonly options: readonly ElementColourOption[];
}

/**
 * A part of an element's model that opens and closes (#213): a door, flap,
 * drawer or sliding panel. `node` names a node in every model of the element;
 * its origin is the hinge or the point it slides from, and the model shows it
 * closed. `open` is how far it moves when fully open: degrees for "swing" and
 * "tilt" (a right-handed turn about `axis`), metres for "slide" and "lift".
 */
export interface MovingPart {
  readonly node: string;
  readonly names: Texts;
  readonly motion: MovingMotion;
  readonly axis: MovingAxis;
  readonly open: number;
}

/** One element type of a package: a building element or a piece of furniture. */
export interface ElementType {
  /** Stable within the package, never renamed (use the manifest's `replaces`). */
  readonly key: string;
  readonly category: ElementCategory;
  readonly names: Texts;
  /** A short sentence for screen readers, e.g. "Sofa for three, 2.2 metres wide". */
  readonly spoken: Texts;
  readonly size: ElementSize;
  readonly resize?: ElementResize;
  readonly placement: ElementPlacement;
  readonly clearance?: readonly ElementClearance[];
  /** Path of the 2D plan symbol inside the package (restricted SVG). */
  readonly symbol?: string;
  /**
   * Path of the 3D model inside the package (.glb), light enough for the
   * tablet. Convention: metres, Y up, origin at the centre of the footprint
   * on the floor, front towards +Z (the room side for elements at a wall).
   * Without a model the 3D view draws a block of `size`.
   */
  readonly model?: string;
  /** Optional heavier .glb under models/detailed/ for desktops; same convention. */
  readonly modelDetailed?: string;
  /**
   * How a model is brought to the chosen size: "stretch" scales each side on
   * its own (default, right for cupboards and kitchen rows), "uniform" keeps
   * the proportions and fits inside (right for chairs, lamps, plants).
   */
  readonly modelFit?: ModelFit;
  /** Versions that differ in looks only; the first is the default and has `model`. */
  readonly variants?: readonly ElementVariant[];
  /** Parts whose colour people choose (slots named after materials of the models). */
  readonly colours?: readonly ElementColours[];
  /** Parts that open and close, e.g. doors and drawers. */
  readonly moving?: readonly MovingPart[];
  /** Parts people switch on or off, e.g. the backrest of a stool (#237). */
  readonly optional?: readonly OptionalPart[];
  /** Parts that light up while the device reports an event, e.g. a doorbell's ring (#585). */
  readonly signals?: readonly SignalPart[];
  readonly scanCategories?: readonly ScanCategory[];
  readonly licence?: ContentLicence;
  readonly attribution?: string;
  /** GTIN/EAN numbers this element stands for (#46). */
  readonly products?: readonly string[];
}

/** A package that is ready to use: its manifest and its element types. */
export interface ElementPackage {
  readonly manifest: PackageManifest;
  readonly elements: readonly ElementType[];
}

export class PackageValidationError extends Error {
  constructor(
    readonly file: string,
    readonly problems: readonly string[],
  ) {
    super(`Invalid ${file}:\n- ${problems.join("\n- ")}`);
    this.name = "PackageValidationError";
  }
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isString = (value: unknown, max = Infinity): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  (list as readonly unknown[]).includes(value);

/** "basis", "furniture_kenney", or an add-on "furniture_kenney.colours". */
export function isPackageId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const [main = "", addon, ...rest] = value.split(".");
  return (
    rest.length === 0 &&
    /^[a-z][a-z0-9_]{1,39}$/.test(main) &&
    (addon === undefined || /^[a-z][a-z0-9_]{0,19}$/.test(addon))
  );
}

/** "domusvox" or a reversed domain such as "org.example". */
const isPublisher = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 64 &&
  (value === "domusvox" ||
    (value.split(".").length >= 2 && value.split(".").every((part) => /^[a-z0-9-]+$/.test(part))));

/** SemVer "1.2.3" with an optional pre-release "-next.4". */
export function isSemVer(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const dash = value.indexOf("-");
  const release = dash < 0 ? value : value.slice(0, dash);
  const pre = dash < 0 ? undefined : value.slice(dash + 1);
  return (
    /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(release) &&
    (pre === undefined || /^[0-9A-Za-z.-]+$/.test(pre))
  );
}

const ELEMENT_KEY = /^[a-z][a-z0-9_]{0,59}$/;
const LANGUAGE = /^[a-z]{2}$|^[a-z]{2}-[A-Z]{2}$/;
const REGION = /^\*$|^[A-Z]{2}$|^[A-Z]{2}-[A-Z0-9]{1,3}$/;
/** A path inside the package: no "..", no leading slash, no URL. */
const insidePath = (value: unknown, extension: string): value is string =>
  typeof value === "string" &&
  /^[a-z0-9_/.-]+$/.test(value) &&
  value.endsWith(extension) &&
  !value.startsWith("/") &&
  !value.split("/").some((part) => part === ".." || part === "." || part === "");

function checkSchema(input: unknown, file: string): Json {
  if (!isObject(input)) throw new PackageValidationError(file, ["must be a JSON object"]);
  if (input.schema !== PACKAGE_SCHEMA) {
    throw new PackageValidationError(file, [
      `schema must be ${PACKAGE_SCHEMA}; this package needs a newer DomusVox`,
    ]);
  }
  return input;
}

function texts(value: unknown, path: string, problem: (m: string) => void): Texts {
  if (!isObject(value)) {
    problem(`${path} needs a text per language, at least "en" and "de"`);
    return { en: "", de: "" };
  }
  const result: Record<string, string> = {};
  for (const [language, text] of Object.entries(value)) {
    if (!LANGUAGE.test(language)) problem(`${path}.${language} is not a language code like "de"`);
    else if (!isString(text, 300))
      problem(`${path}.${language} must be a text of 1 to 300 characters`);
    else result[language] = text;
  }
  if (!result.en) problem(`${path}.en is missing`);
  if (!result.de) problem(`${path}.de is missing`);
  return result as Texts;
}

/**
 * Checks a package's manifest.json (untrusted) and returns only the known
 * fields. Collects all problems at once.
 */
export function parsePackageManifest(input: unknown): PackageManifest {
  const file = "manifest.json";
  const json = checkSchema(input, file);
  const problems: string[] = [];
  const problem = (message: string) => problems.push(message);

  if (!isPackageId(json.id)) {
    problem(
      "id must be 2 to 40 lower-case letters, digits or _, with at most one dot for an add-on",
    );
  }
  if (!isPublisher(json.publisher)) {
    problem('publisher must be "domusvox" or a reversed domain such as "org.example"');
  }
  if (!oneOf(PACKAGE_KINDS, json.kind)) problem(`kind must be one of ${PACKAGE_KINDS.join(", ")}`);
  if (!isSemVer(json.version)) {
    problem('version must be a SemVer version such as "1.0.0"');
  }
  const name = texts(json.name, "name", problem);
  const description = texts(json.description, "description", problem);
  if (!oneOf(PACKAGE_LICENCES, json.licence)) {
    problem(`licence must be one of ${PACKAGE_LICENCES.join(", ")}`);
  }
  if (json.attribution !== undefined && !isString(json.attribution, 300)) {
    problem("attribution must be a text of up to 300 characters");
  }

  const authors: PackageAuthor[] = [];
  if (!Array.isArray(json.authors) || json.authors.length === 0) {
    problem("authors needs at least one author with a name");
  } else {
    json.authors.forEach((author: unknown, i) => {
      if (!isObject(author) || !isString(author.name, 100)) {
        problem(`authors[${i}].name is missing`);
        return;
      }
      if (
        author.url !== undefined &&
        !(typeof author.url === "string" && author.url.startsWith("https://"))
      ) {
        problem(`authors[${i}].url must start with https://`);
        return;
      }
      authors.push(
        typeof author.url === "string"
          ? { name: author.name, url: author.url }
          : { name: author.name },
      );
    });
  }
  if (
    json.source !== undefined &&
    !(typeof json.source === "string" && json.source.startsWith("https://"))
  ) {
    problem("source must start with https://");
  }

  if (!isString(json.domusvox) || !isVersionRange(json.domusvox)) {
    problem('domusvox must be a range of DomusVox versions such as ">=0.6.0"');
  }

  const dependencies: Record<string, string> = {};
  if (json.dependencies !== undefined) {
    if (!isObject(json.dependencies))
      problem("dependencies must map package ids to version ranges");
    else
      for (const [id, range] of Object.entries(json.dependencies)) {
        const known: boolean = isPackageId(id);
        if (!known) problem(`dependencies: "${id}" is not a package id`);
        else if (!isString(range) || !isVersionRange(range)) {
          problem(`dependencies.${id} must be a version range such as ">=1.0.0"`);
        } else dependencies[id] = range;
      }
  }

  const id = typeof json.id === "string" ? json.id : "";
  const addonOf = id.includes(".") ? id.slice(0, id.indexOf(".")) : null;
  let extendsId: string | null = null;
  if (json.extends !== undefined && json.extends !== null) {
    if (!isPackageId(json.extends)) {
      problem("extends must name a package id or be null");
    } else extendsId = json.extends;
  }
  if (addonOf && extendsId !== addonOf)
    problem(`extends must be "${addonOf}" for the add-on ${id}`);
  if (!addonOf && extendsId !== null) problem("extends is only for add-ons (an id with a dot)");

  const replaces: Record<string, string> = {};
  if (json.replaces !== undefined) {
    if (!isObject(json.replaces)) problem("replaces must map old element keys to new ones");
    else
      for (const [from, to] of Object.entries(json.replaces)) {
        if (!ELEMENT_KEY.test(from) || typeof to !== "string" || !ELEMENT_KEY.test(to)) {
          problem(`replaces.${from} must name an element key`);
        } else replaces[from] = to;
      }
  }

  const content: { elements?: string } = {};
  if (json.content !== undefined) {
    if (!isObject(json.content)) problem("content must be an object");
    else if (json.content.elements !== undefined) {
      if (!insidePath(json.content.elements, ".json")) {
        problem("content.elements must be a .json file inside the package");
      } else content.elements = json.content.elements;
    }
  }

  if (json.network !== undefined && !(Array.isArray(json.network) && json.network.length === 0)) {
    problem("network must be empty: content packages talk to no host");
  }

  const regions: string[] = [];
  if (json.regions === undefined) regions.push("*");
  else if (!Array.isArray(json.regions))
    problem('regions must be a list such as ["*"] or ["DE-SN"]');
  else
    json.regions.forEach((region: unknown, i) => {
      if (typeof region !== "string" || !REGION.test(region)) {
        problem(`regions[${i}] must be "*", a country ("DE") or a region ("DE-SN")`);
      } else regions.push(region);
    });

  if (json.icon !== undefined && !insidePath(json.icon, ".svg")) {
    problem("icon must be an .svg file inside the package");
  }

  const topics: Topic[] = [];
  if (json.topics !== undefined) {
    if (!Array.isArray(json.topics) || json.topics.length > 3)
      problem("topics must be a list of at most 3 topics");
    else
      json.topics.forEach((topic: unknown, i) => {
        const parsed = parsePackageTopic(topic, id, `topics[${i}]`, problem);
        if (parsed) topics.push(parsed);
      });
  }

  if (problems.length > 0) throw new PackageValidationError(file, problems);

  return {
    schema: PACKAGE_SCHEMA,
    id,
    publisher: json.publisher as string,
    kind: json.kind as PackageKind,
    version: json.version as string,
    name,
    description,
    licence: json.licence as PackageLicence,
    ...(typeof json.attribution === "string" ? { attribution: json.attribution } : {}),
    authors,
    ...(typeof json.source === "string" ? { source: json.source } : {}),
    domusvox: json.domusvox as string,
    dependencies,
    extends: extendsId,
    replaces,
    content,
    network: [],
    regions,
    ...(typeof json.icon === "string" ? { icon: json.icon } : {}),
    ...(topics.length > 0 ? { topics } : {}),
  };
}

function range(
  value: unknown,
  path: string,
  problem: (m: string) => void,
): [number, number] | undefined {
  if (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((v) => isFiniteNumber(v) && v > 0) &&
    (value[0] as number) <= (value[1] as number)
  ) {
    return [value[0] as number, value[1] as number];
  }
  problem(`${path} must be [smallest, largest] in metres`);
  return undefined;
}

function parseElement(item: unknown, path: string, problems: string[]): ElementType | undefined {
  const problem = (message: string) => problems.push(message);
  if (!isObject(item)) {
    problem(`${path} must be an object`);
    return undefined;
  }
  const before = problems.length;
  const key = item.key;
  if (typeof key !== "string" || !ELEMENT_KEY.test(key)) {
    problem(`${path}.key must be lower-case letters, digits and _, starting with a letter`);
  }
  // A category this DomusVox does not know yet (a newer package) counts as
  // "other", so the package still installs instead of failing the check.
  if (typeof item.category !== "string" || !ELEMENT_KEY.test(item.category)) {
    problem(`${path}.category must be one of ${ELEMENT_CATEGORIES.join(", ")}`);
  }
  const category: ElementCategory = oneOf(ELEMENT_CATEGORIES, item.category)
    ? item.category
    : "other";
  const names = texts(item.names, `${path}.names`, problem);
  const spoken = texts(item.spoken, `${path}.spoken`, problem);

  let size: ElementSize = { width: 0, depth: 0, height: 0 };
  if (!isObject(item.size)) problem(`${path}.size needs width, depth and height in metres`);
  else {
    const s = item.size;
    const side = (name: string, max: number) => {
      const v = s[name];
      if (!isFiniteNumber(v) || v <= 0 || v > max) {
        problem(`${path}.size.${name} must be more than 0 and at most ${max} metres`);
        return 0;
      }
      return v;
    };
    size = { width: side("width", 20), depth: side("depth", 20), height: side("height", 10) };
    if (s.elevation !== undefined) {
      if (!isFiniteNumber(s.elevation) || s.elevation < 0 || s.elevation > 10) {
        problem(`${path}.size.elevation must be 0 to 10 metres`);
      } else size = { ...size, elevation: s.elevation };
    }
  }

  let resize: Partial<Record<"width" | "depth" | "height", readonly [number, number]>> | undefined;
  if (item.resize !== undefined) {
    if (!isObject(item.resize)) problem(`${path}.resize must be an object`);
    else {
      resize = {};
      for (const side of ["width", "depth", "height"] as const) {
        if (item.resize[side] === undefined) continue;
        const r = range(item.resize[side], `${path}.resize.${side}`, problem);
        if (!r) continue;
        if (size[side] > 0 && (size[side] < r[0] || size[side] > r[1])) {
          problem(`${path}.resize.${side} must include the default size ${size[side]}`);
        }
        resize[side] = r;
      }
    }
  }

  let placement: ElementPlacement = { rule: "free" };
  if (!isObject(item.placement) || !oneOf(PLACEMENT_RULES, item.placement.rule)) {
    problem(`${path}.placement.rule must be one of ${PLACEMENT_RULES.join(", ")}`);
  } else {
    const p = item.placement;
    const rule = p.rule as PlacementRule;
    placement = { rule };
    if (p.gap !== undefined) {
      if (rule !== "at-wall") problem(`${path}.placement.gap is only for at-wall`);
      else if (!isFiniteNumber(p.gap) || p.gap < 0 || p.gap > 2) {
        problem(`${path}.placement.gap must be 0 to 2 metres`);
      } else placement = { ...placement, gap: p.gap };
    }
    if (p.categories !== undefined) {
      if (rule !== "under" && rule !== "on")
        problem(`${path}.placement.categories is only for under and on`);
      else if (
        !Array.isArray(p.categories) ||
        !p.categories.every((c) => typeof c === "string" && ELEMENT_KEY.test(c))
      ) {
        problem(`${path}.placement.categories must list element categories`);
      } else {
        // Categories this DomusVox does not know yet are left out.
        const known = p.categories.filter((c) => oneOf(ELEMENT_CATEGORIES, c));
        placement = { ...placement, categories: known };
      }
    }
    if ((rule === "under" || rule === "on") && !placement.categories?.length) {
      problem(`${path}.placement.categories must name what it stands ${rule}`);
    }
    if (p.swing !== undefined) {
      if (rule !== "in-wall") problem(`${path}.placement.swing is only for in-wall`);
      else if (!oneOf(SWINGS, p.swing))
        problem(`${path}.placement.swing must be one of ${SWINGS.join(", ")}`);
      else placement = { ...placement, swing: p.swing };
    }
  }

  let clearance: ElementClearance[] | undefined;
  if (item.clearance !== undefined) {
    if (!Array.isArray(item.clearance)) problem(`${path}.clearance must be a list`);
    else {
      const list: ElementClearance[] = [];
      clearance = list;
      item.clearance.forEach((c: unknown, i) => {
        if (
          !isObject(c) ||
          !oneOf(CLEARANCE_SIDES, c.side) ||
          !isFiniteNumber(c.depth) ||
          c.depth <= 0 ||
          c.depth > 3
        ) {
          problem(
            `${path}.clearance[${i}] needs a side (${CLEARANCE_SIDES.join(", ")}) and a depth up to 3 metres`,
          );
        } else list.push({ side: c.side, depth: c.depth });
      });
    }
  }

  if (item.symbol !== undefined && !insidePath(item.symbol, ".svg")) {
    problem(`${path}.symbol must be an .svg file inside the package`);
  }
  if (item.model !== undefined && !insidePath(item.model, ".glb")) {
    problem(`${path}.model must be a .glb file inside the package`);
  }
  if (
    item.modelDetailed !== undefined &&
    !(insidePath(item.modelDetailed, ".glb") && item.modelDetailed.startsWith("models/detailed/"))
  ) {
    problem(`${path}.modelDetailed must be a .glb file under models/detailed/`);
  }
  if (item.modelDetailed !== undefined && item.model === undefined) {
    problem(`${path}.modelDetailed needs a light model for the tablet too`);
  }
  if (item.modelFit !== undefined && !oneOf(MODEL_FITS, item.modelFit)) {
    problem(`${path}.modelFit must be one of ${MODEL_FITS.join(", ")}`);
  }
  const variants = parseVariants(item.variants, item.model, path, problem);
  const colours = parseColours(item.colours, path, problem);
  const moving = parseMoving(item.moving, path, problem);
  if (moving && item.model === undefined) problem(`${path}.moving needs a model`);
  const optional = parseOptional(item.optional, path, problem);
  if (optional && item.model === undefined) problem(`${path}.optional needs a model`);
  const signals = parseSignals(item.signals, path, problem);
  if (signals && item.model === undefined) problem(`${path}.signals needs a model`);
  if (
    item.scanCategories !== undefined &&
    !(
      Array.isArray(item.scanCategories) &&
      item.scanCategories.every((c) => oneOf(SCAN_CATEGORIES, c))
    )
  ) {
    problem(
      `${path}.scanCategories must list room scan categories (${SCAN_CATEGORIES.join(", ")})`,
    );
  }
  if (item.licence !== undefined && !oneOf(CONTENT_LICENCES, item.licence)) {
    problem(`${path}.licence must be one of ${CONTENT_LICENCES.join(", ")}`);
  }
  if (item.attribution !== undefined && !isString(item.attribution, 300)) {
    problem(`${path}.attribution must be a text of up to 300 characters`);
  }
  if (
    item.products !== undefined &&
    !(
      Array.isArray(item.products) &&
      item.products.every((p) => typeof p === "string" && /^\d{8}$|^\d{12,14}$/.test(p))
    )
  ) {
    problem(`${path}.products must list GTIN/EAN numbers (8, 12, 13 or 14 digits)`);
  }

  if (problems.length > before) return undefined;
  return {
    key: key as string,
    category,
    names,
    spoken,
    size,
    ...(resize && Object.keys(resize).length > 0 ? { resize } : {}),
    placement,
    ...(clearance && clearance.length > 0 ? { clearance } : {}),
    ...(typeof item.symbol === "string" ? { symbol: item.symbol } : {}),
    ...(typeof item.model === "string" ? { model: item.model } : {}),
    ...(typeof item.modelDetailed === "string" ? { modelDetailed: item.modelDetailed } : {}),
    ...(oneOf(MODEL_FITS, item.modelFit) ? { modelFit: item.modelFit } : {}),
    ...(variants ? { variants } : {}),
    ...(colours ? { colours } : {}),
    ...(moving && moving.length > 0 ? { moving } : {}),
    ...(optional && optional.length > 0 ? { optional } : {}),
    ...(signals && signals.length > 0 ? { signals } : {}),
    ...(Array.isArray(item.scanCategories) && item.scanCategories.length > 0
      ? { scanCategories: item.scanCategories as ScanCategory[] }
      : {}),
    ...(typeof item.licence === "string" ? { licence: item.licence as ContentLicence } : {}),
    ...(typeof item.attribution === "string" ? { attribution: item.attribution } : {}),
    ...(Array.isArray(item.products) && item.products.length > 0
      ? { products: item.products as string[] }
      : {}),
  };
}

const VARIANT_KEY = /^[a-z][a-z0-9_]{0,39}$/;
const SLOT = /^[a-z][a-z0-9_]{0,19}$/;
const COLOUR = /^#[0-9a-f]{6}$/;

function parseVariants(
  value: unknown,
  model: unknown,
  path: string,
  problem: (m: string) => void,
): ElementVariant[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length < 2 || value.length > 12) {
    problem(`${path}.variants must list 2 to 12 variants`);
    return undefined;
  }
  const keys = new Set<string>();
  const list: ElementVariant[] = [];
  value.forEach((v, i) => {
    const at = `${path}.variants[${i}]`;
    if (!isObject(v) || typeof v.key !== "string" || !VARIANT_KEY.test(v.key) || keys.has(v.key)) {
      problem(`${at}.key must be a new word of lower-case letters, digits and _`);
      return;
    }
    keys.add(v.key);
    const names = texts(v.names, `${at}.names`, problem);
    if (!insidePath(v.model, ".glb")) problem(`${at}.model must be a .glb file inside the package`);
    if (v.symbol !== undefined && !insidePath(v.symbol, ".svg"))
      problem(`${at}.symbol must be an .svg file inside the package`);
    list.push({
      key: v.key,
      names,
      model: v.model as string,
      ...(typeof v.symbol === "string" ? { symbol: v.symbol } : {}),
    });
  });
  if (list[0] && list[0].model !== model)
    problem(`${path}.variants[0] is the default; its model must be the element's model`);
  return list;
}

function parseColours(
  value: unknown,
  path: string,
  problem: (m: string) => void,
): ElementColours[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 4) {
    problem(`${path}.colours must list up to 4 colour slots`);
    return undefined;
  }
  const slots = new Set<string>();
  return value.flatMap((c, i): ElementColours[] => {
    const at = `${path}.colours[${i}]`;
    if (!isObject(c) || typeof c.slot !== "string" || !SLOT.test(c.slot) || slots.has(c.slot)) {
      problem(`${at}.slot must name a material, lower-case letters, digits and _`);
      return [];
    }
    slots.add(c.slot);
    const names = texts(c.names, `${at}.names`, problem);
    if (!Array.isArray(c.options) || c.options.length < 1 || c.options.length > 24) {
      problem(`${at}.options must list 1 to 24 colours`);
      return [];
    }
    const keys = new Set<string>();
    const options = c.options.flatMap((o, j): ElementColourOption[] => {
      const oat = `${at}.options[${j}]`;
      if (
        !isObject(o) ||
        typeof o.key !== "string" ||
        !VARIANT_KEY.test(o.key) ||
        keys.has(o.key)
      ) {
        problem(`${oat}.key must be a new word of lower-case letters, digits and _`);
        return [];
      }
      keys.add(o.key);
      if (typeof o.value !== "string" || !COLOUR.test(o.value)) {
        problem(`${oat}.value must be a colour like "#f2f1ed"`);
        return [];
      }
      return [{ key: o.key, names: texts(o.names, `${oat}.names`, problem), value: o.value }];
    });
    return [{ slot: c.slot, names, options }];
  });
}

function parseMoving(
  value: unknown,
  path: string,
  problem: (m: string) => void,
): MovingPart[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 12) {
    problem(`${path}.moving must list up to 12 moving parts`);
    return undefined;
  }
  const seen = new Set<string>();
  return value.flatMap((m, i): MovingPart[] => {
    const at = `${path}.moving[${i}]`;
    if (!isObject(m) || typeof m.node !== "string" || !VARIANT_KEY.test(m.node)) {
      problem(`${at}.node must name a node of the model, lower-case letters, digits and _`);
      return [];
    }
    if (!oneOf(MOVING_MOTIONS, m.motion) || !oneOf(MOVING_AXES, m.axis)) {
      problem(
        `${at} needs a motion (${MOVING_MOTIONS.join(", ")}) and an axis (${MOVING_AXES.join(", ")})`,
      );
      return [];
    }
    if (seen.has(`${m.node}:${m.motion}`)) {
      problem(`${at}: a node may have each motion once`);
      return [];
    }
    seen.add(`${m.node}:${m.motion}`);
    const turns = m.motion === "swing" || m.motion === "tilt";
    const limit = turns ? 180 : 5;
    if (!isFiniteNumber(m.open) || m.open === 0 || Math.abs(m.open) > limit) {
      problem(
        `${at}.open must be a number other than 0, up to ${String(limit)} ${turns ? "degrees" : "metres"}`,
      );
      return [];
    }
    const names = texts(m.names, `${at}.names`, problem);
    return [{ node: m.node, names, motion: m.motion, axis: m.axis, open: m.open }];
  });
}

/** A part people switch on or off: a node of the model, shown when placed if `on`. */
export interface OptionalPart {
  readonly node: string;
  readonly names: Texts;
  readonly on: boolean;
}

function parseOptional(
  value: unknown,
  path: string,
  problem: (m: string) => void,
): OptionalPart[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 8) {
    problem(`${path}.optional must list up to 8 optional parts`);
    return undefined;
  }
  const seen = new Set<string>();
  return value.flatMap((o, i): OptionalPart[] => {
    const at = `${path}.optional[${i}]`;
    if (
      !isObject(o) ||
      typeof o.node !== "string" ||
      !VARIANT_KEY.test(o.node) ||
      seen.has(o.node)
    ) {
      problem(`${at}.node must name a node of the model once, lower-case letters, digits and _`);
      return [];
    }
    seen.add(o.node);
    if (typeof o.on !== "boolean") {
      problem(`${at}.on must be true or false`);
      return [];
    }
    const names = texts(o.names, `${at}.names`, problem);
    return [{ node: o.node, names, on: o.on }];
  });
}

/** What a device reports that a signal part shows (#585): a ring, a talk on the intercom, … */
export const PART_SIGNALS = ["ringing", "talking", "charging", "fault", "running"] as const;
export type PartSignal = (typeof PART_SIGNALS)[number];

/**
 * A part that lights up while the device reports an event (#585), like moving parts name what
 * opens: `node` names a node of the element's models, hidden until `signal` comes, so a view can
 * show which of several doorbells rang.
 */
export interface SignalPart {
  readonly node: string;
  readonly signal: PartSignal;
  readonly names: Texts;
}

function parseSignals(
  value: unknown,
  path: string,
  problem: (m: string) => void,
): SignalPart[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 4) {
    problem(`${path}.signals must list up to 4 signal parts`);
    return undefined;
  }
  const seen = new Set<string>();
  return value.flatMap((s, i): SignalPart[] => {
    const at = `${path}.signals[${i}]`;
    if (
      !isObject(s) ||
      typeof s.node !== "string" ||
      !VARIANT_KEY.test(s.node) ||
      seen.has(s.node)
    ) {
      problem(`${at}.node must name a node of the model once, lower-case letters, digits and _`);
      return [];
    }
    seen.add(s.node);
    if (!oneOf(PART_SIGNALS, s.signal)) {
      problem(`${at}.signal must be one of ${PART_SIGNALS.join(", ")}`);
      return [];
    }
    const names = texts(s.names, `${at}.names`, problem);
    return [{ node: s.node, signal: s.signal, names }];
  });
}

/**
 * The signal parts to show for a device's state (#585): a ringing doorbell lights its
 * ringing parts, a talk on its intercom the talking ones. Nodes of other signals stay hidden.
 */
export function shownSignals(
  signals: readonly SignalPart[] | undefined,
  state: DeviceState | undefined,
): string[] {
  if (!signals || state?.kind !== "doorbell") return [];
  const on = new Set<PartSignal>([
    ...(state.ringing ? (["ringing"] as const) : []),
    ...(state.talking ? (["talking"] as const) : []),
  ]);
  return signals.filter((s) => on.has(s.signal)).map((s) => s.node);
}

/** Where one moving part stands: turned by `value` degrees or moved by `value` metres. */
export interface PartPose {
  readonly node: string;
  readonly motion: MovingMotion;
  readonly axis: MovingAxis;
  readonly value: number;
}

/**
 * Where an element's moving parts stand for a contact sensor's state: closed
 * leaves everything at rest; tilted tilts the parts that tilt; open swings,
 * slides and lifts the rest, by the sensor's position (0 to 100) if it has one.
 * A part that both swings and tilts (a tilt-and-turn sash) only does one at a time.
 */
export function partPoses(
  moving: readonly MovingPart[] | undefined,
  state: Extract<DeviceState, { kind: "contact" }>,
): PartPose[] {
  const how = openness(state);
  const share = Math.max(0, Math.min(100, state.position ?? 100)) / 100;
  return (moving ?? []).map((part) => {
    const on = how === "tilted" ? part.motion === "tilt" : how === "open" && part.motion !== "tilt";
    const value = on ? (how === "tilted" ? part.open : part.open * share) : 0;
    return { node: part.node, motion: part.motion, axis: part.axis, value };
  });
}

/**
 * The model, symbol, colours (slot → "#rrggbb") and hidden nodes a placed piece
 * shows, from its chosen variant, colour keys and optional parts (#203, #237).
 * Unknown or missing choices fall back to the defaults, so a house stays
 * drawable when a package changes.
 */
export function elementLooks(
  element: Pick<ElementType, "model" | "symbol" | "variants" | "colours" | "optional">,
  choice: {
    readonly variant?: string;
    readonly colours?: Readonly<Record<string, string>>;
    readonly parts?: Readonly<Record<string, boolean>>;
  } = {},
): { model?: string; symbol?: string; colours: Record<string, string>; hidden: string[] } {
  const variant = element.variants?.find((v) => v.key === choice.variant) ?? element.variants?.[0];
  const colours: Record<string, string> = {};
  for (const c of element.colours ?? []) {
    const option = c.options.find((o) => o.key === choice.colours?.[c.slot]) ?? c.options[0];
    if (option) colours[c.slot] = option.value;
  }
  const model = variant?.model ?? element.model;
  const symbol = variant?.symbol ?? element.symbol;
  const hidden = (element.optional ?? [])
    .filter(
      (p) => !(choice.parts && Object.hasOwn(choice.parts, p.node) ? choice.parts[p.node] : p.on),
    )
    .map((p) => p.node);
  return { ...(model ? { model } : {}), ...(symbol ? { symbol } : {}), colours, hidden };
}

/** Checks a package's elements file (untrusted) and returns its element types. */
export function parseElementTypes(input: unknown, file = "elements.json"): ElementType[] {
  const json = checkSchema(input, file);
  const problems: string[] = [];
  if (!Array.isArray(json.elements))
    throw new PackageValidationError(file, ["elements must be a list"]);
  const keys = new Set<string>();
  const elements: ElementType[] = [];
  json.elements.forEach((item: unknown, i) => {
    const element = parseElement(item, `elements[${i}]`, problems);
    if (!element) return;
    if (keys.has(element.key))
      problems.push(`elements[${i}].key "${element.key}" is used more than once`);
    keys.add(element.key);
    elements.push(element);
  });
  if (problems.length > 0) throw new PackageValidationError(file, problems);
  return elements;
}

/**
 * Checks a whole content package: the manifest, its elements file and the
 * links between them (renamed keys must point to existing ones).
 */
export function parseElementPackage(
  manifestInput: unknown,
  elementsInput?: unknown,
): ElementPackage {
  const manifest = parsePackageManifest(manifestInput);
  if (manifest.content.elements === undefined) return { manifest, elements: [] };
  if (elementsInput === undefined) {
    throw new PackageValidationError("manifest.json", [`${manifest.content.elements} is missing`]);
  }
  const elements = parseElementTypes(elementsInput, manifest.content.elements);
  const keys = new Set(elements.map((e) => e.key));
  const problems = Object.entries(manifest.replaces)
    .filter(([from, to]) => keys.has(from) || !keys.has(to))
    .map(([from, to]) => `replaces.${from}: the old key must be gone and "${to}" must exist`);
  if (problems.length > 0) throw new PackageValidationError("manifest.json", problems);
  return { manifest, elements };
}

// ---------------------------------------------------------------------------
// Element references "package:key"

export interface ElementRef {
  readonly packageId: string;
  readonly key: string;
}

export function parseElementRef(ref: string): ElementRef | undefined {
  const at = ref.indexOf(":");
  if (at < 0) return undefined;
  const packageId = ref.slice(0, at);
  const key = ref.slice(at + 1);
  return isPackageId(packageId) && ELEMENT_KEY.test(key) ? { packageId, key } : undefined;
}

/** Whether a value names a package element as "package:key". */
export const isElementRef = (value: unknown): value is string =>
  typeof value === "string" && parseElementRef(value) !== undefined;

export const elementRef = (packageId: string, key: string): string => `${packageId}:${key}`;

export type ElementLookup =
  | { readonly found: true; readonly package: ElementPackage; readonly element: ElementType }
  /** The package is not installed (or no longer has the key): draw a block, name the package. */
  | { readonly found: false; readonly packageId?: string };

/**
 * Finds an element type among the installed packages, following renamed keys
 * (`replaces`). A missing package is not an error: the house keeps footprint
 * and height, and the caller draws a block.
 */
export function findElement(
  ref: string | undefined,
  installed: readonly ElementPackage[],
): ElementLookup {
  const parsed = ref === undefined ? undefined : parseElementRef(ref);
  if (!parsed) return { found: false };
  const pkg = installed.find((p) => p.manifest.id === parsed.packageId);
  if (!pkg) return { found: false, packageId: parsed.packageId };
  const key = pkg.manifest.replaces[parsed.key] ?? parsed.key;
  const element = pkg.elements.find((e) => e.key === key);
  return element
    ? { found: true, package: pkg, element }
    : { found: false, packageId: parsed.packageId };
}

// ---------------------------------------------------------------------------
// Placement rules as data

export interface PlacementBehaviour {
  /** Where it sits relative to a wall. */
  readonly wall: "inside" | "back-to" | "none";
  /** What carries it. */
  readonly support: "floor" | "element" | "ceiling";
  /** Whether people may turn it freely; otherwise it follows the wall. */
  readonly turnsFreely: boolean;
  /** Whether it may share floor space with the element it relates to. */
  readonly overlaps: boolean;
}

const BEHAVIOUR: Readonly<Record<PlacementRule, PlacementBehaviour>> = {
  "in-wall": { wall: "inside", support: "floor", turnsFreely: false, overlaps: false },
  "at-wall": { wall: "back-to", support: "floor", turnsFreely: false, overlaps: false },
  free: { wall: "none", support: "floor", turnsFreely: true, overlaps: false },
  under: { wall: "none", support: "floor", turnsFreely: true, overlaps: true },
  on: { wall: "none", support: "element", turnsFreely: true, overlaps: true },
  ceiling: { wall: "none", support: "ceiling", turnsFreely: true, overlaps: true },
};

/** How the editor treats a placement rule. Packages only choose the rule, never the behaviour. */
export const placementBehaviour = (rule: PlacementRule): PlacementBehaviour => BEHAVIOUR[rule];

/**
 * Whether `element` may be placed under or on `target` by its rule; for
 * "under" the element must also be lower than the target.
 */
export function fitsWith(element: ElementType, target: ElementType): boolean {
  const { rule, categories } = element.placement;
  if (rule !== "under" && rule !== "on") return false;
  if (!categories?.includes(target.category)) return false;
  return rule === "on" || element.size.height <= target.size.height;
}

/** Clamps a wanted size into the element's allowed range; sides without a range keep the default. */
export function clampSize(element: ElementType, wanted: Partial<ElementSize>): ElementSize {
  const side = (name: "width" | "depth" | "height"): number => {
    const r = element.resize?.[name];
    const value = wanted[name];
    if (!r || value === undefined || !Number.isFinite(value)) return element.size[name];
    return Math.min(r[1], Math.max(r[0], value));
  };
  return { ...element.size, width: side("width"), depth: side("depth"), height: side("height") };
}

/**
 * Scale factors that bring a model of `modelSize` (its bounding box in
 * metres) to the placed `size`, by the element's `modelFit`. The 3D view
 * applies them to x (width), y (height) and z (depth).
 */
export function modelScale(
  element: Pick<ElementType, "modelFit">,
  modelSize: Pick<ElementSize, "width" | "depth" | "height">,
  size: Pick<ElementSize, "width" | "depth" | "height">,
): { readonly x: number; readonly y: number; readonly z: number } {
  const ratio = (want: number, have: number) => (have > 0 ? want / have : 1);
  const x = ratio(size.width, modelSize.width);
  const y = ratio(size.height, modelSize.height);
  const z = ratio(size.depth, modelSize.depth);
  if (element.modelFit !== "uniform") return { x, y, z };
  const s = Math.min(x, y, z);
  return { x: s, y: s, z: s };
}

/** The element types that can stand in for a room scan category, e.g. "sofa". */
export function elementsForScanCategory(
  category: string,
  installed: readonly ElementPackage[],
): { readonly ref: string; readonly element: ElementType }[] {
  return installed.flatMap((p) =>
    p.elements
      .filter((e) => (e.scanCategories as readonly string[] | undefined)?.includes(category))
      .map((element) => ({ ref: elementRef(p.manifest.id, element.key), element })),
  );
}

// ---------------------------------------------------------------------------
// Versions

type Version = readonly [number, number, number, readonly string[]];

function parseVersion(value: string): Version | undefined {
  const text = value.trim().replace(/^v/, "");
  const dash = text.indexOf("-");
  const release = (dash < 0 ? text : text.slice(0, dash)).split(".");
  const pre = dash < 0 ? [] : text.slice(dash + 1).split(".");
  if (release.length > 3 || !release.every((part) => /^\d+$/.test(part))) return undefined;
  if (!pre.every((part) => /^[0-9A-Za-z-]+$/.test(part))) return undefined;
  const [major = 0, minor = 0, patch = 0] = release.map(Number);
  return [major, minor, patch, pre];
}

function compare(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return (a[i] as number) - (b[i] as number);
  const [pa, pb] = [a[3], b[3]];
  if (pa.length === 0 || pb.length === 0) return pb.length - pa.length;
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const x = pa[i] ?? "";
    const y = pb[i] ?? "";
    if (x === y) continue;
    const [nx, ny] = [/^\d+$/.test(x), /^\d+$/.test(y)];
    if (nx && ny) return Number(x) - Number(y);
    if (nx !== ny) return nx ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return pa.length - pb.length;
}

type Comparator = (v: Version) => boolean;

function comparator(token: string): Comparator | undefined {
  const m = /^(>=|<=|>|<|=|\^|~)?(.+)$/.exec(token);
  if (!m) return undefined;
  const op = m[1] ?? "=";
  const target = parseVersion(m[2] ?? "");
  if (!target) return undefined;
  const [major, minor] = target;
  switch (op) {
    case ">=":
      return (v) => compare(v, target) >= 0;
    case ">":
      return (v) => compare(v, target) > 0;
    case "<=":
      return (v) => compare(v, target) <= 0;
    case "<":
      return (v) => compare(v, target) < 0;
    case "=":
      return (v) => compare(v, target) === 0;
    case "~":
      return (v) => compare(v, target) >= 0 && compare(v, [major, minor + 1, 0, ["0"]]) < 0;
    default: {
      // ^: up to the next version that changes the left-most non-zero part.
      const upper: Version =
        major > 0
          ? [major + 1, 0, 0, ["0"]]
          : minor > 0
            ? [0, minor + 1, 0, ["0"]]
            : [0, 0, target[2] + 1, ["0"]];
      return (v) => compare(v, target) >= 0 && compare(v, upper) < 0;
    }
  }
}

function parseRange(range: string): Comparator[][] | undefined {
  const sets = range.split("||").map((part) =>
    part
      .trim()
      .replace(/(>=|<=|>|<|=|\^|~)\s+/g, "$1")
      .split(/\s+/)
      .filter((t) => t !== "" && t !== "*"),
  );
  const result: Comparator[][] = [];
  for (const tokens of sets) {
    const set: Comparator[] = [];
    for (const token of tokens) {
      const c = comparator(token);
      if (!c) return undefined;
      set.push(c);
    }
    result.push(set);
  }
  return result;
}

/** Whether a range such as ">=0.6.0", "^1.2.0", ">=1.0.0 <2.0.0" or "1.x || 2.x" can be read. */
export const isVersionRange = (range: string): boolean => parseRange(range) !== undefined;

/**
 * Whether `version` lies in `range`. Understands >=, >, <=, <, =, ^, ~, "*",
 * ranges joined by spaces (and) or "||" (or). Pre-releases ("0.6.0-next.3")
 * compare as SemVer says.
 */
/** Orders two SemVer versions (negative when a is older); unreadable versions sort first. */
export function compareVersions(a: string, b: string): number {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  if (!va || !vb) return (va ? 1 : 0) - (vb ? 1 : 0);
  return compare(va, vb);
}

export function satisfiesVersion(version: string, range: string): boolean {
  const v = parseVersion(version);
  const sets = parseRange(range);
  if (!v || !sets) return false;
  return sets.some((set) => set.every((c) => c(v)));
}

/**
 * What stands between a package and installation: a DomusVox that is too old,
 * or needed packages that are missing or in the wrong version. Empty when it fits.
 */
export function packageProblems(
  manifest: PackageManifest,
  domusvoxVersion: string,
  installed: readonly PackageManifest[],
): string[] {
  const problems: string[] = [];
  if (!satisfiesVersion(domusvoxVersion, manifest.domusvox)) {
    problems.push(`needs DomusVox ${manifest.domusvox}, this is ${domusvoxVersion}`);
  }
  for (const [id, range] of Object.entries(manifest.dependencies)) {
    const other = installed.find((p) => p.id === id);
    if (!other) problems.push(`needs the package ${id} ${range}`);
    else if (!satisfiesVersion(other.version, range)) {
      problems.push(`needs the package ${id} ${range}, installed is ${other.version}`);
    }
  }
  const same = installed.find((p) => p.id === manifest.id);
  if (same && same.publisher !== manifest.publisher) {
    problems.push(
      `${manifest.id} is already installed from ${same.publisher}, not from ${manifest.publisher}`,
    );
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Plan symbols

const SVG_ELEMENTS = new Set([
  "svg",
  "g",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "title",
  "desc",
]);

const utf8Length = (text: string): number => {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
};

/** Largest plan symbol in bytes. */
export const SYMBOL_LIMIT = 32 * 1024;

/**
 * Checks a 2D plan symbol: shapes and paths only, no scripts, no links, no
 * text, no event handlers, no external references. Returns the problems;
 * empty means safe to show. Deliberately strict: anything it does not
 * recognise is a problem.
 */
export function symbolProblems(svg: string): string[] {
  if (utf8Length(svg) > SYMBOL_LIMIT) return ["larger than 32 KB"];
  const problems: string[] = [];
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|<!\[CDATA\[/i.test(svg)) {
    problems.push("no DOCTYPE, entities, style sheets or CDATA allowed");
  }
  const tags = readTags(svg, problems);
  if (!tags.some((t) => t.name.toLowerCase() === "svg")) problems.push("not an SVG");
  for (const tag of tags) {
    if (!SVG_ELEMENTS.has(tag.name.toLowerCase())) problems.push(`<${tag.name}> is not allowed`);
    for (const { name, value } of tag.attributes) {
      const a = name.toLowerCase();
      if (a.startsWith("on")) problems.push(`${name} is not allowed`);
      else if (a === "href" || a.endsWith(":href") || a === "style")
        problems.push(`${name} is not allowed`);
      else if (/url\s*\(|javascript:|data:/i.test(value))
        problems.push(`${name} must not refer to anything`);
    }
  }
  return [...new Set(problems)];
}

interface Tag {
  readonly name: string;
  readonly attributes: { readonly name: string; readonly value: string }[];
}

const isNameChar = (c: string | undefined): boolean => c !== undefined && /[\w:.-]/.test(c);
const isSpace = (c: string | undefined): boolean => c !== undefined && /\s/.test(c);

/**
 * Reads the tags of an XML text in one pass (no backtracking regular
 * expressions, so hostile input cannot make it slow). Comments and the XML
 * declaration are skipped; anything it cannot read is a problem.
 */
function readTags(text: string, problems: string[]): Tag[] {
  const tags: Tag[] = [];
  let i = 0;
  const skipSpace = () => {
    while (isSpace(text[i])) i++;
  };
  const readName = (): string => {
    const start = i;
    while (isNameChar(text[i])) i++;
    return text.slice(start, i);
  };
  while (i < text.length) {
    const open = text.indexOf("<", i);
    if (open < 0) break;
    i = open + 1;
    if (text.startsWith("!--", i)) {
      const end = text.indexOf("-->", i + 3);
      i = end < 0 ? text.length : end + 3;
      continue;
    }
    if (text[i] === "?" || text[i] === "!") {
      const end = text.indexOf(">", i);
      i = end < 0 ? text.length : end + 1;
      continue;
    }
    skipSpace();
    if (text[i] === "/") i++;
    skipSpace();
    const name = readName();
    if (name === "") {
      problems.push("a tag without a name");
      continue;
    }
    const attributes: { name: string; value: string }[] = [];
    while (i < text.length && text[i] !== ">") {
      skipSpace();
      if (text[i] === "/" || text[i] === ">") {
        if (text[i] === "/") i++;
        continue;
      }
      const attr = readName();
      if (attr === "") {
        problems.push(`<${name}> cannot be read`);
        i++;
        continue;
      }
      skipSpace();
      if (text[i] !== "=") {
        problems.push(`${attr} needs a value in quotes`);
        continue;
      }
      i++;
      skipSpace();
      const quote = text[i];
      if (quote !== '"' && quote !== "'") {
        problems.push(`${attr} needs a value in quotes`);
        continue;
      }
      const end = text.indexOf(quote, i + 1);
      if (end < 0) {
        problems.push(`${attr} is not closed`);
        i = text.length;
        break;
      }
      attributes.push({ name: attr, value: text.slice(i + 1, end) });
      i = end + 1;
    }
    i++;
    tags.push({ name, attributes });
  }
  return tags;
}
