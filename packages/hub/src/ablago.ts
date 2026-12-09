/**
 * Ablago, the self-hosted filing system, as the partner for documents in the
 * house memory (#409, D60). Documents stay in Ablago: DomusVox only searches
 * folders and keeps a link. Address and key are kept on this server, in the
 * data folder, never in a browser; the key is never sent back.
 *
 *   GET    /api/ablago                  whether Ablago is set up, and its address
 *   PUT    /api/ablago                  { address, apiKey }: set it up, after a test call
 *   DELETE /api/ablago                  forget it
 *   GET    /api/ablago/folders?q=<text> folders whose title or values contain the text
 *   GET    /api/ablago/folders/<id>     one folder with its documents
 *   GET    /api/ablago/folders/<id>/deadlines  what Ablago will remind of (#412)
 *
 * Ablago's stable interface is /api/v1 with API keys ("Authorization: Bearer
 * dms_…"); a key with the level "read" is enough. Ablago allows no calls from
 * pages of other addresses, so tablets ask here and this server asks Ablago.
 * Set up through ABLAGO_ADDRESS and ABLAGO_API_KEY (or ABLAGO_API_KEY_FILE),
 * it is locked and can only be changed there.
 */
/* The only file name is the configured data folder plus "ablago.json". */
/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { readJson, sameOrigin, sendJson } from "./server.ts";
import { readSealed, seal } from "./sealed.ts";

export interface AblagoConfig {
  readonly address: string;
  readonly apiKey: string;
}

/** What a view learns: never the key. */
export interface AblagoInfo {
  readonly set: boolean;
  readonly locked: boolean;
  readonly address?: string;
  readonly kept: "disk" | "memory";
}

export interface AblagoFolder {
  readonly id: string;
  readonly title: string;
  /** The folder's type in Ablago, e.g. "Gerät" or "Vertrag". */
  readonly type?: string;
}

export interface AblagoDocument {
  readonly id: string;
  readonly name: string;
  readonly mime?: string;
}

/**
 * A deadline Ablago already knows for a folder (#412): a planned reminder
 * (end of warranty, notice period) or an open task with a date. Ablago
 * reminds of it; DomusVox only shows it at the device.
 */
export interface AblagoDeadline {
  readonly kind: "reminder" | "task";
  /** YYYY-MM-DD */
  readonly date: string;
  readonly text: string;
}

export class AblagoError extends Error {
  constructor(
    readonly reason: "address" | "unreachable" | "refused" | "answer" | "missing",
    message: string,
  ) {
    super(message);
    this.name = "AblagoError";
  }
}

/** An http or https address with a host, without user name, query or fragment; ends without "/". */
export function ablagoAddress(value: unknown): string | undefined {
  if (typeof value !== "string" || /\s/.test(value.trim())) return undefined;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    if (url.username || url.password || url.search || url.hash) return undefined;
    return url.href.replace(/\/+$/, "");
  } catch {
    return undefined;
  }
}

/** Ablago's ids are UUIDs; anything else never reaches Ablago. */
const isId = (value: string) => /^[0-9a-f-]{8,64}$/i.test(value);

const isRec = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export interface AblagoLinkOptions {
  /** Folder for the settings; leave out to keep them in memory only. */
  readonly dir?: string | undefined;
  /** Set up through environment variables: then locked. */
  readonly fromEnv?: AblagoConfig | undefined;
  readonly fetch?: typeof fetch;
  /** How long to wait for Ablago, in ms (default 6000). */
  readonly answerMs?: number;
}

export class AblagoLink {
  private config: AblagoConfig | undefined;
  private kept: "disk" | "memory" = "memory";
  private types: Map<string, string> | undefined;

  constructor(private readonly options: AblagoLinkOptions = {}) {
    this.config = options.fromEnv;
  }

  private get file(): string | undefined {
    return this.options.dir ? join(this.options.dir, "ablago.json") : undefined;
  }

  /** Reads what was set up before; call once at start. */
  async load(): Promise<void> {
    const dir = this.options.dir;
    const file = this.file;
    if (!dir || !file) return;
    try {
      await mkdir(dir, { recursive: true });
      this.kept = "disk";
    } catch {
      return;
    }
    if (this.options.fromEnv) return;
    try {
      const saved = JSON.parse(await readSealed(file)) as unknown;
      if (isRec(saved)) {
        const address = ablagoAddress(saved.address);
        if (address && typeof saved.apiKey === "string" && saved.apiKey !== "") {
          this.config = { address, apiKey: saved.apiKey };
        }
      }
    } catch {
      // Nothing set up yet.
    }
  }

