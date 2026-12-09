import { describe, expect, it } from "vitest";
import devicesJson from "./fixtures/devices.json" with { type: "json" };
import zonesJson from "./fixtures/zones.json" with { type: "json" };
import { HomeyBridge, homeyConfigFromEnv, normalizeAddress, type HomeyStatus } from "./server.ts";

const KEY = "test-key-not-real";
const LIGHT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeee00101";

/** A fake Homey Pro: answers like the local Web API and records writes. */
function fakeHomey(options: { location?: boolean } = {}) {
  const devices = structuredClone(devicesJson) as Record<
    string,
    { capabilitiesObj: Record<string, { value: unknown }> }
  >;
  const writes: { path: string; body: unknown }[] = [];
  const reads: string[] = [];
  let down = false;
  const fetchImpl: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const auth = new Headers(init?.headers).get("authorization");
    if (down) return Promise.reject(new TypeError("fetch failed"));
    // A test double, not a secret comparison.
    // eslint-disable-next-line security/detect-possible-timing-attacks
    if (auth !== `Bearer ${KEY}`) return Promise.resolve(new Response("", { status: 401 }));
    if (url.pathname === "/api/manager/devices/device/") {
      return Promise.resolve(Response.json(devices));
    }
    const one = /^\/api\/manager\/devices\/device\/([^/]+)$/u.exec(url.pathname);
    if (one && !init?.method) {
      reads.push(url.pathname);
      return Promise.resolve(Response.json(devices[decodeURIComponent(one[1] ?? "")]));
    }
    if (url.pathname === "/api/manager/zones/zone/")
      return Promise.resolve(Response.json(zonesJson));
    if (url.pathname === "/api/manager/geolocation/option/location") {
      // A made-up spot (the fictional town hall of the OSM fixtures); a key without the scope gets 403.
      return Promise.resolve(
        options.location === false
          ? new Response("", { status: 403 })
          : Response.json({ value: { latitude: 51.0466, longitude: 13.7424, mode: "manual" } }),
      );
    }
    const write = /^\/api\/manager\/devices\/device\/([^/]+)\/capability\/([^/]+)$/u.exec(
      url.pathname,
    );
    if (write && init?.method === "PUT") {
      const body = JSON.parse(init.body as string) as { value: unknown };
      writes.push({ path: url.pathname, body });
      const device = devices[decodeURIComponent(write[1] ?? "")];
      const cap = device?.capabilitiesObj[decodeURIComponent(write[2] ?? "")];
      if (cap) cap.value = body.value;
      return Promise.resolve(Response.json({}));
    }
    if (url.pathname.startsWith("/api/image/")) {
      reads.push(url.pathname);
      return Promise.resolve(new Response("jpeg", { headers: { "Content-Type": "image/jpeg" } }));
    }
    return Promise.resolve(new Response("", { status: 404 }));
  };
  return {
    fetch: fetchImpl,
    writes,
    reads,
    setDown: (value: boolean) => {
      down = value;
    },
  };
}

describe("configuration", () => {
  it("is off without address or key", () => {
    expect(homeyConfigFromEnv({})).toBeUndefined();
    expect(homeyConfigFromEnv({ HOMEY_ADDRESS: "10.0.0.2" })).toBeUndefined();
  });

  it("reads address, key and poll interval", () => {
    expect(
      homeyConfigFromEnv({
        HOMEY_ADDRESS: "10.0.0.2",
        HOMEY_API_KEY: " k ",
        HOMEY_POLL_MS: "2000",
      }),
    ).toEqual({ address: "http://10.0.0.2", apiKey: "k", pollMs: 2000 });
    expect(normalizeAddress("https://homey.local/x")).toBe("https://homey.local");
  });
});

