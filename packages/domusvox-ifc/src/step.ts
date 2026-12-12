/**
 * A small reader for STEP physical files (ISO 10303-21), the text form of IFC.
 * It reads the DATA section into entities with their attributes and nothing
 * more: no schema, no geometry. It walks the text once, character by
 * character, without regular expressions, so no input can make it slow.
 */

/** An attribute value. */
export type StepValue =
  | null // $ (unset) or * (derived)
  | number
  | string // a string, already decoded
  | { readonly ref: number } // #123
  | { readonly enum: string } // .ELEMENT.
  | { readonly type: string; readonly value: StepValue } // IFCLABEL('x')
  | readonly StepValue[];

export interface StepEntity {
  readonly id: number;
  /** The entity type in upper case, e.g. "IFCWALL". */
  readonly type: string;
  readonly args: readonly StepValue[];
}

export class StepError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StepError";
  }
}

const isDigit = (c: string | undefined) => c !== undefined && c >= "0" && c <= "9";

/** At most this many entities are read; a house has some ten to hundred thousand. */
const ENTITY_LIMIT = 2_000_000;
/** Lists deeper than this are refused. */
const DEPTH_LIMIT = 64;

/** Decodes the escapes of STEP strings: '' for ', \X\hh, \X2\hhhh…\X0\, \S\c. */
function decodeString(raw: string): string {
  if (!raw.includes("\\") && !raw.includes("''")) return raw;
  let out = "";
  let i = 0;
  while (i < raw.length) {
    const c = raw[i] ?? "";
    if (c === "'" && raw[i + 1] === "'") {
      out += "'";
      i += 2;
      continue;
    }
    if (c === "\\" && raw.startsWith("\\X2\\", i)) {
      const end = raw.indexOf("\\X0\\", i + 4);
      if (end < 0) break;
      const hex = raw.slice(i + 4, end);
      for (let h = 0; h + 4 <= hex.length; h += 4) {
        const code = parseInt(hex.slice(h, h + 4), 16);
        if (Number.isFinite(code)) out += String.fromCharCode(code);
      }
      i = end + 4;
      continue;
    }
    if (c === "\\" && raw.startsWith("\\X4\\", i)) {
      const end = raw.indexOf("\\X0\\", i + 4);
      if (end < 0) break;
      const hex = raw.slice(i + 4, end);
      for (let h = 0; h + 8 <= hex.length; h += 8) {
        const code = parseInt(hex.slice(h, h + 8), 16);
        if (Number.isFinite(code) && code <= 0x10ffff) out += String.fromCodePoint(code);
      }
      i = end + 4;
      continue;
    }
    if (c === "\\" && raw.startsWith("\\X\\", i)) {
      const code = parseInt(raw.slice(i + 3, i + 5), 16);
      if (Number.isFinite(code)) out += String.fromCharCode(code);
      i += 5;
      continue;
    }
    if (c === "\\" && raw.startsWith("\\S\\", i)) {
      out += String.fromCharCode((raw.charCodeAt(i + 3) || 0) + 128);
      i += 4;
      continue;
    }
    if (c === "\\" && raw[i + 1] === "\\") {
      out += "\\";
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

const isSpace = (c: string | undefined) => c === " " || c === "\n" || c === "\r" || c === "\t";
const isWordChar = (c: string | undefined) =>
  c !== undefined &&
  ((c >= "A" && c <= "Z") || (c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c === "_");
const isNumberChar = (c: string | undefined) =>
  c !== undefined &&
  ((c >= "0" && c <= "9") || c === "." || c === "-" || c === "+" || c === "E" || c === "e");

/** Reads the entities of a STEP file, by id. */
export function parseStep(text: string): Map<number, StepEntity> {
  const entities = new Map<number, StepEntity>();
  const dataAt = text.indexOf("DATA;");
  if (!text.trimStart().startsWith("ISO-10303-21") || dataAt < 0)
    throw new StepError("Not a STEP file");
  let at = dataAt + 5;

  const skipTrivia = () => {
    for (;;) {
      while (isSpace(text[at])) at++;
      if (text[at] === "/" && text[at + 1] === "*") {
        const end = text.indexOf("*/", at + 2);
        if (end < 0) throw new StepError("Unclosed comment");
        at = end + 2;
        continue;
      }
      return;
    }
  };

  const readValue = (depth: number): StepValue => {
    if (depth > DEPTH_LIMIT) throw new StepError("Too deep");
    skipTrivia();
    const c = text[at];
    if (c === "$" || c === "*") {
      at++;
      return null;
    }
    if (c === "'") {
      let end = at + 1;
      for (;;) {
        const q = text.indexOf("'", end);
        if (q < 0) throw new StepError("Unclosed string");
        if (text[q + 1] === "'") {
          end = q + 2;
          continue;
        }
        const raw = text.slice(at + 1, q);
        at = q + 1;
        return decodeString(raw);
      }
    }
    if (c === "#") {
      at++;
      const start = at;
      while (isDigit(text[at])) at++;
      return { ref: Number(text.slice(start, at)) };
    }
    if (c === ".") {
      const end = text.indexOf(".", at + 1);
      if (end < 0) throw new StepError("Unclosed enumeration");
      const value = text.slice(at + 1, end);
      at = end + 1;
      return { enum: value };
    }
    if (c === "(") {
      at++;
      return readList(depth + 1);
    }
    if (c === '"') {
      // A binary value: kept as its hex text.
      const end = text.indexOf('"', at + 1);
      if (end < 0) throw new StepError("Unclosed binary");
      const value = text.slice(at + 1, end);
      at = end + 1;
      return value;
    }
    if (isNumberChar(c)) {
      const start = at;
      while (isNumberChar(text[at])) at++;
      const n = Number(text.slice(start, at));
      return Number.isFinite(n) ? n : null;
    }
    if (isWordChar(c)) {
      // A typed value such as IFCLABEL('Kitchen').
      const start = at;
      while (isWordChar(text[at])) at++;
      const type = text.slice(start, at).toUpperCase();
      skipTrivia();
      if (text[at] !== "(") throw new StepError(`Unexpected ${type}`);
      at++;
      const inner = readList(depth + 1);
      return { type, value: inner.length === 1 ? (inner[0] ?? null) : inner };
    }
    throw new StepError(`Unexpected character ${c ?? "end"}`);
  };

  /** Reads values up to the closing bracket; the opening one is already read. */
  const readList = (depth: number): StepValue[] => {
    const values: StepValue[] = [];
    skipTrivia();
    if (text[at] === ")") {
      at++;
      return values;
    }
    for (;;) {
      values.push(readValue(depth));
      skipTrivia();
      const c = text[at];
      at++;
      if (c === ")") return values;
      if (c !== ",") throw new StepError(`Expected , or ) but found ${c ?? "end"}`);
    }
  };

  for (;;) {
    skipTrivia();
    if (text.startsWith("ENDSEC", at)) break;
    if (text[at] !== "#") throw new StepError("Expected an entity");
    at++;
    const start = at;
    while (isDigit(text[at])) at++;
    const id = Number(text.slice(start, at));
    skipTrivia();
    if (text[at] !== "=") throw new StepError(`Expected = after #${String(id)}`);
    at++;
    skipTrivia();
    let type: string;
    let args: StepValue[] = [];
    if (text[at] === "(") {
      // A complex entity: (TYPEA(...) TYPEB(...)); its parts are joined in order.
      at++;
      const parts: string[] = [];
      for (;;) {
        skipTrivia();
        if (text[at] === ")") {
          at++;
          break;
        }
        const s = at;
        while (isWordChar(text[at])) at++;
        parts.push(text.slice(s, at).toUpperCase());
        skipTrivia();
        if (text[at] !== "(") throw new StepError("Broken complex entity");
        at++;
        args = args.concat(readList(1));
      }
      type = parts.join("+");
    } else {
      const s = at;
      while (isWordChar(text[at])) at++;
      type = text.slice(s, at).toUpperCase();
      skipTrivia();
      if (text[at] !== "(") throw new StepError(`Expected ( after ${type}`);
      at++;
      args = readList(1);
    }
    skipTrivia();
    if (text[at] !== ";") throw new StepError(`Expected ; after #${String(id)}`);
    at++;
    if (entities.size >= ENTITY_LIMIT) throw new StepError("Too many entities");
    entities.set(id, { id, type, args });
  }
  return entities;
}
