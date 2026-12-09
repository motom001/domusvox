/**
 * Smart home systems added in the Workbench (D53): address and key are kept
 * on this server, in the data folder, never in a browser. Keys are never
 * sent back; a view only learns whether a system is set up and its address.
 *
 *   GET    /api/sources?home=<id>        every kind of system DomusVox knows, and how it is set up for the home
 *   PUT    /api/sources/<id>?home=<id>   { values } sets it up (or changes it) and connects
 *                                        { from: <home> } takes it over from another home
 *   DELETE /api/sources/<id>?home=<id>   takes it away
 *
 * Every system belongs to a home (#47): another home starts without it.
 * A system set up through environment variables is locked: it can only be
 * changed where it was set up.
 */
/* File names here are the configured data folder plus the id of a known kind
   of system ("homey") and a checked home id ([a-z0-9-]), never other text from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import type { SourceInfo, SourceLocation } from "./messages.ts";
import {
  askedHome,
  readJson,
  sameOrigin,
  sendJson,
  type DeviceHub,
  type Source,
} from "./server.ts";
import { readSealed, seal } from "./sealed.ts";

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

/** What a view learns about one kind of system, in one home. */
export interface SourceSetup {
  readonly id: string;
  readonly name: string;
  readonly fields: readonly string[];
  /** Set up for this home, here or through the environment. */
  readonly set: boolean;
  /** Set up through environment variables: only changeable there. */
  readonly locked: boolean;
  /** The values that are not secret, e.g. the address. */
  readonly values: Readonly<Record<string, string>>;
  /** Where the values are kept: on "disk" (data folder) or in "memory" until restart. */
  readonly kept: "disk" | "memory";
  readonly status?: SourceInfo;
  /** Where the connected system says the house is (#366): to suggest the address. */
  readonly location?: SourceLocation;
  /** Other homes this kind of system is set up for (#47), by id. */
  readonly elsewhere?: readonly string[];
}

export interface SourceSettingsOptions {
  readonly kinds: readonly SourceKind[];
  /** Folder for the settings; leave out to keep them in memory only. */
  readonly dir?: string | undefined;
  /** Systems set up through environment variables: they can only be changed there. */
  readonly fromEnv?: readonly Source[];
  /**
   * The home a system without one most likely belongs to: set up before
   * systems belonged to a home (#47). Undefined when no home fits yet; then the
   * first home that asks for its systems takes it over.
   */
  readonly guessHome?: (sourceId: string) => Promise<string | undefined>;
  /** How long to wait for a newly added system to answer, in ms (default 6000). */
  readonly answerMs?: number;
}

/** One system of one home, or of no home yet. */
interface Entry {
  readonly kind: string;
  readonly home: string | undefined;
  /** What was entered in the Workbench; none for a system from the environment. */
  readonly values?: Record<string, string>;
  /** From the environment. */
  readonly env?: Source;
}

const HOME_ID = /^[a-z0-9-]{1,40}$/u;

/**
 * The smart home systems of every home (#47, D51): each one belongs to a home,
 * so another home starts without them. Kept in the data folder under
 * integrations/homes/<home>/<kind>.json; which home a system from the
 * environment belongs to is kept in integrations/env-homes.json.
 */
export class SourceSettings {
  private readonly entries = new Map<string, Entry>();
  private kept: "disk" | "memory" = "memory";
  /** Changes to the files run one after the other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly hub: DeviceHub,
    private readonly options: SourceSettingsOptions,
  ) {}

  kind(id: string): SourceKind | undefined {
    return this.options.kinds.find((k) => k.id === id);
  }

  private key(kind: string, home: string | undefined): string {
    return `${home ?? ""}/${kind}`;
  }

  private get(kind: string, home: string | undefined): Entry | undefined {
    return this.entries.get(this.key(kind, home));
  }

  private set(entry: Entry): void {
    this.entries.set(this.key(entry.kind, entry.home), entry);
  }

  private file(kind: string, home: string | undefined): string | undefined {
    if (!this.options.dir) return undefined;
    // Without a home: where every system was kept before systems belonged to a home.
    return home === undefined
      ? join(this.options.dir, `${kind}.json`)
      : join(this.options.dir, "homes", home, `${kind}.json`);
  }

  private envFile(): string | undefined {
    return this.options.dir ? join(this.options.dir, "env-homes.json") : undefined;
  }

  /** Reads what was set up before and connects it; call once at start. */
  async load(): Promise<void> {
    const dir = this.options.dir;
    if (dir) {
      try {
        await mkdir(dir, { recursive: true, mode: 0o700 });
        this.kept = "disk";
      } catch {
        this.kept = "memory";
      }
    }
    const readValues = async (file: string | undefined) => {
      if (!file) return undefined;
      try {
        return JSON.parse(await readSealed(file)) as Record<string, string>;
      } catch {
        return undefined; // Nothing set up yet, or a file that cannot be used.
      }
    };
    const env = new Map((this.options.fromEnv ?? []).map((s) => [s.id, s]));
    let homes: string[] = [];
    if (dir) {
      try {
        homes = (await readdir(join(dir, "homes"))).filter((h) => HOME_ID.test(h));
      } catch {
        // No home has a system yet.
      }
    }
    for (const kind of this.options.kinds) {
      for (const home of homes) {
        const values = await readValues(this.file(kind.id, home));
        if (values) this.connect({ kind: kind.id, home, values });
      }
      // Set up before systems belonged to a home.
      if (env.has(kind.id)) continue;
      const legacy = await readValues(this.file(kind.id, undefined));
      if (legacy) this.connect({ kind: kind.id, home: undefined, values: legacy });
    }
    let envHomes: Record<string, unknown> = {};
    try {
      const file = this.envFile();
      if (file) envHomes = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    } catch {
      // No home chosen for them yet.
    }
    for (const source of env.values()) {
      const home = envHomes[source.id];
      this.connect({
        kind: source.id,
        home: typeof home === "string" && HOME_ID.test(home) ? home : undefined,
        env: source,
      });
    }
    // Systems without a home go to the home whose house already holds their devices.
    for (const entry of [...this.entries.values()]) {
      if (entry.home !== undefined) continue;
      const home = await this.options.guessHome?.(entry.kind);
      if (home && HOME_ID.test(home) && !this.get(entry.kind, home)) {
        await this.moveEntry(entry, home);
      }
    }
  }

