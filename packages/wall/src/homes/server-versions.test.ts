import { createDemoHouse } from "@domusvox/demo-house";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushToServer, mirrorToServer, QUIET_MS, resetServerVersions } from "./server-versions.ts";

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
});
