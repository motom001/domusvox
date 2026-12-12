/**
 * Bring your plan from another planner (#742): people who drew their home
 * somewhere else drop the file or ZIP they exported there, and DomusVox finds
 * out by itself what it is.
 *
 * This module only recognises files and describes where they come from. It
 * reads nothing but the first bytes, the names inside a ZIP and, for JSON, the
 * shape of the top level. Reading a format into a house is the job of one
 * function package per format (`@domusvox/floorplan3d`, `@domusvox/openplan3d`,
 * `@domusvox/roomplan`, later Sweet Home 3D and Floorplanner), each loaded
 * only when such a file is dropped, and each answering as a `PlanImporter`.
 */
import type { House } from "./model.ts";

// The core runs in the browser and in Node.js, both of which have TextDecoder;
// the core's own types leave the DOM out, so only what is used is named here.
declare const TextDecoder: new (
  label?: string,
  options?: { fatal?: boolean },
) => { decode(input: Uint8Array): string };

/** File formats DomusVox recognises, whether it can read them yet or not. */
export type PlanFormat =
  | "sh3d" // Sweet Home 3D: ZIP with Home.xml
  | "fml" // Floorplanner: FML JSON, alone or in the export ZIP
  | "floorplan3d" // 3D Floorplan for Home Assistant: JSON
  | "openplan3d" // openPlan3D: JSON, project ZIP or handoff JSON
  | "usdz" // room scan (Apple RoomPlan, magicplan, Polycam)
  | "gltf" // 3D model (Polycam and others): GLB or glTF in a ZIP
  | "ifc" // BIM model from the architect or magicplan
  | "dxf" // 2D CAD drawing (Planner 5D, magicplan, architects)
  | "dwg" // 2D CAD drawing in AutoCAD's own format
  | "pdf" // a printed plan
  | "image"; // a photo or screenshot of a plan

/** The programs and ways people may have started in: the tiles of "Where did you start?". */
export type PlanSource =
  | "sweethome3d"
  | "floorplanner"
  | "magicplan"
  | "planner5d"
  | "roomsketcher"
  | "scan"
  | "openplan3d"
  | "floorplan3d"
  | "smarthome"
  | "architect"
  | "picture";

export interface PlanSourceInfo {
  readonly id: PlanSource;
  /** What this program can hand over, the best first. Empty: nothing to upload (the smart home). */
  readonly formats: readonly PlanFormat[];
  /** The program charges for the export DomusVox needs; the tile says so plainly. */
  readonly paidExport: boolean;
}

/**
 * The tiles, in the order people most likely need them. Checked on
 * 12 December 2026 against each program's own help pages.
 */
export const PLAN_SOURCES: readonly PlanSourceInfo[] = [
  { id: "sweethome3d", formats: ["sh3d"], paidExport: false },
  { id: "floorplanner", formats: ["fml", "image"], paidExport: true },
  { id: "magicplan", formats: ["ifc", "usdz", "dxf", "pdf"], paidExport: true },
  { id: "planner5d", formats: ["dxf", "dwg", "image"], paidExport: true },
  { id: "roomsketcher", formats: ["pdf", "image"], paidExport: false },
  { id: "scan", formats: ["usdz", "gltf"], paidExport: false },
  { id: "openplan3d", formats: ["openplan3d"], paidExport: false },
  { id: "floorplan3d", formats: ["floorplan3d"], paidExport: false },
  { id: "smarthome", formats: [], paidExport: false },
  { id: "architect", formats: ["ifc", "dxf", "dwg", "pdf"], paidExport: false },
  { id: "picture", formats: ["image", "pdf"], paidExport: false },
];

export interface DetectedPlan {
  readonly format: PlanFormat;
  /** The program the file names as its maker, where it says so (an IFC or USDZ from magicplan). */
  readonly source?: PlanSource;
}

/** What one floor brings, for the check before taking a plan over. */
export interface PlanFloorSummary {
  readonly name: string;
  readonly rooms: number;
  readonly walls: number;
  readonly doors: number;
  readonly windows: number;
  readonly devices: number;
}

/** Something a reader does not take over, with how many and which. */
export interface PlanLeftOut {
  readonly kind: string;
  readonly count: number;
  readonly names: readonly string[];
}

/** The answer of a reader: a proposal the person checks, never a change by itself. */
export type PlanImportResult =
  | { readonly ok: false; readonly error: string }
  | {
      readonly ok: true;
      readonly house: House;
      readonly floors: readonly PlanFloorSummary[];
      readonly leftOut: readonly PlanLeftOut[];
    };

/** One reader per format, in a function package of its own. */
export interface PlanImporter {
  readonly format: PlanFormat;
  read(bytes: Uint8Array, name: string): PlanImportResult | Promise<PlanImportResult>;
}

/** Largest file DomusVox looks into; larger ones are refused before reading (as for packages). */
export const PLAN_FILE_LIMIT = 128 * 1024 * 1024;

/** At most this many names are read from a ZIP. */
const ZIP_NAME_LIMIT = 10_000;

const startsWith = (bytes: Uint8Array, ...sig: number[]) =>
  bytes.length >= sig.length && sig.every((b, i) => bytes[i] === b);

const ascii = (bytes: Uint8Array, from: number, length: number) =>
  new TextDecoder("latin1").decode(bytes.subarray(from, Math.min(bytes.length, from + length)));

/**
 * The names of the files in a ZIP archive, from its central directory, without
 * unpacking anything. An empty list when it is no ZIP or a broken one.
 */