  private connect(entry: Entry): void {
    const kind = this.kind(entry.kind);
    let source = entry.env;
    if (!source && kind && entry.values) {
      try {
        source = kind.create(entry.values);
      } catch {
        return; // Values that cannot work any more: leave it out.
      }
    }
    if (!source) return;
    this.set(entry);
    this.hub.add(source, entry.home);
  }

  /**
   * A home asks for its systems: systems without a home become its own (#47),
   * so they stop showing in every other home.
   */
  async claim(home: string): Promise<void> {
    if (!HOME_ID.test(home)) return;
    for (const entry of [...this.entries.values()]) {
      if (entry.home === undefined && !this.get(entry.kind, home)) {
        await this.moveEntry(entry, home);
      }
    }
  }

  setups(home?: string): SourceSetup[] {
    const status = this.hub.status(home).sources;
    return this.options.kinds.map((kind) => {
      const entry = this.get(kind.id, home) ?? this.get(kind.id, undefined);
      const locked = entry?.env !== undefined;
      const values = entry?.values ?? {};
      const shown = Object.fromEntries(
        Object.entries(values).filter(([field]) => !kind.secret.includes(field)),
      );
      const info = entry ? status.find((s) => s.id === kind.id) : undefined;
      const location = info?.connected ? this.hub.location(kind.id, home) : undefined;
      const elsewhere = [...this.entries.values()]
        .flatMap((e) =>
          e.kind === kind.id && e.home !== undefined && e.home !== home ? [e.home] : [],
        )
        .sort();
      return {
        id: kind.id,
        name: kind.name,
        fields: kind.fields,
        set: entry !== undefined,
        locked,
        values: shown,
        kept: this.kept,
        ...(info ? { status: info } : {}),
        ...(location ? { location } : {}),
        ...(elsewhere.length > 0 ? { elsewhere } : {}),
      };
    });
  }

  /** True if the system of this kind for this home came from the environment. */
  isLocked(id: string, home?: string): boolean {
    return (this.get(id, home) ?? this.get(id, undefined))?.env !== undefined;
  }

  /** Sets a system up for a home (or changes it) and connects it; resolves with its first answer. */
  async save(
    id: string,
    values: Readonly<Record<string, string>>,
    home?: string,
  ): Promise<SourceInfo | undefined> {
    const kind = this.kind(id);
    if (!kind) throw new Error("unknown");
    if (home !== undefined && !HOME_ID.test(home)) throw new Error("unknown");
    const clean: Record<string, string> = {};
    // A system still without a home that is changed here becomes this home's.
    const without = home !== undefined ? this.get(id, undefined) : undefined;
    const before = this.get(id, home)?.values ?? without?.values ?? {};
    for (const field of kind.fields) {
      // A secret left empty keeps the one already set: the view never has it.
      const given = values[field]?.trim() ?? "";
      const value = given !== "" ? given : kind.secret.includes(field) ? before[field] : undefined;
      if (!value) throw new Error("missing");
      clean[field] = value;
    }
    const source = kind.create(clean);
    if (without && !without.env) await this.forget(without);
    this.set({ kind: id, home, values: clean });
    await this.write(id, home, clean);
    const answer = this.firstAnswer(id, home);
    this.hub.add(source, home);
    return answer;
  }

  async remove(id: string, home?: string): Promise<void> {
    const entry = this.get(id, home) ?? (home !== undefined ? this.get(id, undefined) : undefined);
    if (!entry || entry.env) return;
    await this.forget(entry);
  }

