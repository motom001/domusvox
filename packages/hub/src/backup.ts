/**
 * Back up and restore the whole DomusVox server (#805) with the backup of `@basis-app/server`:
 * every home's SQLite file as a consistent snapshot while DomusVox keeps running, and the rest of
 * the data folder at the same moment (homes list, photos, packages and integrations, tablets,
 * persons). Encrypted with a key derived from the secret key (#582), which never goes into a
 * backup.
 *
 * Left out on purpose: the OpenStreetMap cache (fetched again) and signed-in sessions (everyone
 * signs in again after a restore). Everything else in the data folder is sealed with the secret
 * key already, and the backup is encrypted on top.
 */
/* The file names are the configured data and backup folders plus fixed names or names of the
 * folder's own files, never text from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { createReadStream } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile, copyFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  BackupError,
  Backups,
  backupRoutes,
  folderSource,
  fromNode,
  keyFingerprint,
  toNode,
  type BackupSource,
  type BackupSettings,
} from "@basis-app/server/backup";
import { fenceOf, type Requester } from "./access.ts";
import { sameOrigin, sendJson } from "./server.ts";

/** Where the routes are; the Workbench page "Backup" talks to them. */
export const BACKUP_API = "/api/backup";
const SHEET = `${BACKUP_API}/emergency-sheet`;
const SHEET_KEY = "domusvox.emergencySheet";

const HOME_FILE = /^[^/]+\.sqlite$/u;
const stamp = () => new Date().toISOString().replace(/\D/gu, "").slice(0, 14);

/** Is `inner` the folder `outer` or inside it? */
export function inside(outer: string, inner: string): boolean {
  const r = relative(resolve(outer), resolve(inner));
  return r === "" || (!r.startsWith("..") && !isAbsolute(r));
}

/**
 * What stays out of the data folder's part: the home files (their own part, as snapshots), the
 * OpenStreetMap cache, signed-in sessions, files of a running write.
 */
export function leftOut(path: string): boolean {
  if (/^homes\/[^/]+\.sqlite(?:-wal|-shm|-journal)?$/u.test(path)) return true;
  if (path === "cache" || path.startsWith("cache/")) return true;
  if (path === "persons/sessions.json") return true;
  return false;
}

