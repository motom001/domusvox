/**
 * A small reader for the XML Sweet Home 3D writes: elements and their
 * attributes only. Text, comments, processing instructions and the DTD are
 * skipped. It walks the text once, without regular expressions, so no input
 * can make it slow.
 */

export interface XmlElement {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: XmlElement[];
}

/** At most this many elements are read; a home has a few thousand. */
const ELEMENT_LIMIT = 500_000;

export class XmlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "XmlError";
  }
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decodeEntities(value: string): string {
  if (!value.includes("&")) return value;
  let out = "";
  let at = 0;
  while (at < value.length) {
    const amp = value.indexOf("&", at);
    if (amp < 0) break;
    const semi = value.indexOf(";", amp);
    out += value.slice(at, amp);
    if (semi < 0 || semi - amp > 10) {
      out += "&";
      at = amp + 1;
      continue;
    }
    const name = value.slice(amp + 1, semi);
    let char = ENTITIES[name];
    if (char === undefined && name.startsWith("#")) {
      const code = name[1] === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) char = String.fromCodePoint(code);
    }
    out += char ?? value.slice(amp, semi + 1);
    at = semi + 1;
  }
  return out + value.slice(at);
}

const isSpace = (c: string | undefined) => c === " " || c === "\n" || c === "\r" || c === "\t";
const ends = (c: string | undefined) => c === undefined || isSpace(c) || c === "/" || c === ">";

/** The root element of an XML document. */
export function parseXml(text: string): XmlElement {
  const root: XmlElement = { name: "#document", attrs: {}, children: [] };
  const stack: XmlElement[] = [root];
  let count = 0;
  let at = 0;
  const skipTo = (marker: string) => {
    const found = text.indexOf(marker, at);
    if (found < 0) throw new XmlError(`Missing ${marker}`);
    at = found + marker.length;
  };
  while (at < text.length) {
    const open = text.indexOf("<", at);
    if (open < 0) break;
    at = open + 1;
    if (text.startsWith("!--", at)) {
      skipTo("-->");
      continue;
    }
    if (text.startsWith("![CDATA[", at)) {
      skipTo("]]>");
      continue;
    }
    if (text[at] === "?" || text[at] === "!") {
      // A declaration or the DOCTYPE, possibly with an inner subset in brackets.
      const bracket = text.indexOf("[", at);
      const close = text.indexOf(">", at);
      if (close < 0) throw new XmlError("Missing >");
      if (bracket >= 0 && bracket < close) skipTo("]>");
      else at = close + 1;
      continue;
    }
    if (text[at] === "/") {
      const close = text.indexOf(">", at);
      if (close < 0) throw new XmlError("Missing >");
      const name = text.slice(at + 1, close).trim();
      const top = stack[stack.length - 1];
      if (stack.length < 2 || top?.name !== name) throw new XmlError(`Unexpected </${name}>`);
      stack.pop();
      at = close + 1;
      continue;
    }
    const nameStart = at;
    while (!ends(text[at])) at++;
    const name = text.slice(nameStart, at);
    if (!name) throw new XmlError("Empty element name");
    const attrs: Record<string, string> = {};
    let selfClosing = false;
    for (;;) {
      while (isSpace(text[at])) at++;
      const c = text[at];
      if (c === undefined) throw new XmlError(`Unclosed <${name}>`);
      if (c === ">") {
        at++;
        break;
      }
      if (c === "/") {
        selfClosing = true;
        at++;
        continue;
      }
      const attrStart = at;
      while (text[at] !== undefined && text[at] !== "=" && !isSpace(text[at]) && text[at] !== ">")
        at++;
      const attr = text.slice(attrStart, at);
      while (isSpace(text[at])) at++;
      if (text[at] !== "=") throw new XmlError(`Attribute ${attr} has no value`);
      at++;
      while (isSpace(text[at])) at++;
      const quote = text[at];
      if (quote !== '"' && quote !== "'") throw new XmlError(`Attribute ${attr} is not quoted`);
      const valueEnd = text.indexOf(quote, at + 1);
      if (valueEnd < 0) throw new XmlError(`Attribute ${attr} is not closed`);
      if (!Object.hasOwn(attrs, attr) && attr !== "__proto__")
        attrs[attr] = decodeEntities(text.slice(at + 1, valueEnd));
      at = valueEnd + 1;
    }
    if (++count > ELEMENT_LIMIT) throw new XmlError("Too many elements");
    const element: XmlElement = { name, attrs, children: [] };
    stack[stack.length - 1]?.children.push(element);
    if (!selfClosing) stack.push(element);
  }
  if (stack.length > 1) throw new XmlError(`Unclosed <${stack[stack.length - 1]?.name ?? ""}>`);
  return root;
}