  info(): AblagoInfo {
    return {
      set: this.config !== undefined,
      locked: this.options.fromEnv !== undefined,
      ...(this.config && { address: this.config.address }),
      kept: this.kept,
    };
  }

  /** Tests address and key with one read call, then keeps them. */
  async save(values: { address?: unknown; apiKey?: unknown }): Promise<void> {
    const address = ablagoAddress(values.address);
    if (!address) throw new AblagoError("address", "This is no http or https address.");
    const apiKey =
      typeof values.apiKey === "string" && values.apiKey.trim() !== ""
        ? values.apiKey.trim()
        : address === this.config?.address
          ? this.config.apiKey
          : undefined;
    if (!apiKey) throw new AblagoError("missing", "The API key is missing.");
    const config = { address, apiKey };
    this.types = undefined;
    await this.call(config, "/typen");
    this.config = config;
    const file = this.file;
    if (file && this.kept === "disk") {
      const temp = `${file}.tmp`;
      await writeFile(temp, seal(JSON.stringify(config)), { mode: 0o600 });
      await rename(temp, file);
    }
  }

  async remove(): Promise<void> {
    this.config = undefined;
    this.types = undefined;
    const file = this.file;
    if (file) await rm(file, { force: true });
  }

  /** Folders whose title or values contain the text, at most 20. */
  async search(text: string): Promise<AblagoFolder[]> {
    const config = this.needConfig();
    // The extended search over all folder types, without further conditions.
    const query = new URLSearchParams([
      ["sicht", "suche"],
      ["link", ""],
      ["suche", text.slice(0, 200)],
      ["anzahl", "20"],
    ]);
    const page = await this.call(config, `/mappen?${query.toString()}`);
    const folders = isRec(page) && Array.isArray(page.mappen) ? page.mappen : [];
    const types = await this.typeNames(config);
    return folders.flatMap((m: unknown) => {
      if (!isRec(m) || typeof m.id !== "string") return [];
      const type = typeof m.typId === "string" ? types.get(m.typId) : undefined;
      return [
        {
          id: m.id,
          title: typeof m.titel === "string" && m.titel !== "" ? m.titel : m.id,
          ...(type && { type }),
        },
      ];
    });
  }

  /** One folder with its documents. */
  async folder(id: string): Promise<AblagoFolder & { documents: AblagoDocument[] }> {
    const config = this.needConfig();
    if (!isId(id)) throw new AblagoError("missing", "Ablago does not know this folder.");
    const details = await this.call(config, `/mappen/${encodeURIComponent(id)}`);
    const folder = isRec(details) && isRec(details.mappe) ? details.mappe : undefined;
    if (!folder) throw new AblagoError("answer", "Ablago gave an answer DomusVox cannot read.");
    const types = await this.typeNames(config);
    const type = typeof folder.typId === "string" ? types.get(folder.typId) : undefined;
    const documents = (
      isRec(details) && Array.isArray(details.dokumente) ? details.dokumente : []
    ).flatMap((d: unknown) =>
      isRec(d) && typeof d.id === "string"
        ? [
            {
              id: d.id,
              name: typeof d.name === "string" ? d.name : d.id,
              ...(typeof d.mime === "string" && { mime: d.mime }),
            },
          ]
        : [],
    );
    return {
      id,
      title: typeof folder.titel === "string" && folder.titel !== "" ? folder.titel : id,
      ...(type && { type }),
      documents,
    };
  }