export function zipEntryNames(bytes: Uint8Array): string[] {
  if (!startsWith(bytes, 0x50, 0x4b, 0x03, 0x04)) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record sits in the last 64 KiB + 22 bytes (it may carry a comment).
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return [];
  const count = Math.min(view.getUint16(end + 10, true), ZIP_NAME_LIMIT);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const names: string[] = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return names;
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    if (at + 46 + nameLength > bytes.length) return names;
    names.push(decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength)));
    at += 46 + nameLength + extra + comment;
  }
  return names;
}

const baseName = (path: string) => (path.split("/").pop() ?? path).toLowerCase();
const extension = (path: string) => {
  const base = baseName(path);
  const dot = base.lastIndexOf(".");
  return dot < 0 ? "" : base.slice(dot + 1);
};

/** What a ZIP holds, judged by the names inside. */
function detectZip(names: readonly string[], fileName: string): DetectedPlan | undefined {
  const bases = names.map(baseName);
  const exts = new Set(names.map(extension));
  // Sweet Home 3D since 5.3 writes Home.xml next to the serialised Home entry.
  if (names.includes("Home.xml") || (names.includes("Home") && extension(fileName) === "sh3d"))
    return { format: "sh3d", source: "sweethome3d" };
  if (exts.has("fml")) return { format: "fml", source: "floorplanner" };
  if (bases.includes("web.json") || bases.includes("plan.json"))
    return { format: "openplan3d", source: "openplan3d" };
  if (extension(fileName) === "usdz" || exts.has("usdc") || exts.has("usda"))
    return { format: "usdz" };
  if (exts.has("gltf") || exts.has("glb")) return { format: "gltf" };
  if (exts.has("ifc")) return { format: "ifc" };
  if (exts.has("dxf")) return { format: "dxf" };
  if (exts.has("dwg")) return { format: "dwg" };
  return undefined;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** What a JSON file holds, judged by the shape of its top level. */
function detectJson(data: unknown): DetectedPlan | undefined {
  if (!isObject(data)) return undefined;
  // Floorplanner's API wraps the project; its export does not.
  if (isObject(data.project) && Array.isArray(data.project.floors)) return detectJson(data.project);
  if (isObject(data.building) && Array.isArray(data.building.floors))
    return { format: "floorplan3d", source: "floorplan3d" };
  const floors = Array.isArray(data.floors) ? data.floors.filter(isObject) : [];
  // FML: every floor holds its drawings as `designs`, walls with points `a` and `b`.
  if (floors.some((f) => Array.isArray(f.designs)))
    return { format: "fml", source: "floorplanner" };
  // openPlan3D: the handoff format has walls at the top, its web project per floor.
  if (Array.isArray(data.walls) || floors.some((f) => Array.isArray(f.walls)))
    return { format: "openplan3d", source: "openplan3d" };
  return undefined;
}

/** Text at the start of a file, for formats that announce themselves in words. */
function head(bytes: Uint8Array, length = 4096): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, length));
}

/** The maker a file names in its first lines, where we know it. */
function makerIn(text: string): PlanSource | undefined {
  return /magicplan/i.test(text) ? "magicplan" : undefined;
}

/**
 * Which kind of plan a file is, from its content: the name only breaks a tie
 * (a Sweet Home 3D file saved by a version before 5.3). Undefined when
 * DomusVox does not know it; the page then asks "Where did you start?".
 */
export function detectPlanFile(bytes: Uint8Array, fileName = ""): DetectedPlan | undefined {
  if (bytes.length === 0) return undefined;
  if (startsWith(bytes, 0x50, 0x4b, 0x03, 0x04)) {
    const found = detectZip(zipEntryNames(bytes), fileName);
    if (found?.format === "usdz") {
      const source = makerIn(ascii(bytes, 0, 64 * 1024));
      return source ? { ...found, source } : found;
    }
    return found;
  }
  if (startsWith(bytes, 0x67, 0x6c, 0x54, 0x46)) return { format: "gltf" }; // "glTF"
  if (startsWith(bytes, 0x25, 0x50, 0x44, 0x46)) return { format: "pdf" }; // "%PDF"
  if (
    startsWith(bytes, 0x89, 0x50, 0x4e, 0x47) || // PNG
    startsWith(bytes, 0xff, 0xd8, 0xff) || // JPEG
    (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") ||
    /^ftyp(heic|heix|mif1|avif)/.test(ascii(bytes, 4, 8))
  )
    return { format: "image" };
  if (/^AC10\d\d/.test(ascii(bytes, 0, 6))) return { format: "dwg" };

  const text = head(bytes).replace(/^\uFEFF/, "");
  const trimmed = text.trimStart();
  if (trimmed.startsWith("ISO-10303-21")) {
    const source = makerIn(text);
    return source ? { format: "ifc", source } : { format: "ifc" };
  }
  // DXF: pairs of group code and value, starting with "0" and "SECTION".
  if (/^0[ \t]*\r?\n[ \t]*SECTION\b/.test(trimmed) || /^999[ \t]*\r?\n/.test(trimmed))
    return { format: "dxf" };
  if (trimmed.startsWith("{")) {
    try {
      return detectJson(JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/, "")));
    } catch {
      return undefined;
    }
  }
  if (trimmed.startsWith("<svg") || /^<\?xml[^>]*>\s*<svg/.test(trimmed))
    return { format: "image" };
  // FML in its older XML form says so only by its name.
  if (trimmed.startsWith("<") && extension(fileName) === "fml")
    return { format: "fml", source: "floorplanner" };
  return undefined;
}
