/**
 * Smart home systems added in the Workbench (D53): address and key are kept
 * on this server, in the data folder, never in a browser. Keys are never
 * sent back; a view only learns whether a system is set up and its address.
 *
 *   GET    /api/sources          every kind of system DomusVox knows, and how it is set up
 *   PUT    /api/sources/<id>     { values } sets it up (or changes it) and connects
 *   DELETE /api/sources/<id>     takes it away
 *
 * A system set up through environment variables is locked: it can only be
 * changed where it was set up.
 */
/* File names here are the configured data folder plus the id of a known kind
   of system ("homey"), never text from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { SourceInfo } from "./messages.ts";
import { readJson, sameOrigin, sendJson, type DeviceHub, type Source } from "./server.ts";

/** One kind of smart home system that can be added, e.g. Homey. */
export interface SourceKind {
  readonly id: string;
  readonly name: string;
  /** The values it needs, e.g. ["address", "apiKey"]. */
  readonly fields: readonly string[];
  /** Fields never sent back to a browser. */
  readonly secret: readonly string[];
  /** A source for these values; throws if they cannot work (e.g. no valid address). */
  create(values: Readonly<Record<string, string>>): Source;
}

/** What a view learns about one kind of system. */
export interface SourceSetup {
  readonly id: string;
  readonly name: string;
  readonly fields: readonly string[];
  /** Set up, here or through the environment. */
  readonly set: boolean;
  /** Set up through environment variables: only changeable there. */
  readonly locked: boolean;
  /** The values that are not secret, e.g. the address. */
  readonly values: Readonly<Record<string, string>>;
  /** Where the values are kept: on "disk" (data folder) or in "memory" until restart. */
  readonly kept: "disk" | "memory";
  readonly status?: SourceInfo;
}

export interface SourceSettingsOptions {
  readonly kinds: readonly SourceKind[];
  /** Folder for the settings; leave out to keep them in memory only. */
  readonly dir?: string | undefined;
  /** Ids of systems set up through the environment. */
  readonly locked?: readonly string[];
  /** How long to wait for a newly added system to answer, in ms (default 6000). */
  readonly answerMs?: number;
}

export class SourceSettings {
  private readonly memory = new Map<string, Record<string, string>>();
  private kept: "disk" | "memory" = "memory";

  constructor(
    private readonly hub: DeviceHub,
    private readonly options: SourceSettingsOptions,
  ) {}

  kind(id: string): SourceKind | undefined {
    return this.options.kinds.find((k) => k.id === id);
  }

  private file(id: string): string | undefined {
    return this.options.dir ? join(this.options.dir, `${id}.json`) : undefined;
  }

  /** Reads what was set up before and connects it; call once at start. */
  async load(): Promise<void> {
    if (this.options.dir) {
      try {
        await mkdir(this.options.dir, { recursive: true, mode: 0o700 });
        this.kept = "disk";
      } catch {
        this.kept = "memory";
      }
    }
    for (const kind of this.options.kinds) {
      if (this.options.locked?.includes(kind.id)) continue;
      const file = this.file(kind.id);
      if (!file) continue;
      try {
        const values = JSON.parse(await readFile(file, "utf8")) as Record<string, string>;
        this.memory.set(kind.id, values);
        this.hub.add(kind.create(values));
      } catch {
        // Nothing set up yet, or a file that cannot be used: start without it.
      }
    }
  }

  setups(): SourceSetup[] {
    const status = this.hub.status().sources;
    return this.options.kinds.map((kind) => {
      const locked = this.options.locked?.includes(kind.id) ?? false;
      const values = this.memory.get(kind.id) ?? {};
      const shown = Object.fromEntries(
        Object.entries(values).filter(([field]) => !kind.secret.includes(field)),
      );
      const info = status.find((s) => s.id === kind.id);
      return {
        id: kind.id,
        name: kind.name,
        fields: kind.fields,
        set: locked || this.memory.has(kind.id),
        locked,
        values: shown,
        kept: this.kept,
        ...(info ? { status: info } : {}),
      };
    });
  }