describe("HomeyBridge", () => {
  it("reads devices and states from Homey", async () => {
    const homey = fakeHomey();
    const bridge = new HomeyBridge({ address: "http://homey", apiKey: KEY, fetch: homey.fetch });
    await bridge.refresh();
    const status = bridge.status();
    expect(status.connected).toBe(true);
    expect(status.devices.find((d) => d.id === `homey-${LIGHT}`)?.state).toEqual({
      kind: "light",
      on: true,
    });
  });

  it("knows where the home is, if the key may read it (#366)", async () => {
    const homey = fakeHomey();
    const bridge = new HomeyBridge({ address: "http://homey", apiKey: KEY, fetch: homey.fetch });
    await bridge.refresh();
    expect(bridge.status().location).toEqual({ lat: 51.0466, lon: 13.7424 });

    const without = fakeHomey({ location: false });
    const other = new HomeyBridge({ address: "http://homey", apiKey: KEY, fetch: without.fetch });
    await other.refresh();
    expect(other.status().connected).toBe(true);
    expect(other.status().location).toBeUndefined();
  });

  it("says plainly when the key is wrong, and never repeats the key", async () => {
    const homey = fakeHomey();
    const bridge = new HomeyBridge({
      address: "http://homey",
      apiKey: "wrong",
      fetch: homey.fetch,
    });
    await bridge.refresh();
    expect(bridge.status()).toMatchObject({ connected: false, problem: "unauthorized" });
    expect(JSON.stringify(bridge.status())).not.toContain("wrong");
  });

  it("marks every device unavailable when Homey is gone, and recovers", async () => {
    const homey = fakeHomey();
    const bridge = new HomeyBridge({ address: "http://homey", apiKey: KEY, fetch: homey.fetch });
    const seen: HomeyStatus[] = [];
    bridge.subscribe((s) => seen.push(s));
    await bridge.refresh();
    homey.setDown(true);
    await bridge.refresh();
    expect(bridge.status()).toMatchObject({ connected: false, problem: "unreachable" });
    expect(bridge.status().devices.every((d) => d.state.kind === "unavailable")).toBe(true);
    homey.setDown(false);
    await bridge.refresh();
    expect(bridge.status().connected).toBe(true);
    expect(seen).toHaveLength(3);
  });

  it("switches devices through their capabilities", async () => {
    const homey = fakeHomey();
    const bridge = new HomeyBridge({ address: "http://homey", apiKey: KEY, fetch: homey.fetch });
    await bridge.refresh();
    await bridge.execute({ deviceId: `homey-${LIGHT}`, action: "turn_off" });
    expect(homey.writes).toEqual([
      { path: `/api/manager/devices/device/${LIGHT}/capability/onoff`, body: { value: false } },
    ]);
    await expect(
      bridge.execute({ deviceId: "kitchen-light", action: "turn_on" }),
    ).rejects.toThrow();
  });

  it("looks at a switched device on its own at once, without waiting for the next round", async () => {
    const homey = fakeHomey();
    const bridge = new HomeyBridge({
      address: "http://homey",
      apiKey: KEY,
      fetch: homey.fetch,
      pollMs: 60_000,
      realtime: false,
    });
    bridge.start();
    await new Promise((r) => setTimeout(r, 20));
    await bridge.execute({ deviceId: `homey-${LIGHT}`, action: "turn_off" });
    await new Promise((r) => setTimeout(r, 300));
    expect(homey.reads).toContain(`/api/manager/devices/device/${LIGHT}`);
    expect(bridge.status().devices.find((d) => d.id === `homey-${LIGHT}`)?.state).toEqual({
      kind: "light",
      on: false,
    });
    bridge.stop();
  });
});

describe("camera pictures (#438)", () => {
  it("come from Homey with the key, still only", async () => {
    const homey = fakeHomey();
    const bridge = new HomeyBridge({ address: "http://homey", apiKey: KEY, fetch: homey.fetch });
    await bridge.refresh();
    const id = "homey-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeee00108";
    const camera = bridge.status().devices.find((d) => d.kind === "camera");
    expect(camera?.picture).toBe("still");
    const signal = new AbortController().signal;
    const answer = await bridge.picture(camera?.id ?? id, false, signal);
    expect(await answer?.text()).toBe("jpeg");
    expect(homey.reads.at(-1)).toMatch(/^\/api\/image\//u);
    expect(await bridge.picture(camera?.id ?? id, true, signal)).toBeUndefined();
    expect(await bridge.picture(`homey-${LIGHT}`, false, signal)).toBeUndefined();
  });
});
