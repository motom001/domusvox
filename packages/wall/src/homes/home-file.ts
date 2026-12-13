import { localize, parseHouse, type House } from "@domusvox/core";

/**
 * One home as a file (#806): its name and its whole house, with fuse box, network,
 * lines, plot and memory, so it can be taken to another device or handed over and
 * come back as a home of its own. The plan editor's DomusVox file (a bare house) is
 * read too.
 */
export const HOME_FILE_FORMAT = "domusvox-home";
export const HOME_FILE_VERSION = 1;

export interface HomeFile {
  readonly format: typeof HOME_FILE_FORMAT;
  readonly version: typeof HOME_FILE_VERSION;
  readonly name: string;
  readonly house: House;
}

/** The file of one home, as text. */
export function homeFileText(name: string, house: House): string {
  const file: HomeFile = { format: HOME_FILE_FORMAT, version: HOME_FILE_VERSION, name, house };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** A file name for the home: its name in safe letters, then ".domusvox.json". */
export function homeFileName(name: string): string {
  const safe = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 60);
  return `${safe || "zuhause"}.domusvox.json`;
}

/**
 * Reads a home file or a bare DomusVox house; throws when it is neither or the house is
 * not valid. The name is the file's, else the house's in the language.
 */
export function readHomeFile(text: string, language: string): { name: string; house: House } {
  const value: unknown = JSON.parse(text);
  const wrapped =
    typeof value === "object" &&
    value !== null &&
    (value as { format?: unknown }).format === HOME_FILE_FORMAT;
  const raw = wrapped ? (value as { house?: unknown }).house : value;
  const house = parseHouse(raw);
  const given = wrapped ? (value as { name?: unknown }).name : undefined;
  const own = typeof given === "string" ? given.trim() : "";
  const name = own === "" ? localize(house.building.name, language) : own;
  return { name: name.trim().slice(0, 60), house };
}
