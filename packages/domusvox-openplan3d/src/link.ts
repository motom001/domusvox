import { OPENPLAN3D_APP, type OpenPlan } from "./convert.ts";

/** Longest link payload openPlan3D takes, in characters; bigger plans go as a file. */
export const LINK_LIMIT = 262_144;

/** `text` without `char` at its ends (a loop, not a regular expression, so long runs stay fast). */
export function trimChar(text: string, char: string, start = true): string {
  let from = 0;
  let to = text.length;
  while (start && from < to && text[from] === char) from++;
  while (to > from && text[to - 1] === char) to--;
  return text.slice(from, to);
}

/** JSON with every object's keys in order and no spaces, as openPlan3D writes it. */
export function sortedJson(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .map((k) => [k, sort((v as Record<string, unknown>)[k])]),
      );
    return v;
  };
  return JSON.stringify(sort(value));
}

/** `bytes` through a compression or decompression stream. */
export async function pipe(
  bytes: Uint8Array,
  stream: TransformStream<Uint8Array, Uint8Array>,
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  void writer.write(bytes).then(() => writer.close());
  const reader = stream.readable.getReader();
  const parts: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function base64url(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

function fromBase64url(text: string): Uint8Array {
  const plain = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(plain, (c) => c.charCodeAt(0));
}

/** Why a link could not be made: too big for a link, or the browser cannot compress. */
export class OpenPlanLinkError extends Error {
  constructor(readonly reason: "too-large" | "unsupported") {
    super(
      reason === "too-large" ? "The plan is too big for a link." : "This browser cannot compress.",
    );
    this.name = "OpenPlanLinkError";
  }
}

/**
 * The link that opens a plan in openPlan3D: the plan, compressed (raw
 * DEFLATE) and base64url-encoded, after `#/import/v1/`. Browsers never send
 * what follows `#` to a server, so nothing is uploaded.
 */
export async function openPlanLink(
  plan: OpenPlan,
  origin: string = OPENPLAN3D_APP,
): Promise<string> {
  if (typeof CompressionStream === "undefined") throw new OpenPlanLinkError("unsupported");
  const bytes = new TextEncoder().encode(sortedJson(plan));
  const payload = base64url(
    await pipe(
      bytes,
      new CompressionStream("deflate-raw") as unknown as TransformStream<Uint8Array, Uint8Array>,
    ),
  );
  if (payload.length > LINK_LIMIT) throw new OpenPlanLinkError("too-large");
  return `${trimChar(origin, "/", false)}/#/import/v1/${payload}`;
}

/** The plan in an openPlan3D link, e.g. one shared back. */
export async function planFromLink(link: string): Promise<unknown> {
  const marker = "#/import/v1/";
  const at = link.indexOf(marker);
  if (at < 0) throw new Error("Not an openPlan3D link.");
  const bytes = await pipe(
    fromBase64url(link.slice(at + marker.length)),
    new DecompressionStream("deflate-raw") as unknown as TransformStream<Uint8Array, Uint8Array>,
  );
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
}

/** The file name openPlan3D gives a plan: `<name>-openplan3d.json`. */
export function openPlanFileName(name: string): string {
  const safe = trimChar(name.replace(/[^A-Za-z0-9]+/g, "-"), "-");
  return `${safe || "plan"}-openplan3d.json`;
}
