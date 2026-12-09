import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { neededRole } from "./access.ts";
import { docPlaceOf, FileDocStore, handleDocRequest, ownerOf, type DocStore } from "./docs.ts";

describe("documents on the DomusVox server (#685)", () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
  });

  async function serve(store: DocStore = new FileDocStore()): Promise<string> {
    const created = createServer((req, res) => {
      void handleDocRequest(req, res, store, {}, () => "2026-12-09T18:00:00.000Z").then(
        (handled) => {
          if (!handled) res.writeHead(404).end();
        },
      );
    });
    server = created;
    await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${String((created.address() as AddressInfo).port)}`;
  }
  const put = (url: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  it("keeps a document, counts its revisions and refuses a save from an old one", async () => {
    const base = await serve();
    const url = `${base}/api/docs/contacts`;
    expect((await fetch(url)).status).toBe(404);

    const first = await put(url, { value: [{ id: "a" }], base: 0 });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({
      value: [{ id: "a" }],
      rev: 1,
      at: "2026-12-09T18:00:00.000Z",
    });
    expect(await (await put(url, { value: [{ id: "b" }], base: 1 })).json()).toMatchObject({
      rev: 2,
    });

    // A second device that still had revision 1 does not overwrite revision 2.
    const late = await put(url, { value: [], base: 1 });
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({ kept: { value: [{ id: "b" }], rev: 2 } });
    expect(await (await fetch(url)).json()).toMatchObject({ value: [{ id: "b" }], rev: 2 });
  });

  it("keeps the documents of each home apart", async () => {
    const base = await serve();
    await put(`${base}/api/homes/home-a/docs/openplan3d`, { value: { plan: "p" }, base: 0 });
    expect((await fetch(`${base}/api/homes/home-b/docs/openplan3d`)).status).toBe(404);
    expect(await (await fetch(`${base}/api/homes/home-a/docs/openplan3d`)).json()).toMatchObject({
      value: { plan: "p" },
    });
  });

  it("knows only its own names, each in its place", async () => {
    const base = await serve();
    expect((await fetch(`${base}/api/docs/anything`)).status).toBe(404);
    // The contacts are for all homes, the openPlan3D project for one.
    expect((await fetch(`${base}/api/homes/home-a/docs/contacts`)).status).toBe(404);
    expect((await fetch(`${base}/api/docs/openplan3d`)).status).toBe(404);
    expect(docPlaceOf("/api/homes/../docs/openplan3d")).toBe("unknown");
    expect(docPlaceOf("/api/homes/home-a/versions")).toBeUndefined();
  });

  it("refuses saves without a revision and from other sites", async () => {
    const base = await serve();
    expect((await put(`${base}/api/docs/contacts`, { value: [] })).status).toBe(400);
    expect(
      (
        await put(
          `${base}/api/docs/contacts`,
          { value: [], base: 0 },
          { Origin: "https://evil.example" },
        )
      ).status,
    ).toBe(403);
  });

  it("keeps the documents in the data folder", async () => {
    const folder = await mkdtemp(join(tmpdir(), "domusvox-docs-"));
    const base = await serve(new FileDocStore(folder));
    await put(`${base}/api/homes/home-a/docs/laundry`, { value: { kitchen: 1 }, base: 0 });
    const kept = JSON.parse(
      // The test's own temporary folder.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      await readFile(join(folder, "homes", "home-a", "docs", "laundry.json"), "utf8"),
    ) as unknown;
    expect(kept).toMatchObject({ value: { kitchen: 1 }, rev: 1 });
    // A new start of the server reads it again.
    expect(await new FileDocStore(folder).get({ name: "laundry", home: "home-a" })).toMatchObject({
      rev: 1,
    });
  });

  it("lets every tablet read, and asks for the right role to save", () => {
    expect(neededRole("GET", "/api/docs/contacts")).toBe("view");
    expect(neededRole("PUT", "/api/docs/contacts")).toBe("setup");
    expect(neededRole("PUT", "/api/homes/home-a/docs/laundry")).toBe("switch");
    expect(neededRole("PUT", "/api/homes/home-a/docs/openplan3d")).toBe("setup");
    expect(neededRole("PUT", "/api/docs/nothing")).toBe("view");
  });
});

describe("own settings of a person or tablet (#685)", () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
  });

  it("keeps each one's own, and none for a browser nobody knows", async () => {
    const store = new FileDocStore(await mkdtemp(join(tmpdir(), "domusvox-prefs-")));
    const created = createServer((req, res) => {
      const who = req.headers["x-who"];
      const requester =
        who === "anna"
          ? { open: false, principal: { kind: "person" as const, id: "anna" } }
          : who === "hall"
            ? { open: false, principal: { kind: "tablet" as const, id: "hall" } }
            : { open: false };
      void handleDocRequest(req, res, store, {}, undefined, requester);
    });
    server = created;
    await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${String((created.address() as AddressInfo).port)}/api/me/prefs`;
    const save = (who: string, value: unknown) =>
      fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "x-who": who },
        body: JSON.stringify({ value, base: 0 }),
      });
    expect((await save("anna", { language: "de" })).status).toBe(200);
    expect((await save("hall", { language: "en" })).status).toBe(200);
    const anna = (await (await fetch(url, { headers: { "x-who": "anna" } })).json()) as {
      value: unknown;
    };
    expect(anna.value).toEqual({ language: "de" });
    expect((await fetch(url)).status).toBe(403);
    expect(ownerOf({ open: true })).toMatch(/^[0-9a-f]{32}$/u);
    expect(neededRole("PUT", "/api/me/prefs")).toBe("view");
  });
});