/** Settings of the backup in a JSON file, read anew every time (a restore replaces it). */
export function fileSettings(file: string): BackupSettings {
  const read = async (): Promise<Record<string, unknown>> => {
    try {
      const value = JSON.parse(await readFile(file, "utf8")) as unknown;
      return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };
  let queue: Promise<unknown> = Promise.resolve();
  return {
    async get<T>(key: string) {
      const all = await read();
      return Object.hasOwn(all, key) ? (all[key] as T) : null;
    },
    set(key: string, value: unknown) {
      const written = queue.then(async () => {
        const all = await read();
        const next = Object.fromEntries(Object.entries(all).filter(([k]) => k !== key));
        if (value !== null && value !== undefined) next[key] = value;
        await mkdir(join(file, ".."), { recursive: true });
        await writeFile(`${file}.tmp`, JSON.stringify(next, null, 2));
        await rename(`${file}.tmp`, file);
      });
      queue = written.catch(() => undefined);
      return written;
    },
  };
}

/** The home files of the data folder. */
async function homeFiles(dir: string): Promise<string[]> {
  const names = await readdir(dir).catch(() => [] as string[]);
  return names.filter((n) => HOME_FILE.test(n)).sort();
}

/**
 * Every home's SQLite file, each copied with `VACUUM INTO` while DomusVox keeps writing. On a
 * restore the home files are put in place together; the previous ones wait next to the folder
 * until the restore is final.
 */
export function homesSource(dir: string): BackupSource {
  return {
    name: "homes",
    // No `path`: its staging folder must not lie in the data folder, which the data part replaces first.
    async size() {
      let bytes = 0;
      for (const n of await homeFiles(dir))
        for (const end of ["", "-wal"])
          bytes += (await stat(join(dir, `${n}${end}`)).catch(() => null))?.size ?? 0;
      return bytes;
    },
    async dump({ tempDir }) {
      await mkdir(tempDir, { recursive: true });
      const copies: { name: string; file: string }[] = [];
      let sqlite = "";
      for (const n of await homeFiles(dir)) {
        const copy = join(tempDir, `home-${stamp()}-${copies.length}.sqlite`);
        const db = new DatabaseSync(join(dir, n), { readOnly: true });
        try {
          db.exec(`VACUUM INTO '${copy.replace(/'/gu, "''")}'`);
          sqlite = (db.prepare("SELECT sqlite_version() AS v").get() as { v: string }).v;
        } finally {
          db.close();
        }
        copies.push({ name: n, file: copy });
      }
      return {
        info: sqlite ? { sqlite } : {},
        counts: { homes: copies.length },
        items: (async function* () {
          for (const c of copies) {
            const size = (await stat(c.file)).size;
            yield { path: c.name, size, data: createReadStream(c.file) as AsyncIterable<Buffer> };
          }
        })(),
        release: async () => {
          for (const c of copies) await rm(c.file, { force: true });
        },
      };
    },
    async verify(staged) {
      const names = await homeFiles(staged.dir);
      if (names.length !== (staged.counts.homes ?? 0))
        throw new BackupError(422, "restore.countMismatch", {
          source: "homes",
          details: `homes ${String(names.length)}/${String(staged.counts.homes ?? 0)}`,
        });
      for (const n of names) {
        const db = new DatabaseSync(join(staged.dir, n), { readOnly: true });
        try {
          const rows = db.prepare("PRAGMA integrity_check").all() as Record<string, unknown>[];
          const result = rows.map((r) => String(Object.values(r)[0])).join("; ");
          if (result !== "ok")
            throw new BackupError(422, "restore.databaseDamaged", { source: n, result });
        } finally {
          db.close();
        }
      }
      return `homes: ${String(names.length)}`;
    },
    async restore(staged) {
      const previous = `${dir}.before-restore-${stamp()}`;
      await mkdir(dir, { recursive: true });
      await mkdir(previous, { recursive: true });
      const moved: string[] = [];
      const placed: string[] = [];
      const undo = async () => {
        for (const n of placed) await rm(join(dir, n), { force: true });
        for (const n of moved) await rename(join(previous, n), join(dir, n));
        await rm(previous, { recursive: true, force: true });
      };
      try {
        for (const n of await readdir(dir)) {
          if (!/\.sqlite(?:-wal|-shm|-journal)?$/u.test(n)) continue;
          await rename(join(dir, n), join(previous, n));
          moved.push(n);
        }
        for (const n of await homeFiles(staged.dir)) {
          await copyFile(join(staged.dir, n), join(dir, n));
          placed.push(n);
        }
      } catch (e) {
        await undo();
        throw e;
      }
      return {
        undo,
        async commit(keepPrevious) {
          if (keepPrevious && moved.length) return basename(previous);
          await rm(previous, { recursive: true, force: true });
          return null;
        },
      };
    },
  };
}

export interface DomusVoxBackupOptions {
  /** The data folder (--data or DOMUSVOX_DATA). */
  readonly data: string;
  /** The backup folder (DOMUSVOX_BACKUP): its own volume, never inside the data folder. */
  readonly folder: string;
  /** The secret key (#582); without it no backup. */
  readonly key: () => Buffer | undefined;
  /** DomusVox's version, for the metadata. */
  readonly version: string;
  /** Before a restore: stop writing (close the homes' databases). */
  readonly pause: () => void | Promise<void>;
  /** After a restore was put in place: start DomusVox anew, so everything is read again. */
  readonly restart: () => void;
  readonly log?: (line: string) => void;
}

export interface DomusVoxBackup {
  readonly backups: Backups;
  /** True while a restore runs: the server answers other changes with 503. */
  readonly maintenance: () => boolean;
  /** Answers /api/backup… and returns true; false for other paths. */
  handle(
    req: IncomingMessage,
    res: ServerResponse,
    requester: Requester,
    headers: Readonly<Record<string, string>>,
  ): Promise<boolean>;
}

/** May this requester back up and restore the whole server? Set up, for every home. */
export function mayBackUp(requester: Requester): boolean {
  if (requester.open) return true;
  return requester.role === "setup" && fenceOf(requester) === undefined;
}

/** The emergency sheet: the key in the form a restore asks for, and what to do with it. */
export function emergencySheet(key: Buffer, version: string, now = new Date()): string {
  // The same text works as the content of a key file (DOMUSVOX_SECRET_KEY_FILE) and in a restore.
  const text = key.toString("base64url");
  return [
    "DomusVox emergency sheet / Notfallblatt",
    "",
    `Made: ${now.toISOString()} · DomusVox ${version}`,
    `Key fingerprint / Fingerabdruck: ${keyFingerprint(key)}`,
    "",
    "Key / Schlüssel:",
    text,
    "",
    "Keep this sheet apart from the backups, e.g. printed in a safe place.",
    "Without this key no backup can be read. Restoring on a new machine: put the key line into the",
    "key file (DOMUSVOX_SECRET_KEY_FILE, in Docker /keys/secret.key) before the first start, upload",
    "the backup in the Workbench under Backup and restore it.",
    "",
    "Bewahre dieses Blatt getrennt von den Sicherungen auf, etwa ausgedruckt an einem sicheren Ort.",
    "Ohne diesen Schlüssel lässt sich keine Sicherung lesen. Auf einem neuen Gerät: die Schlüsselzeile",
    "vor dem ersten Start in die Schlüsseldatei schreiben (DOMUSVOX_SECRET_KEY_FILE, in Docker",
    "/keys/secret.key), die Sicherung in der Werkbank unter Sicherung hochladen und zurückspielen.",
    "",
  ].join("\n");
}

export function createDomusVoxBackup(options: DomusVoxBackupOptions): DomusVoxBackup {
  if (inside(options.data, options.folder) || inside(options.folder, options.data))
    throw new Error("The backup folder must not lie inside the data folder, nor the other way.");
  const settings = fileSettings(join(options.data, "backup", "settings.json"));
  let maintenance = false;
  const backups = new Backups({
    folder: options.folder,
    // The data folder first: it puts the whole folder in place, the homes then go into it.
    sources: [
      folderSource({ name: "data", path: options.data, exclude: leftOut }),
      homesSource(join(options.data, "homes")),
    ],
    settings,
    backupKey: () => {
      const key = options.key();
      return Promise.resolve(key?.length === 32 ? key : null);
    },
    emergencySheetDownloaded: async () => {
      const key = options.key();
      return !!key && (await settings.get<string>(SHEET_KEY)) === keyFingerprint(key);
    },
    maintenanceActive: () => maintenance,
    setMaintenance: async (on) => {
      maintenance = on;
      if (on) await options.pause();
    },
    versions: () =>
      Promise.resolve({
        domusvox: options.version,
        node: process.versions.node,
        platform: `${process.platform}-${process.arch}`,
      }),
    log: {
      record: (e) => {
        options.log?.(`Backup: ${e.action}`);
      },
    },
    afterRestore: () => {
      options.log?.("Backup: restored; DomusVox starts anew to read everything again.");
      setTimeout(() => {
        options.restart();
      }, 1500).unref();
    },
  });
  const routes = backupRoutes({
    backups,
    prefix: BACKUP_API,
    authenticate: (request) => {
      const who = (request as Request & { requester?: Requester }).requester;
      if (!who?.role && !who?.open) return Promise.resolve(null);
      const id = who.person?.id ?? who.tablet?.id ?? "setup";
      const name = who.person?.name ?? who.tablet?.name ?? "setup";
      return Promise.resolve({ id, email: name, role: mayBackUp(who) ? "admin" : "member" });
    },
  });

  return {
    backups,
    maintenance: () => maintenance,
    async handle(req, res, requester, headers) {
      const path = (req.url ?? "/").split("?")[0] ?? "/";
      if (path !== BACKUP_API && !path.startsWith(`${BACKUP_API}/`)) return false;
      const method = req.method ?? "GET";
      if (method !== "GET" && method !== "HEAD" && !sameOrigin(req)) {
        sendJson(res, 403, { error: "Cross-site request refused." }, headers);
        return true;
      }
      if (path === SHEET && method === "GET") {
        const key = options.key();
        if (!mayBackUp(requester)) sendJson(res, 403, { error: "Set up only." }, headers);
        else if (!key) sendJson(res, 409, { error: "No secret key." }, headers);
        else {
          await settings.set(SHEET_KEY, keyFingerprint(key));
          options.log?.("Backup: emergency sheet downloaded");
          res
            .writeHead(200, {
              ...headers,
              "Content-Type": "text/plain; charset=utf-8",
              "Content-Disposition": 'attachment; filename="domusvox-emergency-sheet.txt"',
              "Cache-Control": "no-store",
            })
            .end(emergencySheet(key, options.version));
        }
        return true;
      }
      const { request } = fromNode(req);
      Object.assign(request, { requester });
      const response = await routes.handle(request);
      if (!response) {
        sendJson(res, 404, { error: "Not found" }, headers);
        return true;
      }
      for (const [name, value] of Object.entries(headers))
        if (!response.headers.has(name)) response.headers.set(name, value);
      await toNode(response, res);
      return true;
    },
  };
}