  /**
   * Takes a system over from another home (#47), when the guess was wrong or
   * the smart home moved. Fails if this home already has one of that kind.
   */
  async move(id: string, from: string, to: string): Promise<void> {
    const entry = this.get(id, from);
    if (!entry || !HOME_ID.test(to)) throw new Error("unknown");
    if (this.get(id, to)) throw new Error("taken");
    await this.moveEntry(entry, to);
  }

  private async moveEntry(entry: Entry, home: string): Promise<void> {
    this.entries.delete(this.key(entry.kind, entry.home));
    this.set({ ...entry, home });
    // The connection stays as it is; only the home it counts for changes.
    this.hub.move(entry.kind, entry.home, home);
    if (entry.env) {
      await this.writeEnvHomes();
    } else if (entry.values) {
      await this.write(entry.kind, home, entry.values);
      await this.unlink(entry.kind, entry.home);
    }
  }

  private async forget(entry: Entry): Promise<void> {
    this.entries.delete(this.key(entry.kind, entry.home));
    this.hub.remove(entry.kind, entry.home);
    await this.unlink(entry.kind, entry.home);
  }

  private run(task: () => Promise<void>): Promise<void> {
    const next = this.queue.then(task);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private write(kind: string, home: string | undefined, values: Record<string, string>) {
    const file = this.file(kind, home);
    if (!file || this.kept !== "disk") return Promise.resolve();
    return this.run(async () => {
      try {
        await mkdir(dirname(file), { recursive: true, mode: 0o700 });
        // Written next to it first, so a power cut never leaves half a file; only this server reads it.
        await writeFile(`${file}.tmp`, seal(JSON.stringify(values)), { mode: 0o600 });
        await rename(`${file}.tmp`, file);
      } catch {
        this.kept = "memory";
      }
    });
  }

  private unlink(kind: string, home: string | undefined): Promise<void> {
    const file = this.file(kind, home);
    if (!file) return Promise.resolve();
    return this.run(() => rm(file, { force: true }));
  }

  private writeEnvHomes(): Promise<void> {
    const file = this.envFile();
    if (!file || this.kept !== "disk") return Promise.resolve();
    const homes = Object.fromEntries(
      [...this.entries.values()]
        .filter((e) => e.env && e.home !== undefined)
        .map((e) => [e.kind, e.home]),
    );
    return this.run(async () => {
      try {
        await writeFile(`${file}.tmp`, `${JSON.stringify(homes, null, 2)}\n`);
        await rename(`${file}.tmp`, file);
      } catch {
        // Kept until restart; the guess runs again then.
      }
    });
  }

  /** Waits until the system answered once (connected or with a problem), or the time is up. */
  private firstAnswer(id: string, home: string | undefined): Promise<SourceInfo | undefined> {
    return new Promise((resolve) => {
      const done = (info: SourceInfo | undefined) => {
        clearTimeout(timer);
        unsubscribe();
        resolve(info);
      };
      const unsubscribe = this.hub.subscribe((event) => {
        if (event.type !== "status") return;
        const info = this.hub.status(home).sources.find((s) => s.id === id);
        if (info && (info.connected || info.problem)) done(info);
      });
      const timer = setTimeout(() => {
        done(this.hub.status(home).sources.find((s) => s.id === id));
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

  const home = askedHome(req.url);
  const setupOf = (id: string) => settings.setups(home).find((s) => s.id === id);

  if (path === "/api/sources" && req.method === "GET") {
    // The first home that asks takes over systems that have none yet.
    if (home !== undefined) await settings.claim(home);
    sendJson(res, 200, settings.setups(home), headers);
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
  if (req.method === "DELETE") {
    if (settings.isLocked(id, home)) {
      sendJson(
        res,
        409,
        { error: "Set up through environment variables; change it there." },
        headers,
      );
      return true;
    }
    await settings.remove(id, home);
    sendJson(res, 200, setupOf(id), headers);
    return true;
  }
  const body = (await readJson(req)) as { values?: unknown; from?: unknown } | undefined;
  if (typeof body?.from === "string") {
    if (home === undefined) {
      sendJson(res, 400, { error: "Name the home: ?home=<id>." }, headers);
      return true;
    }
    try {
      await settings.move(id, body.from, home);
    } catch {
      sendJson(
        res,
        409,
        { error: "This home already has one, or the other home has none." },
        headers,
      );
      return true;
    }
    sendJson(res, 200, setupOf(id), headers);
    return true;
  }
  if (settings.isLocked(id, home)) {
    sendJson(
      res,
      409,
      { error: "Set up through environment variables; change it there." },
      headers,
    );
    return true;
  }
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
    await settings.save(id, strings, home);
  } catch {
    sendJson(res, 400, { error: "These values cannot work." }, headers);
    return true;
  }
  sendJson(res, 200, setupOf(id), headers);
  return true;
}
