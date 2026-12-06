import { describe, expect, it } from "vitest";
import devicesJson from "./fixtures/devices.json" with { type: "json" };
import zonesJson from "./fixtures/zones.json" with { type: "json" };
import {
  encodePacket,
  HomeyRealtime,
  parsePacket,
  socketUrl,
  within,
  type WebSocketLike,
} from "./realtime.ts";
import { HomeyBridge } from "./server.ts";

const KEY = "test-key-not-real";
const LIGHT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeee00101";

/** A fake Homey realtime channel: answers socket.io v2 the way a Homey does. */
class FakeHomeySocket implements WebSocketLike {
  readonly sent: string[] = [];
  readonly subscribed: string[] = [];
  closed = false;
  private readonly listeners = new Map<string, ((event: { data: unknown }) => void)[]>();

  constructor(
    readonly url: string,
    private readonly key = KEY,
  ) {
    setTimeout(() => {
      this.fire("open");
      this.deliver('0{"sid":"x","upgrades":[],"pingInterval":25000,"pingTimeout":5000}');
      this.deliver("40");
    }, 0);
  }

  addEventListener(type: string, listener: (event: { data: unknown }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  send(data: string): void {
    this.sent.push(data);
    const packet = parsePacket(data);
    if (!packet) return;
    if (packet.type === 2 && packet.nsp === "/" && Array.isArray(packet.data)) {
      const [name, args] = packet.data as [string, { token?: string }];
      if (name !== "handshakeClient") return;
      const answer =
        args.token === this.key ? [null, { namespace: "/api" }] : [{ code: 401 }, null];
      this.later(encodePacket({ type: 3, nsp: "/", id: packet.id, data: answer }));
      return;
    }
    if (packet.type === 0 && packet.nsp === "/api") {
      this.later("40/api");
      return;
    }
    if (packet.type === 2 && packet.nsp === "/api" && Array.isArray(packet.data)) {
      const [name, uri] = packet.data as [string, string];
      if (name === "subscribe") this.subscribed.push(uri);
      this.later(encodePacket({ type: 3, nsp: "/api", id: packet.id, data: [null] }));
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.fire("close");
  }

  /** Homey tells about a change. */
  push(uri: string, event: string, data: unknown): void {
    this.deliver(encodePacket({ type: 2, nsp: "/api", data: [uri, event, data] }));
  }

  private later(message: string): void {
    setTimeout(() => {
      this.deliver(message);
    }, 0);
  }

  private deliver(message: string): void {
    for (const listener of this.listeners.get("message") ?? []) listener({ data: message });
  }

  private fire(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener({ data: undefined });
  }
}

const settle = () => new Promise((r) => setTimeout(r, 30));

/** Answers like the local Web API, and counts the reads. */
function fakeFetch() {
  const reads: string[] = [];
  const devices = structuredClone(devicesJson);
  const fetchImpl: typeof fetch = (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    reads.push(url.pathname);
    if (url.pathname === "/api/manager/system/ping")
      return Promise.resolve(new Response("", { headers: { "X-Homey-ID": "homey-1" } }));
    if (url.pathname === "/api/manager/devices/device/")
      return Promise.resolve(Response.json(devices));
    if (url.pathname === "/api/manager/zones/zone/")
      return Promise.resolve(Response.json(zonesJson));
    return Promise.resolve(Response.json({}));
  };
  return { fetch: fetchImpl, reads };
}

describe("socket.io v2 packets", () => {
  it("reads and writes events, acks and namespaces", () => {
    expect(parsePacket('42/api,["homey:device:a","capability",{"value":1}]')).toEqual({
      type: 2,
      nsp: "/api",
      data: ["homey:device:a", "capability", { value: 1 }],
    });
    expect(parsePacket("430[null,{}]")).toEqual({ type: 3, nsp: "/", id: 0, data: [null, {}] });
    expect(parsePacket("40/api?x=1")).toEqual({ type: 0, nsp: "/api" });
    expect(parsePacket("3")).toBeUndefined();
    expect(parsePacket("42{broken")).toBeUndefined();
    expect(encodePacket({ type: 2, nsp: "/", id: 1, data: ["a"] })).toBe('421["a"]');
    expect(encodePacket({ type: 2, nsp: "/api", id: 7, data: ["a"] })).toBe('42/api,7["a"]');
    expect(encodePacket({ type: 0, nsp: "/api" })).toBe("40/api");
  });

  it("keeps the ping times from the other side sensible", () => {
    expect(within(25_000, 1)).toBe(25_000);
    expect(within(1e12, 1)).toBe(60_000);
    expect(within(0, 1)).toBe(1000);
    expect(within("x", 5)).toBe(5);
  });

  it("opens the socket where Homey listens", () => {
    expect(socketUrl("http://10.0.0.2:4859")).toBe(
      "ws://10.0.0.2:4859/socket.io/?EIO=3&transport=websocket",
    );
    expect(socketUrl("https://homey.local")).toBe(
      "wss://homey.local/socket.io/?EIO=3&transport=websocket",
    );
  });
});

describe("HomeyRealtime", () => {
  it("says so when Homey refuses the key, and keeps the key out of the address", async () => {
    const states: boolean[] = [];
    let socket: FakeHomeySocket | undefined;
    const realtime = new HomeyRealtime({
      address: "http://homey",
      apiKey: "wrong",
      onCapability: () => undefined,
      onDevices: () => undefined,
      onConnected: (up) => states.push(up),
      webSocket: (url) => (socket = new FakeHomeySocket(url)),
    });
    realtime.open();
    await settle();
    expect(states).toEqual([false]);
    expect(socket?.url).not.toContain("wrong");
    expect(socket?.closed).toBe(true);
  });

  it("follows the devices it is given, and lets go of the others", async () => {
    let socket: FakeHomeySocket | undefined;
    const realtime = new HomeyRealtime({
      address: "http://homey",
      apiKey: KEY,
      onCapability: () => undefined,
      onDevices: () => undefined,
      onConnected: () => undefined,
      webSocket: (url) => (socket = new FakeHomeySocket(url)),
    });
    realtime.watch(["a", "b"]);
    realtime.open();
    await settle();
    expect(realtime.connected).toBe(true);
    expect(socket?.subscribed).toEqual([
      "homey:manager:devices",
      "homey:device:a",
      "homey:device:b",
    ]);
    realtime.watch(["b", "c"]);
    expect(socket?.sent.some((m) => m.includes('"unsubscribe","homey:device:a"'))).toBe(true);
    await settle();
    expect(socket?.subscribed).toContain("homey:device:c");
    realtime.close();
  });
});

describe("HomeyBridge with the realtime channel", () => {
  it("shows a change the moment Homey tells, without asking again", async () => {
    const homey = fakeFetch();
    let socket: FakeHomeySocket | undefined;
    const bridge = new HomeyBridge({
      address: "http://homey",
      apiKey: KEY,
      fetch: homey.fetch,
      pollMs: 60_000,
      webSocket: (url) => (socket = new FakeHomeySocket(url)),
    });
    bridge.start();
    await settle();
    await settle();
    expect(bridge.live).toBe(true);
    expect(socket?.subscribed).toContain(`homey:device:${LIGHT}`);
    const light = () => bridge.status().devices.find((d) => d.id === `homey-${LIGHT}`)?.state;
    expect(light()).toEqual({ kind: "light", on: true });

    const reads = homey.reads.length;
    socket?.push(`homey:device:${LIGHT}`, "capability", { capabilityId: "onoff", value: false });
    expect(light()).toEqual({ kind: "light", on: false });
    expect(homey.reads).toHaveLength(reads);

    // When the channel goes, the bridge asks again every second until it is back.
    socket?.close();
    expect(bridge.live).toBe(false);
    bridge.stop();
  });

  it("reads the list again when Homey says a device was added", async () => {
    const homey = fakeFetch();
    let socket: FakeHomeySocket | undefined;
    const bridge = new HomeyBridge({
      address: "http://homey",
      apiKey: KEY,
      fetch: homey.fetch,
      pollMs: 60_000,
      webSocket: (url) => (socket = new FakeHomeySocket(url)),
    });
    bridge.start();
    await settle();
    await new Promise((r) => setTimeout(r, 250));
    const lists = () => homey.reads.filter((p) => p === "/api/manager/devices/device/").length;
    const before = lists();
    socket?.push("homey:manager:devices", "device.create", { id: "new" });
    await new Promise((r) => setTimeout(r, 250));
    expect(lists()).toBe(before + 1);
    bridge.stop();
  });

  it("can be told to only ask", async () => {
    const homey = fakeFetch();
    const opened: string[] = [];
    const bridge = new HomeyBridge({
      address: "http://homey",
      apiKey: KEY,
      fetch: homey.fetch,
      realtime: false,
      webSocket: (url) => {
        opened.push(url);
        return new FakeHomeySocket(url);
      },
    });
    bridge.start();
    await settle();
    expect(opened).toEqual([]);
    bridge.stop();
  });
});