  /** Sets a system up (or changes it) and connects it; resolves with its first answer. */
  async save(
    id: string,
    values: Readonly<Record<string, string>>,
  ): Promise<SourceInfo | undefined> {
    const kind = this.kind(id);
    if (!kind) throw new Error("unknown");
    const clean: Record<string, string> = {};
    const before = this.memory.get(id) ?? {};
    for (const field of kind.fields) {
      // A secret left empty keeps the one already set: the view never has it.
      const given = values[field]?.trim() ?? "";
      const value = given !== "" ? given : kind.secret.includes(field) ? before[field] : undefined;
      if (!value) throw new Error("missing");
      clean[field] = value;
    }
    const source = kind.create(clean);
    this.memory.set(id, clean);
    const file = this.file(id);
    if (file && this.kept === "disk") {
      try {
        // Written next to it first, so a power cut never leaves half a file; only this server reads it.
        await writeFile(`${file}.tmp`, JSON.stringify(clean), { mode: 0o600 });
        await rename(`${file}.tmp`, file);
      } catch {
        this.kept = "memory";
      }
    }
    const answer = this.firstAnswer(id);
    this.hub.add(source);
    return answer;
  }

  async remove(id: string): Promise<void> {
    this.memory.delete(id);
    this.hub.remove(id);
    const file = this.file(id);
    if (file) await rm(file, { force: true });
  }

  /** Waits until the system answered once (connected or with a problem), or the time is up. */
  private firstAnswer(id: string): Promise<SourceInfo | undefined> {
    return new Promise((resolve) => {
      const done = (info: SourceInfo | undefined) => {
        clearTimeout(timer);
        unsubscribe();
        resolve(info);
      };
      const unsubscribe = this.hub.subscribe((event) => {
        if (event.type !== "status") return;
        const info = event.status.sources.find((s) => s.id === id);
        if (info && (info.connected || info.problem)) done(info);
      });
      const timer = setTimeout(() => {
        done(this.hub.status().sources.find((s) => s.id === id));
      }, this.options.answerMs ?? 6000);
    });
  }
}

/** Answers the requests under /api/sources. Returns false for every other path. */
export async function handleSourcesRequest(
  req: IncomingMessage,
  res: ServerResponse,
  settings: SourceSettings,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const path = (req.url ?? "/").split("?")[0] ?? "/";
  if (path !== "/api/sources" && !path.startsWith("/api/sources/")) return false;

  if (path === "/api/sources" && req.method === "GET") {
    sendJson(res, 200, settings.setups(), headers);
    return true;
  }
  const id = path.slice("/api/sources/".length);
  const kind = settings.kind(id);
  if (!kind) {
    sendJson(res, 404, { error: "DomusVox does not know this smart home system." }, headers);
    return true;
  }
  if (req.method !== "PUT" && req.method !== "DELETE") {
    sendJson(res, 405, { error: "Not allowed." }, headers);
    return true;
  }
  if (!sameOrigin(req)) {
    sendJson(res, 403, { error: "Only DomusVox itself can change this." }, headers);
    return true;
  }
  if (settings.setups().find((s) => s.id === id)?.locked) {
    sendJson(
      res,
      409,
      { error: "Set up through environment variables; change it there." },
      headers,
    );
    return true;
  }
  if (req.method === "DELETE") {
    await settings.remove(id);
    sendJson(
      res,
      200,
      settings.setups().find((s) => s.id === id),
      headers,
    );
    return true;
  }
  const body = (await readJson(req)) as { values?: unknown } | undefined;
  const values = body?.values;
  if (!values || typeof values !== "object") {
    sendJson(res, 400, { error: "Address and key are missing." }, headers);
    return true;
  }
  const strings = Object.fromEntries(
    Object.entries(values).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
  try {
    await settings.save(id, strings);
  } catch {
    sendJson(res, 400, { error: "These values cannot work." }, headers);
    return true;
  }
  sendJson(
    res,
    200,
    settings.setups().find((s) => s.id === id),
    headers,
  );
  return true;
}
