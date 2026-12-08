/* A temporary folder made by the test itself. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AblagoLink, ablagoAddress, ablagoConfigFromEnv, handleAblagoRequest } from "./ablago.ts";

const TYPE = "11111111-1111-4111-8111-111111111111";
const FOLDER = "22222222-2222-4222-8222-222222222222";

/** A stand-in for Ablago's /api/v1 that knows the key "dms_good". */
function fakeAblago(seen: string[] = []): typeof fetch {
  const answer = (input: string | URL, init?: RequestInit): Response => {
    const url = new URL(input);
    seen.push(url.pathname + url.search);
    const keys = new Set(["Bearer dms_good"]);
    if (!keys.has(new Headers(init?.headers).get("Authorization") ?? "")) {
      return new Response("{}", { status: 401 });
    }
    if (url.pathname === "/api/v1/typen") {
      return Response.json([{ id: TYPE, name: "Gerät" }]);
    }
    if (url.pathname === "/api/v1/mappen") {
      return Response.json({
        gesamt: 1,
        mappen: [{ id: FOLDER, typId: TYPE, titel: "Heizung" }],
      });
    }
    if (url.pathname === `/api/v1/mappen/${FOLDER}`) {
      return Response.json({
        mappe: { id: FOLDER, typId: TYPE, titel: "Heizung" },
        dokumente: [{ id: "d1", name: "Bedienungsanleitung.pdf", mime: "application/pdf" }],
        erinnerungen: [
          { id: "r1", datum: "2027-03-12", text: "Garantie endet", angehalten: null },
          { id: "r2", datum: "2027-01-01", text: "Paused", angehalten: { grund: "person" } },
          { id: "r3", datum: "kein Tag", text: "Broken" },
        ],
        aufgaben: [
          {
            id: "a1",
            art: "frist",
            datum: "2026-12-31",
            text: "Wartungsvertrag kündigen",
            erledigt: null,
          },
          {
            id: "a2",
            art: "frist",
            datum: "2026-06-01",
            text: "Done",
            erledigt: "2026-05-30T10:00:00Z",
          },
          { id: "a3", art: "manuell", datum: "2026-12-01", text: "Not a deadline", erledigt: null },
        ],
      });
    }
    return new Response("{}", { status: 404 });
  };
  return ((input: string | URL, init?: RequestInit) =>
    Promise.resolve(answer(input, init))) as typeof fetch;
}

let dir: string | undefined;
let server: Server | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
  const open = server;
  if (open) {
    await new Promise<void>((done) => {
      open.close(() => {
        done();
      });
    });
  }
  server = undefined;
});

describe("Ablago address (#409)", () => {
  it("takes http and https addresses only, without user, query or fragment", () => {
    expect(ablagoAddress("http://nas:8080/")).toBe("http://nas:8080");
    expect(ablagoAddress(" https://ablago.example/dms ")).toBe("https://ablago.example/dms");
    expect(ablagoAddress("ftp://nas")).toBeUndefined();
    expect(ablagoAddress("http://user:pw@nas")).toBeUndefined();
    expect(ablagoAddress("http://nas/?x=1")).toBeUndefined();
    expect(ablagoAddress("nas:8080")).toBeUndefined();
  });

  it("reads the key from the environment or a file", async () => {
    dir = await mkdtemp(join(tmpdir(), "ablago-"));
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(dir, "key"), "dms_good\n");
    expect(
      await ablagoConfigFromEnv({
        ABLAGO_ADDRESS: "http://nas:8080",
        ABLAGO_API_KEY_FILE: join(dir, "key"),
      }),
    ).toEqual({ address: "http://nas:8080", apiKey: "dms_good" });
    expect(await ablagoConfigFromEnv({ ABLAGO_API_KEY: "dms_good" })).toBeUndefined();
  });
});

