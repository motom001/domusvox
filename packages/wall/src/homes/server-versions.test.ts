import { createDemoHouse } from "@domusvox/demo-house";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { houseToIfcx } from "@domusvox/core";
import {
  flushToServer,
  mirrorToServer,
  QUIET_MS,
  resetServerVersions,
  serverHistory,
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
});
