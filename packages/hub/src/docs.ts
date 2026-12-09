/**
 * Documents the pages kept in the browser until now, kept on the DomusVox
 * server instead, so every device shows the same (#685): the contact
 * directory, the data sources, what a home switched on, and so on.
 *
 *   GET /api/docs/<name>                  a document for all homes, e.g. the contacts
 *   PUT /api/docs/<name>                  { value, base }: saves it
 *   GET /api/homes/<home>/docs/<name>     a document of one home
 *   PUT /api/homes/<home>/docs/<name>     { value, base }: saves it
 *
 * Reading answers { value, rev, at }, or 404 with { rev: 0 } while nothing is kept. Every save
 * names the revision it started from (`base`, 0 for a new document): if another
 * device saved in between, the answer is 409 with what is kept now, so no
 * device overwrites another one's change unseen. Only the names in DOCS are
 * kept; everything else is 404.
 */
/* File names here are the configured data folder plus a name from DOCS and a
   checked home id ([a-z0-9-]), never other text from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { readJson, sameOrigin, sendJson } from "./server.ts";
import { docPlaceOf, type DocPlace } from "./docs-names.ts";

export * from "./docs-names.ts";

/** An openPlan3D project with photos stays far below this. */
export const DOC_BODY_LIMIT = 8 * 1024 * 1024;

export interface KeptDoc {
  readonly value: unknown;
  /** Counts up with every save, from 1. */
  readonly rev: number;
  /** When it was saved last (ISO). */
  readonly at: string;
}

export type SaveResult =
  | { readonly ok: true; readonly doc: KeptDoc }
  | { readonly ok: false; readonly kept: KeptDoc | undefined };

export interface DocStore {
  get(place: DocPlace): Promise<KeptDoc | undefined>;
  /** Saves if `base` is the revision kept now (0: none kept yet). */
  put(place: DocPlace, value: unknown, base: number, at: string): Promise<SaveResult>;
}

const keyOf = (place: DocPlace) => `${place.home ?? ""}/${place.name}`;

function parseKept(raw: unknown): KeptDoc | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { value, rev, at } = raw as Record<string, unknown>;
  if (!Number.isInteger(rev) || (rev as number) < 1 || typeof at !== "string") return undefined;
  return { value, rev: rev as number, at };
}

/**
 * Keeps documents in memory, or as JSON files in the data folder when given
 * one: docs/<name>.json for all homes, homes/<home>/docs/<name>.json for one.
 * Saves run one after the other, so two at once never both win.
 */
export class FileDocStore implements DocStore {
  readonly #folder: string | undefined;
  readonly #memory = new Map<string, KeptDoc>();
  #queue: Promise<unknown> = Promise.resolve();

  constructor(folder?: string) {
    this.#folder = folder;
  }

  #file(place: DocPlace): string | undefined {
    if (!this.#folder) return undefined;
    return place.home === undefined
      ? join(this.#folder, "docs", `${place.name}.json`)
      : join(this.#folder, "homes", place.home, "docs", `${place.name}.json`);
  }

  async #read(place: DocPlace): Promise<KeptDoc | undefined> {
    const file = this.#file(place);
    if (!file) return this.#memory.get(keyOf(place));
    try {
      return parseKept(JSON.parse(await readFile(file, "utf8")));
    } catch {
      return undefined;
    }
  }

  async get(place: DocPlace): Promise<KeptDoc | undefined> {
    await this.#queue;
    return this.#read(place);
  }

  put(place: DocPlace, value: unknown, base: number, at: string): Promise<SaveResult> {
    const run = this.#queue.then(async (): Promise<SaveResult> => {
      const kept = await this.#read(place);
      if ((kept?.rev ?? 0) !== base) return { ok: false, kept };
      const doc: KeptDoc = { value, rev: base + 1, at };
      const file = this.#file(place);
      if (!file) {
        this.#memory.set(keyOf(place), doc);
        return { ok: true, doc };
      }
      await mkdir(dirname(file), { recursive: true });
      // Written next to it first, so a crash never leaves half a file.
      await writeFile(`${file}.next`, JSON.stringify(doc));
      await rename(`${file}.next`, file);
      return { ok: true, doc };
    });
    this.#queue = run.catch(() => undefined);
    return run;
  }
}

/** Answers the requests for documents. Returns false for every other path. */
export async function handleDocRequest(
  req: IncomingMessage,
  res: ServerResponse,
  store: DocStore,
  headers: Readonly<Record<string, string>> = {},
  now: () => string = () => new Date().toISOString(),
): Promise<boolean> {
  const path = new URL(req.url ?? "/", "http://domusvox").pathname;
  const place = docPlaceOf(path);
  if (place === undefined) return false;
  if (place === "unknown") {
    sendJson(res, 404, { error: "No such document." }, headers);
    return true;
  }
  if (req.method === "GET" || req.method === "HEAD") {
    const doc = await store.get(place);
    // rev 0 tells a page that this server keeps documents, only not this one yet.
    if (!doc) sendJson(res, 404, { error: "Nothing kept yet.", rev: 0 }, headers);
    else sendJson(res, 200, doc, { ...headers, "Cache-Control": "no-store" });
    return true;
  }
  if (req.method !== "PUT") {
    res.writeHead(405, { ...headers, Allow: "GET, HEAD, PUT" }).end();
    return true;
  }
  if (!sameOrigin(req)) {
    sendJson(res, 403, { error: "Changes are only accepted from DomusVox itself." }, headers);
    return true;
  }
  const body = (await readJson(req, DOC_BODY_LIMIT)) as
    { value?: unknown; base?: unknown } | undefined;
  if (!body || !("value" in body) || !Number.isInteger(body.base) || (body.base as number) < 0) {
    sendJson(
      res,
      400,
      { error: "A document needs a value and the revision it starts from." },
      headers,
    );
    return true;
  }
  const saved = await store.put(place, body.value, body.base as number, now());
  if (saved.ok) sendJson(res, 200, saved.doc, headers);
  else
    sendJson(res, 409, { error: "Changed on another device.", kept: saved.kept ?? null }, headers);
  return true;
}
