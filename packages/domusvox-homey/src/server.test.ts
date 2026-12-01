import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import devicesJson from "./fixtures/devices.json" with { type: "json" };
import zonesJson from "./fixtures/zones.json" with { type: "json" };
import {
  handleHomeyRequest,
  HomeyBridge,
  homeyConfigFromEnv,
  normalizeAddress,
  type HomeyStatus,
} from "./server.ts";

const KEY = "test-key-not-real";
const LIGHT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeee00101";

/** A fake Homey Pro: answers like the local Web API and records writes. */
function fakeHomey() {
  const devices = structuredClone(devicesJson) as Record<
    string,
    { capabilitiesObj: Record<string, { value: unknown }> }
  >;
  const writes: { path: string; body: unknown }[] = [];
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
    if (url.pathname === "/api/manager/zones/zone/")
      return Promise.resolve(Response.json(zonesJson));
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
    return Promise.resolve(new Response("", { status: 404 }));
  };
  return {
    fetch: fetchImpl,
    writes,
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
});

describe("/api/homey/ on the DomusVox server", () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
  });

  async function serve(bridge: HomeyBridge | undefined): Promise<string> {
    const created = createServer((req, res) => {
      void handleHomeyRequest(req, res, bridge).then((handled) => {
        if (!handled) res.writeHead(404).end();
      });
    });
    server = created;
    await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(created.address() as AddressInfo).port}`;
  }

  it("answers 'not configured' without Homey", async () => {
    const base = await serve(undefined);
    expect(await (await fetch(`${base}/api/homey/status`)).json()).toEqual({ configured: false });
    expect((await fetch(`${base}/api/homey/events`)).status).toBe(404);
    expect((await fetch(`${base}/index.html`)).status).toBe(404);
  });

  it("gives status and devices, but no key or address", async () => {
    const homey = fakeHomey();
    const bridge = new HomeyBridge({ address: "http://homey", apiKey: KEY, fetch: homey.fetch });
    await bridge.refresh();
    const base = await serve(bridge);
    const text = await (await fetch(`${base}/api/homey/status`)).text();
    expect(JSON.parse(text)).toMatchObject({ configured: true, connected: true });
    expect(text).not.toContain(KEY);
    expect(text).not.toContain("http://homey");
  });

  it("streams states as events", async () => {
    const homey = fakeHomey();
    const bridge = new HomeyBridge({ address: "http://homey", apiKey: KEY, fetch: homey.fetch });
    await bridge.refresh();
    const base = await serve(bridge);
    const response = await fetch(`${base}/api/homey/events`);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const reader = response.body?.getReader();
    const first = await reader?.read();
    expect(new TextDecoder().decode(first?.value)).toMatch(/^data: \{"configured":true/u);
    await reader?.cancel();
  });

  it("carries out commands from its own pages only", async () => {
    const homey = fakeHomey();
    const bridge = new HomeyBridge({ address: "http://homey", apiKey: KEY, fetch: homey.fetch });
    await bridge.refresh();
    const base = await serve(bridge);
    const body = JSON.stringify({ deviceId: `homey-${LIGHT}`, action: "turn_off" });
    const post = (headers: Record<string, string>, data = body) =>
      fetch(`${base}/api/homey/command`, { method: "POST", headers, body: data });

    expect(
      (await post({ "Content-Type": "application/json", Origin: "http://evil.example" })).status,
    ).toBe(403);
    expect((await post({ "Content-Type": "text/plain" })).status).toBe(403);
    expect((await post({ "Content-Type": "application/json" }, "{")).status).toBe(400);
    expect((await post({ "Content-Type": "application/json", Origin: base })).status).toBe(200);
    expect(homey.writes).toHaveLength(1);
  });
});