  /**
   * The deadlines of one folder, soonest first: planned reminders that are
   * not paused, and open tasks of the kinds "deadline" and "reminder".
   */
  async deadlines(id: string): Promise<AblagoDeadline[]> {
    const config = this.needConfig();
    if (!isId(id)) throw new AblagoError("missing", "Ablago does not know this folder.");
    const details = await this.call(config, `/mappen/${encodeURIComponent(id)}`);
    if (!isRec(details))
      throw new AblagoError("answer", "Ablago gave an answer DomusVox cannot read.");
    const day = (value: unknown): string | undefined =>
      typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)
        ? value.slice(0, 10)
        : undefined;
    const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 300) : "");
    const reminders = (Array.isArray(details.erinnerungen) ? details.erinnerungen : []).flatMap(
      (r: unknown): AblagoDeadline[] => {
        if (!isRec(r) || r.angehalten) return [];
        const date = day(r.datum);
        const said = text(r.text) || text(r.vorlageName);
        return date ? [{ kind: "reminder", date, text: said }] : [];
      },
    );
    const tasks = (Array.isArray(details.aufgaben) ? details.aufgaben : []).flatMap(
      (a: unknown): AblagoDeadline[] => {
        if (!isRec(a) || a.erledigt) return [];
        if (a.art !== "frist" && a.art !== "erinnerung") return [];
        const date = day(a.datum);
        return date ? [{ kind: "task", date, text: text(a.text) }] : [];
      },
    );
    return [...reminders, ...tasks].sort((a, b) => a.date.localeCompare(b.date));
  }

  private needConfig(): AblagoConfig {
    if (!this.config) throw new AblagoError("missing", "Ablago is not set up.");
    return this.config;
  }

  private async typeNames(config: AblagoConfig): Promise<Map<string, string>> {
    if (this.types) return this.types;
    const list = await this.call(config, "/typen").catch(() => []);
    this.types = new Map(
      (Array.isArray(list) ? list : []).flatMap((t: unknown) =>
        isRec(t) && typeof t.id === "string" && typeof t.name === "string"
          ? [[t.id, t.name] as [string, string]]
          : [],
      ),
    );
    return this.types;
  }

  private async call(config: AblagoConfig, path: string): Promise<unknown> {
    const fetcher = this.options.fetch ?? fetch;
    let response: Response;
    try {
      response = await fetcher(`${config.address}/api/v1${path}`, {
        headers: { Authorization: `Bearer ${config.apiKey}`, Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(this.options.answerMs ?? 6000),
      });
    } catch {
      throw new AblagoError("unreachable", "Ablago did not answer.");
    }
    if (response.status === 401 || response.status === 403) {
      throw new AblagoError("refused", "Ablago refused the key.");
    }
    if (response.status === 404) throw new AblagoError("missing", "Ablago does not know this.");
    if (!response.ok)
      throw new AblagoError("answer", `Ablago answered ${String(response.status)}.`);
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new AblagoError("answer", "Ablago gave an answer DomusVox cannot read.");
    }
  }
}

/** Address and key from ABLAGO_ADDRESS and ABLAGO_API_KEY (or the file ABLAGO_API_KEY_FILE names). */
export async function ablagoConfigFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): Promise<AblagoConfig | undefined> {
  const address = ablagoAddress(env.ABLAGO_ADDRESS);
  if (!address) return undefined;
  const apiKey = env.ABLAGO_API_KEY_FILE
    ? (await readFile(env.ABLAGO_API_KEY_FILE, "utf8")).trim()
    : env.ABLAGO_API_KEY?.trim();
  return apiKey ? { address, apiKey } : undefined;
}

const STATUS: Record<AblagoError["reason"], number> = {
  address: 400,
  missing: 404,
  refused: 502,
  unreachable: 504,
  answer: 502,
};

/** Answers the requests under /api/ablago. Returns false for every other path. */
export async function handleAblagoRequest(
  req: IncomingMessage,
  res: ServerResponse,
  link: AblagoLink,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://domusvox");
  const path = url.pathname;
  if (path !== "/api/ablago" && !path.startsWith("/api/ablago/")) return false;
  const fail = (error: unknown) => {
    if (error instanceof AblagoError) {
      sendJson(res, STATUS[error.reason], { error: error.message, reason: error.reason }, headers);
    } else {
      sendJson(res, 500, { error: "Something went wrong." }, headers);
    }
  };

  if (path === "/api/ablago") {
    if (req.method === "GET") {
      sendJson(res, 200, link.info(), headers);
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
    if (link.info().locked) {
      sendJson(
        res,
        409,
        { error: "Set up through environment variables; change it there." },
        headers,
      );
      return true;
    }
    try {
      if (req.method === "DELETE") await link.remove();
      else {
        const body = await readJson(req);
        await link.save(isRec(body) ? body : {});
      }
      sendJson(res, 200, link.info(), headers);
    } catch (error) {
      fail(error);
    }
    return true;
  }

  if (req.method !== "GET") {
    sendJson(res, 405, { error: "Not allowed." }, headers);
    return true;
  }
  // Folder titles can be private: other web pages must not read them through this server.
  if (!sameOrigin(req)) {
    sendJson(res, 403, { error: "Only DomusVox itself can ask this." }, headers);
    return true;
  }
  try {
    if (path === "/api/ablago/folders") {
      sendJson(res, 200, await link.search(url.searchParams.get("q") ?? ""), headers);
      return true;
    }
    const rest = decodeURIComponent(path.slice("/api/ablago/folders/".length));
    if (path.startsWith("/api/ablago/folders/") && rest.endsWith("/deadlines")) {
      sendJson(res, 200, await link.deadlines(rest.slice(0, -"/deadlines".length)), headers);
      return true;
    }
    const id = rest;
    if (path.startsWith("/api/ablago/folders/") && id) {
      sendJson(res, 200, await link.folder(id), headers);
      return true;
    }
    sendJson(res, 404, { error: "Not found." }, headers);
  } catch (error) {
    fail(error);
  }
  return true;
}