describe("Ablago link (#409)", () => {
  it("tests the key before keeping it, and keeps it in the data folder only", async () => {
    dir = await mkdtemp(join(tmpdir(), "ablago-"));
    const link = new AblagoLink({ dir, fetch: fakeAblago() });
    await link.load();
    await expect(
      link.save({ address: "http://nas:8080", apiKey: "dms_bad" }),
    ).rejects.toMatchObject({ reason: "refused" });
    expect(link.info()).toEqual({ set: false, locked: false, kept: "disk" });
    await link.save({ address: "http://nas:8080/", apiKey: "dms_good" });
    expect(link.info()).toEqual({
      set: true,
      locked: false,
      address: "http://nas:8080",
      kept: "disk",
    });
    const file = join(dir, "ablago.json");
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
      address: "http://nas:8080",
      apiKey: "dms_good",
    });
    expect((await stat(file)).mode & 0o077).toBe(0);
    const again = new AblagoLink({ dir, fetch: fakeAblago() });
    await again.load();
    expect(again.info().set).toBe(true);
    await again.remove();
    expect(again.info().set).toBe(false);
  });

  it("finds folders with their type and lists a folder's documents", async () => {
    const seen: string[] = [];
    const link = new AblagoLink({ fetch: fakeAblago(seen) });
    await link.save({ address: "http://nas:8080", apiKey: "dms_good" });
    expect(await link.search("Heiz")).toEqual([{ id: FOLDER, title: "Heizung", type: "Gerät" }]);
    expect(seen).toContain("/api/v1/mappen?sicht=suche&link=&suche=Heiz&anzahl=20");
    expect(await link.folder(FOLDER)).toEqual({
      id: FOLDER,
      title: "Heizung",
      type: "Gerät",
      documents: [{ id: "d1", name: "Bedienungsanleitung.pdf", mime: "application/pdf" }],
    });
    await expect(link.folder("../werkbank")).rejects.toMatchObject({ reason: "missing" });
  });

  it("lists the deadlines Ablago knows for a folder, soonest first (#412)", async () => {
    const link = new AblagoLink({ fetch: fakeAblago() });
    await link.save({ address: "http://nas:8080", apiKey: "dms_good" });
    expect(await link.deadlines(FOLDER)).toEqual([
      { kind: "task", date: "2026-12-31", text: "Wartungsvertrag kündigen" },
      { kind: "reminder", date: "2027-03-12", text: "Garantie endet" },
    ]);
    await expect(link.deadlines("../werkbank")).rejects.toMatchObject({ reason: "missing" });
  });

  it("is locked when set up through the environment", () => {
    const link = new AblagoLink({
      fromEnv: { address: "http://nas:8080", apiKey: "dms_good" },
      fetch: fakeAblago(),
    });
    expect(link.info()).toMatchObject({ set: true, locked: true });
  });
});

describe("/api/ablago (#409)", () => {
  const start = async (link: AblagoLink) => {
    const created = createServer((req, res) => {
      void handleAblagoRequest(req, res, link).then((handled) => {
        if (!handled) res.writeHead(404).end();
      });
    });
    server = created;
    await new Promise<void>((done) => {
      created.listen(0, "127.0.0.1", done);
    });
    return `http://127.0.0.1:${String((created.address() as AddressInfo).port)}`;
  };

  it("never sends the key back and answers searches", async () => {
    const link = new AblagoLink({ fetch: fakeAblago() });
    const base = await start(link);
    const put = await fetch(`${base}/api/ablago`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "http://nas:8080", apiKey: "dms_good" }),
    });
    expect(put.status).toBe(200);
    expect(JSON.stringify(await put.json())).not.toContain("dms_good");
    const found = await fetch(`${base}/api/ablago/folders?q=Heiz`);
    expect(await found.json()).toEqual([{ id: FOLDER, title: "Heizung", type: "Gerät" }]);
    const folder = await fetch(`${base}/api/ablago/folders/${FOLDER}`);
    expect(await folder.json()).toMatchObject({ title: "Heizung" });
    const deadlines = await fetch(`${base}/api/ablago/folders/${FOLDER}/deadlines`);
    expect(await deadlines.json()).toHaveLength(2);
  });

  it("refuses other web pages and says why a key does not work", async () => {
    const base = await start(new AblagoLink({ fetch: fakeAblago() }));
    const other = await fetch(`${base}/api/ablago/folders?q=x`, {
      headers: { Origin: "http://evil.example" },
    });
    expect(other.status).toBe(403);
    const bad = await fetch(`${base}/api/ablago`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "http://nas:8080", apiKey: "dms_bad" }),
    });
    expect(bad.status).toBe(502);
    expect(await bad.json()).toMatchObject({ reason: "refused" });
    const none = await fetch(`${base}/api/ablago/folders?q=x`);
    expect(none.status).toBe(404);
  });
});
