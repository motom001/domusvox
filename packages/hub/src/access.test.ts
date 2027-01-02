import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  accessGate,
  handleTabletRequest,
  isPlainPath,
  mayUnlock,
  neededRole,
  whoIs,
} from "./access.ts";
import { TabletRegistry } from "./tablets.ts";

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

/** A server with the gate and the tablet requests; everything else answers "ok". */
async function start(registry = new TabletRegistry()) {
  server = createServer((req, res) => {
    void (async () => {
      const requester = whoIs(req, registry);
      if (accessGate(req, res, requester)) return;
      if (await handleTabletRequest(req, res, registry, requester)) return;
      res.writeHead(200).end("ok");
    })();
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { registry, base };
}

const json = (body: unknown) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** Pairs a tablet through the API and returns its cookie. */
async function pairOver(base: string, code: string): Promise<string> {
  const res = await fetch(`${base}/api/pair`, json({ code }));
  expect(res.status).toBe(201);
  const cookie = res.headers.get("set-cookie") ?? "";
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("SameSite=Strict");
  return cookie.split(";")[0]!;
}

describe("access to the DomusVox server", () => {
  it("names a paired tablet as the principal of its requests (#683)", async () => {
    const registry = new TabletRegistry();
    const { code } = registry.createPairing("Hallway", "switch");
    const paired = await registry.pair(code);
    if (!paired.ok) throw new Error(paired.reason);
    const { key, tablet } = paired;
    const req = { headers: { authorization: `Bearer ${key}` } } as never;
    expect(whoIs(req, registry).principal).toEqual({ kind: "tablet", id: tablet.id });
    expect(whoIs({ headers: {} } as never, registry).principal).toBeUndefined();
  });

  it("knows a plain path", () => {
    for (const path of [
      "/",
      "/index.html",
      "/assets/app.1-2.js",
      "/plan/",
      "/help/..notes/a...b",
      "/help/caf%C3%A9?next=/a/../b//c#d",
    ]) {
      expect(isPlainPath(path), path).toBe(true);
    }
    for (const path of [
      "",
      "help",
      "*",
      "http://domusvox/help",
      "//help",
      "/help/.",
      "/help/../index.html",
      "/help/..",
      "/help/%2e%2E/index.html",
      "/help/.%2e/index.html",
      "/help\\index.html",
      "/help#top",
    ]) {
      expect(isPlainPath(path), path).toBe(false);
    }
  });

  it("answers only plain paths", async () => {
    const { base } = await start();
    // fetch() tidies a path before it sends it; request() sends it as it is.
    const status = (path: string) =>
      new Promise<number | undefined>((resolve, reject) => {
        request(base, { path }, (res) => {
          res.resume();
          resolve(res.statusCode);
        })
          .on("error", reject)
          .end();
      });
    expect(await status("/help/index.html")).toBe(200);
    expect(await status("/help/../index.html")).toBe(400);
    expect(await status("//help/index.html")).toBe(400);
  });

  it("names the role each request needs", () => {
    expect(neededRole("GET", "/index.html")).toBeUndefined();
    expect(neededRole("GET", "/api/me")).toBeUndefined();
    expect(neededRole("POST", "/api/pair")).toBeUndefined();
    expect(neededRole("GET", "/api/devices/events")).toBe("view");
    expect(neededRole("GET", "/api/devices/homey-cam/picture")).toBe("switch");
    expect(neededRole("GET", "/api/devices/homeassistant-camera-door/live")).toBe("switch");
    expect(neededRole("POST", "/api/devices/command")).toBe("switch");
    expect(neededRole("GET", "/api/homes/zuhause/history?branch=main")).toBe("view");
    expect(neededRole("POST", "/api/homes/zuhause/versions")).toBe("setup");
    expect(neededRole("GET", "/api/sources")).toBe("setup");
    expect(neededRole("GET", "/api/ablago")).toBe("view");
    expect(neededRole("PUT", "/api/ablago")).toBe("setup");
    expect(neededRole("GET", "/api/ablago/folders?q=Heizung")).toBe("setup");
    expect(neededRole("GET", "/api/ablago/folders/abc/deadlines")).toBe("view");
    expect(neededRole("GET", "/api/ablago/folders/abc")).toBe("setup");
    expect(neededRole("GET", "/api/tablets")).toBe("setup");
    expect(neededRole("GET", "/api/something-new")).toBe("setup");
    expect(neededRole("GET", "/plan/")).toBe("view");
  });

  it("stays open until the first tablet is paired", async () => {
    const { base } = await start();
    expect(await (await fetch(`${base}/api/me`)).json()).toEqual({ open: true, role: "setup" });
    expect((await fetch(`${base}/api/sources`)).status).toBe(200);
  });

  it("pairs the first device from the open Workbench, then denies strangers", async () => {
    const { base } = await start();
    const pairing = (await (
      await fetch(`${base}/api/tablets/pairings`, json({ name: "Laptop", role: "setup" }))
    ).json()) as { code: string };
    const cookie = await pairOver(base, pairing.code);

    const me = (await (await fetch(`${base}/api/me`, { headers: { cookie } })).json()) as {
      role: string;
      tablet: { name: string };
    };
    expect(me).toMatchObject({ open: false, role: "setup", tablet: { name: "Laptop" } });
    expect((await fetch(`${base}/api/devices`)).status).toBe(401);
    expect((await fetch(`${base}/index.html`)).status).toBe(200);
    expect((await fetch(`${base}/api/devices`, { headers: { cookie } })).status).toBe(200);
  });

  it("lets a switching tablet switch but not set up", async () => {
    const { base, registry } = await start();
    await registry.pair(registry.createPairing("Laptop", "setup").code);
    const cookie = await pairOver(base, registry.createPairing("Hallway", "switch").code);
    const headers = { cookie };
    expect((await fetch(`${base}/api/devices`, { headers })).status).toBe(200);
    expect((await fetch(`${base}/api/devices/command`, { method: "POST", headers })).status).toBe(
      200,
    );
    const denied = await fetch(`${base}/api/sources`, { headers });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ needed: "setup" });
    expect((await fetch(`${base}/api/homes/zuhause`, { method: "PUT", headers })).status).toBe(403);
  });

  it("lets a viewing tablet look but not switch", async () => {
    const { base, registry } = await start();
    await registry.pair(registry.createPairing("Laptop", "setup").code);
    const cookie = await pairOver(base, registry.createPairing("Guest flat", "view").code);
    const headers = { cookie };
    expect((await fetch(`${base}/api/homes`, { headers })).status).toBe(200);
    expect((await fetch(`${base}/api/devices/command`, { method: "POST", headers })).status).toBe(
      403,
    );
  });

  it("takes the key as bearer token too", async () => {
    const { base, registry } = await start();
    const result = await registry.pair(registry.createPairing("Script", "view").code);
    if (!result.ok) throw new Error("not paired");
    const headers = { Authorization: `Bearer ${result.key}` };
    expect((await fetch(`${base}/api/devices`, { headers })).status).toBe(200);
  });

  it("lists, renames, sets the start and removes tablets", async () => {
    const { base, registry } = await start();
    const cookie = await pairOver(base, registry.createPairing("Laptop", "setup").code);
    const wall = await registry.pair(registry.createPairing("Hallway", "switch").code);
    if (!wall.ok) throw new Error("not paired");
    const headers = { cookie, "Content-Type": "application/json" };

    const list = (await (await fetch(`${base}/api/tablets`, { headers })).json()) as {
      tablets: { name: string }[];
    };
    expect(list.tablets.map((t) => t.name)).toEqual(["Laptop", "Hallway"]);
    expect(JSON.stringify(list)).not.toContain("keyHash");

    const changed = await fetch(`${base}/api/tablets/${wall.tablet.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ name: "Hall", start: { floor: "eg", room: "flur", view: "plan" } }),
    });
    expect(await changed.json()).toMatchObject({
      tablet: { name: "Hall", start: { floor: "eg", room: "flur", view: "plan" } },
    });

    expect(
      (await fetch(`${base}/api/tablets/${wall.tablet.id}`, { method: "DELETE", headers })).status,
    ).toBe(204);
    const gone = { Authorization: `Bearer ${wall.key}` };
    expect((await fetch(`${base}/api/devices`, { headers: gone })).status).toBe(401);
  });

  it("refuses changes from other web pages", async () => {
    const { base } = await start();
    const res = await fetch(`${base}/api/pair`, {
      ...json({ code: "ABCDEFGH" }),
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
  });

  it("says why a code does not work", async () => {
    const { base } = await start();
    const res = await fetch(`${base}/api/pair`, json({ code: "ABCDEFGH" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ reason: "unknown" });
  });
});

describe("who may unlock a door (#236)", () => {
  it("only a tablet that may set up, or anyone while no tablet is paired", () => {
    expect(mayUnlock({ open: true, role: "setup" })).toBe(true);
    expect(mayUnlock({ open: false, role: "setup" })).toBe(true);
    expect(mayUnlock({ open: false, role: "switch" })).toBe(false);
    expect(mayUnlock({ open: false, role: "view" })).toBe(false);
    expect(mayUnlock({ open: false, role: undefined })).toBe(false);
  });
});
