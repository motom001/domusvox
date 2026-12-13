/* Test folders under the system temp folder. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import type { Requester } from "./access.ts";
import { createDomusVoxBackup, emergencySheet, inside, leftOut, mayBackUp } from "./backup.ts";

const SETUP: Requester = { open: false, role: "setup" };
const OTHER_HOME: Requester = {
  open: false,
  role: "setup",
  tablet: { id: "t1", name: "Hallway", role: "setup", home: "flat-2" } as Requester["tablet"],
};

const servers: Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "domusvox-backup-"));
  const data = join(root, "data");
  await mkdir(join(data, "homes"), { recursive: true });
  await mkdir(join(data, "persons"), { recursive: true });
  await mkdir(join(data, "cache", "overpass"), { recursive: true });
  await mkdir(join(data, "photos"), { recursive: true });
  await writeFile(join(data, "homes", "index.json"), '[{"id":"demo-house","name":"Demo house"}]');
  await writeFile(join(data, "persons", "persons.json"), "sealed persons");
  await writeFile(join(data, "persons", "sessions.json"), "sealed sessions");
  await writeFile(join(data, "cache", "overpass", "a.json"), "{}");
  await writeFile(join(data, "photos", "kitchen.webp"), "made-up picture");
  const file = join(data, "homes", "demo-house.sqlite");
  let db: DatabaseSync | null = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE versions (id INTEGER PRIMARY KEY, note TEXT)");
  db.exec("INSERT INTO versions (note) VALUES ('first'), ('second')");
  const key = randomBytes(32);
  const restarts: number[] = [];
  const backup = createDomusVoxBackup({
    data,
    folder: join(root, "backups"),
    key: () => key,
    version: "0.5.0",
    pause: () => {
      db?.close();
      db = null;
    },
    restart: () => restarts.push(1),
  });
  return {
    root,
    data,
    backup,
    restarts,
    db: () => (db ??= new DatabaseSync(file)),
    rows: () => {
      const d = new DatabaseSync(file, { readOnly: true });
      try {
        return (d.prepare("SELECT count(*) AS n FROM versions").get() as { n: number }).n;
      } finally {
        d.close();
      }
    },
  };
}

async function waitIdle(t: Awaited<ReturnType<typeof setup>>) {
  while (t.backup.backups.running() || t.backup.backups.restorer.busy())
    await new Promise((r) => setTimeout(r, 5));
}

describe("backup of the whole DomusVox (#805)", () => {
  it("leaves out the map cache and signed-in sessions, takes everything else", () => {
    expect(leftOut("cache/overpass/a.json")).toBe(true);
    expect(leftOut("persons/sessions.json")).toBe(true);
    expect(leftOut("homes/demo-house.sqlite")).toBe(true);
    expect(leftOut("homes/demo-house.sqlite-wal")).toBe(true);
    expect(leftOut("homes/index.json")).toBe(false);
    expect(leftOut("persons/persons.json")).toBe(false);
    expect(leftOut("integrations/export.json")).toBe(false);
    expect(inside("/data", "/data/backups")).toBe(true);
    expect(inside("/data", "/backups")).toBe(false);
  });

  it("refuses a backup folder inside the data folder", () => {
    expect(() =>
      createDomusVoxBackup({
        data: "/srv/data",
        folder: "/srv/data/backups",
        key: () => randomBytes(32),
        version: "0",
        pause: () => undefined,
        restart: () => undefined,
      }),
    ).toThrow(/must not lie inside/u);
  });

  it("backs up while a home is being written and restores the state of then", async () => {
    const t = await setup();
    const { finished } = await t.backup.backups.create("manual", null);
    const m = await finished;
    expect(m?.sources.map((s) => [s.name, s.counts])).toEqual([
      ["data", { files: 3, items: 3 }],
      ["homes", { homes: 1, items: 1 }],
    ]);
    // Afterwards: a new version, a changed person, a removed photo.
    t.db().exec("INSERT INTO versions (note) VALUES ('third')");
    await writeFile(join(t.data, "persons", "persons.json"), "changed");
    await rm(join(t.data, "photos", "kitchen.webp"));

    const name = m!.file.replace(/\.backup$/u, "");
    const { finished: done } = await t.backup.backups.restorer.restore(
      { name, confirmed: true, backupFirst: false },
      null,
    );
    expect(await done, JSON.stringify(t.backup.backups.restorer.currentRun())).toBe(true);
    expect(t.rows()).toBe(2);
    expect(await readFile(join(t.data, "persons", "persons.json"), "utf8")).toBe("sealed persons");
    expect(await readFile(join(t.data, "photos", "kitchen.webp"), "utf8")).toBe("made-up picture");
    expect(await readdir(join(t.data, "persons"))).toEqual(["persons.json"]);
    expect(t.backup.maintenance()).toBe(false);
    await new Promise((r) => setTimeout(r, 1600));
    expect(t.restarts).toEqual([1]);
  });

  it("the test restore checks every home without touching the data", async () => {
    const t = await setup();
    await (
      await t.backup.backups.create("manual", null)
    ).finished;
    t.db().exec("INSERT INTO versions (note) VALUES ('third')");
    const { finished } = await t.backup.backups.restorer.startTest(null, null);
    expect(await finished).toBe(true);
    expect(t.rows()).toBe(3);
  });

  it("over HTTP: only who sets up every home; the emergency sheet switches the schedule free", async () => {
    const t = await setup();
    let who: Requester = OTHER_HOME;
    const server = createServer((req, res) => {
      void t.backup.handle(req, res, who, {}).then((done) => {
        if (!done) res.writeHead(404).end();
      });
    });
    servers.push(server);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;

    expect(mayBackUp(OTHER_HOME)).toBe(false);
    expect((await fetch(`${base}/api/backup`)).status).toBe(403);
    expect((await fetch(`${base}/api/backup/emergency-sheet`)).status).toBe(403);
    expect((await fetch(`${base}/api/other`)).status).toBe(404);

    who = SETUP;
    let overview = (await (await fetch(`${base}/api/backup`)).json()) as {
      status: { emergencySheet: boolean; key: boolean };
    };
    expect(overview.status).toMatchObject({ key: true, emergencySheet: false });
    const sheet = await fetch(`${base}/api/backup/emergency-sheet`);
    expect(sheet.headers.get("content-disposition")).toContain("domusvox-emergency-sheet.txt");
    expect(await sheet.text()).toContain("Key fingerprint");
    overview = (await (await fetch(`${base}/api/backup`)).json()) as typeof overview;
    expect(overview.status.emergencySheet).toBe(true);

    const started = await fetch(`${base}/api/backup/now`, {
      method: "POST",
      body: JSON.stringify({ reason: "Before moving" }),
    });
    expect(started.status).toBe(202);
    await waitIdle(t);
    const cross = await fetch(`${base}/api/backup/now`, {
      method: "POST",
      headers: { origin: "https://elsewhere.example" },
    });
    expect(cross.status).toBe(403);
    const list = (await (await fetch(`${base}/api/backup`)).json()) as {
      list: { name: string; metadata: { reason: string } }[];
    };
    expect(list.list.map((e) => e.metadata.reason)).toEqual(["Before moving"]);
  });

  it("the emergency sheet holds the key in the form a restore asks for", () => {
    const key = Buffer.alloc(32, 7);
    const text = emergencySheet(key, "0.5.0", new Date("2026-12-12T10:00:00Z"));
    const line = text.split("\n")[6] ?? "";
    expect(Buffer.from(line, "base64url").equals(key)).toBe(true);
    // The key file reads it as base64, as loadSecretKey() does.
    expect(Buffer.from(line, "base64").equals(key)).toBe(true);
  });
});
