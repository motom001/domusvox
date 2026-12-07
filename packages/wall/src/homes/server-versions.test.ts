import { createDemoHouse } from "@domusvox/demo-house";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { houseToIfcx } from "@domusvox/core";
import {
  flushToServer,
  mirrorToServer,
  QUIET_MS,
  resetServerVersions,
  nameOnServer,
  onRefusal,
  serverHistory,
  serverHomes,
  serverHouse,
} from "./server-versions.ts";

const house = createDemoHouse();

describe("versions on the DomusVox server (#52)", () => {
  beforeEach(() => {
    resetServerVersions();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("sends a burst of saves once, as IFCX layers on main", async () => {
    const fetched = vi.fn(() => Promise.resolve(new Response("{}", { status: 201 })));
    vi.stubGlobal("fetch", fetched);
    mirrorToServer("zuhause", house, "openplan3d");
    mirrorToServer("zuhause", house, "openplan3d");
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(fetched).toHaveBeenCalledTimes(1);
    const [url, init] = fetched.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("./api/homes/zuhause/versions");
    const body = JSON.parse(init.body as string) as {
      branch: string;
      origin: string;
      layers: { name: string }[];
    };
    expect(body.branch).toBe("main");
    expect(body.origin).toBe("openplan3d");
    expect(body.layers.map((l) => l.name)).toEqual([
      "built",
      "furnishing",
      "smartHome",
      "memory",
      "electrical",
      "network",
      "water",
      "gas",
      "routes",
      "heating",
      "domusvox",
    ]);
    // The same house again is not sent twice.
    mirrorToServer("zuhause", house, "setup");
    await flushToServer();
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it("stops trying for this visit where there is no server", async () => {
    const fetched = vi.fn(() => Promise.resolve(new Response("", { status: 404 })));
    vi.stubGlobal("fetch", fetched);
    mirrorToServer("zuhause", house, "setup");
    await flushToServer();
    mirrorToServer("other-home", house, "editor");
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it("keeps saving when the server cannot be reached", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("offline"))),
    );
    mirrorToServer("zuhause", house, "setup");
    await expect(flushToServer()).resolves.toBeUndefined();
  });

  it("lists the server's versions and reads a house back from its layers", async () => {
    const layers = houseToIfcx(house, { id: "zuhause" });
    const fetched = vi.fn((url: string) =>
      Promise.resolve(
        Response.json(
          url.endsWith("/history")
            ? {
                versions: [
                  { id: "v2", at: "2026-12-06T20:00:00Z", origin: "openplan3d" },
                  { id: 3 },
                ],
              }
            : {
                layers: [layers.built, layers.furnishing, layers.smartHome, layers.domusvox].map(
                  (file) => ({
                    name: "x",
                    file,
                  }),
                ),
              },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetched);
    expect(await serverHistory("zuhause")).toEqual([
      { id: "v2", at: "2026-12-06T20:00:00Z", origin: "openplan3d" },
    ]);
    // The demo's own note is no part of the house.
    const plain = Object.fromEntries(Object.entries(house).filter(([key]) => key !== "$comment"));
    expect(await serverHouse("zuhause", "v2")).toEqual(plain);
    expect(fetched.mock.calls[1]?.[0]).toBe("./api/homes/zuhause/versions/v2");
  });

  it("knows there is no server where the page is a static copy", async () => {
    // A development server answers every path with the page itself.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("<!doctype html>"))),
    );
    expect(await serverHistory("zuhause")).toBeUndefined();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("", { status: 404 }))),
    );
    expect(await serverHistory("zuhause")).toBeUndefined();
  });

  it("lists the homes on the server and names a home once", async () => {
    const fetched = vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === "PUT"
          ? new Response(null, { status: 204 })
          : Response.json({
              homes: [
                {
                  id: "zuhause",
                  name: "Zuhause",
                  newest: { id: "v3", at: "2026-12-06T21:00:00Z" },
                },
                { id: "leer", name: "Leer" },
                { name: "no id" },
              ],
            }),
      ),
    );
    vi.stubGlobal("fetch", fetched);
    expect(await serverHomes()).toEqual([
      { id: "zuhause", name: "Zuhause", newest: { id: "v3", at: "2026-12-06T21:00:00Z" } },
      { id: "leer", name: "Leer", newest: undefined },
    ]);
    await nameOnServer("zuhause", "Zuhause");
    await nameOnServer("zuhause", "Zuhause");
    expect(fetched.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(1);
  });

  it("tells when the server refuses a flat's save, and when the next one is taken (#506)", async () => {
    const heard: unknown[] = [];
    const stop = onRefusal((refusal) => heard.push(refusal));
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ error: "Nothing was saved.", reason: "outside" }), {
            status: 409,
          }),
        ),
      ),
    );
    mirrorToServer("zuhause", house, "editor");
    await flushToServer();
    expect(heard).toEqual(["outside"]);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("{}", { status: 201 }))),
    );
    mirrorToServer("zuhause", house, "editor");
    await flushToServer();
    expect(heard).toEqual(["outside", undefined]);
    stop();
  });
});
