import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Command } from "@domusvox/core";
import { afterEach, describe, expect, it } from "vitest";
import type { HubStatus } from "./messages.ts";
import {
  DeviceHub,
  handleHubRequest,
  healthText,
  onePerDevice,
  parseCommand,
  sendPicture,
  unlocksDoor,
  type Source,
  type SourceStatus,
} from "./server.ts";

/** A smart home system in memory: one lamp, can be switched off or refuse. */
function fakeSource(id = "homey", name = "Homey") {
  let status: SourceStatus = {
    connected: true,
    devices: [
      {
        id: `${id}-lamp`,
        name: "Lamp",
        kind: "light",
        zones: ["Kitchen"],
        state: { kind: "light", on: false },
      },
    ],
  };
  const listeners = new Set<(s: SourceStatus) => void>();
  const executed: Command[] = [];
  let refuse = false;
  const source: Source & {
    set(next: SourceStatus): void;
    executed: Command[];
    refuse(v: boolean): void;
    started: boolean;
  } = {
    id,
    name,
    started: false,
    executed,
    status: () => status,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    start() {
      this.started = true;
    },
    stop() {
      this.started = false;
    },
    execute(command) {
      executed.push(command);
      return refuse ? Promise.reject(new Error("no")) : Promise.resolve();
    },
    set(next) {
      status = next;
      for (const l of listeners) l(next);
    },
    refuse(v) {
      refuse = v;
    },
  };
  return source;
}

describe("DeviceHub", () => {
  it("joins the devices of every source and starts them", () => {
    const hub = new DeviceHub();
    const homey = fakeSource();
    hub.add(homey);
    hub.add(fakeSource("mqtt", "MQTT"));
    expect(homey.started).toBe(true);
    const status = hub.status();
    expect(status.sources.map((s) => s.name)).toEqual(["Homey", "MQTT"]);
    expect(status.devices.map((d) => [d.id, d.source])).toEqual([
      ["homey-lamp", "homey"],
      ["mqtt-lamp", "mqtt"],
    ]);
    hub.remove("mqtt");
    expect(hub.status().devices).toHaveLength(1);
  });

  it("says which system is offline", () => {
    const hub = new DeviceHub();
    const homey = fakeSource();
    hub.add(homey);
    homey.set({
      connected: false,
      problem: "unreachable",
      devices: homey.status().devices.map((d) => ({ ...d, state: { kind: "unavailable" } })),
    });
    const status = hub.status();
    expect(status.sources[0]).toMatchObject({ connected: false, problem: "unreachable" });
    expect(status.devices[0]?.state).toEqual({ kind: "unavailable", offline: "Homey" });
  });

  it("accepts commands at once and reports a refusal later", async () => {
    const hub = new DeviceHub();
    const homey = fakeSource();
    hub.add(homey);
    const failed: unknown[] = [];
    hub.subscribe((e) => {
      if (e.type === "command") failed.push(e.failed);
    });
    expect(hub.execute({ deviceId: "nobody", action: "turn_on" })).toBeUndefined();
    homey.refuse(true);
    const id = hub.execute({ deviceId: "homey-lamp", action: "turn_on" });
    expect(id).toMatch(/^[0-9a-f-]{36}$/u);
    await new Promise((r) => setTimeout(r, 0));
    expect(failed).toEqual([{ id, deviceId: "homey-lamp", source: "Homey" }]);
  });
});

describe("one device, one source (D53, #48)", () => {
  const lamp = (id: string, source: string, hardware?: string) => ({
    id,
    name: "Lamp",
    kind: "light" as const,
    zones: [],
    state: { kind: "light" as const, on: source === "zigbee2mqtt" },
    source,
    ...(hardware ? { hardware } : {}),
  });

  it("shows a device two systems report once, from the closer one", () => {
    const near = (s: string) => (s === "zigbee2mqtt" ? 0 : 1);
    const kept = onePerDevice(
      [
        lamp("homeassistant-light-hall", "homeassistant", "zigbee:0x1"),
        lamp("zigbee2mqtt-0x1-state", "zigbee2mqtt", "zigbee:0x1"),
        lamp("homeassistant-light-desk", "homeassistant", "zigbee:0x2"),
        lamp("homey-lamp", "homey"),
      ],
      near,
    );
    expect(kept.map((d) => [d.id, d.aliases])).toEqual([
      ["zigbee2mqtt-0x1-state", ["homeassistant-light-hall"]],
      ["homeassistant-light-desk", undefined],
      ["homey-lamp", undefined],
    ]);
  });

  it("keeps two channels of one device in the same system", () => {
    const kept = onePerDevice(
      [lamp("a-1", "zigbee2mqtt", "zigbee:0x1"), lamp("a-2", "zigbee2mqtt", "zigbee:0x1")],
      () => 0,
    );
    expect(kept).toHaveLength(2);
  });

  it("sends a command by the other id to the system shown", () => {
    const hub = new DeviceHub();
    const ha = fakeSource("homeassistant", "Home Assistant");
    const z2m = Object.assign(fakeSource("zigbee2mqtt", "zigbee2mqtt"), { nearness: 0 });
    ha.set({ connected: true, devices: [lamp("homeassistant-lamp", "x", "zigbee:0x1")] });
    z2m.set({ connected: true, devices: [lamp("zigbee2mqtt-lamp", "x", "zigbee:0x1")] });
    hub.add(ha);
    hub.add(z2m);
    expect(hub.status().devices.map((d) => d.id)).toEqual(["zigbee2mqtt-lamp"]);
    expect(hub.execute({ deviceId: "homeassistant-lamp", action: "turn_on" })).toBeDefined();
    expect(z2m.executed).toEqual([{ deviceId: "zigbee2mqtt-lamp", action: "turn_on" }]);
    expect(ha.executed).toEqual([]);
    hub.stop();
  });
});

describe("/api/devices on the DomusVox server", () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
  });

  async function serve(hub: DeviceHub): Promise<string> {
    const created = createServer((req, res) => {
      void handleHubRequest(req, res, hub).then((handled) => {
        if (!handled) res.writeHead(404).end();
      });
    });
    server = created;
    await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(created.address() as AddressInfo).port}`;
  }

  it("lists no sources when nothing is set up, and leaves other paths alone", async () => {
    const base = await serve(new DeviceHub());
    expect(await (await fetch(`${base}/api/devices`)).json()).toEqual({ sources: [], devices: [] });
    expect((await fetch(`${base}/index.html`)).status).toBe(404);
  });

  it("streams the status as events", async () => {
    const hub = new DeviceHub();
    hub.add(fakeSource());
    const base = await serve(hub);
    const response = await fetch(`${base}/api/devices/events`);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const reader = response.body?.getReader();
    const first = new TextDecoder().decode((await reader?.read())?.value);
    expect(first).toMatch(/^event: status\ndata: \{"sources":/u);
    const status = JSON.parse(first.split("data: ")[1] ?? "") as HubStatus;
    expect(status.devices[0]?.id).toBe("homey-lamp");
    await reader?.cancel();
  });

  it("accepts commands from its own pages only", async () => {
    const hub = new DeviceHub();
    const homey = fakeSource();
    hub.add(homey);
    const base = await serve(hub);
    const body = JSON.stringify({ deviceId: "homey-lamp", action: "turn_on" });
    const post = (headers: Record<string, string>, data = body) =>
      fetch(`${base}/api/devices/command`, { method: "POST", headers, body: data });

    expect(
      (await post({ "Content-Type": "application/json", Origin: "http://evil.example" })).status,
    ).toBe(403);
    expect((await post({ "Content-Type": "text/plain" })).status).toBe(400);
    expect((await post({ "Content-Type": "application/json" }, "{")).status).toBe(400);
    expect(
      (
        await post(
          { "Content-Type": "application/json" },
          JSON.stringify({ deviceId: "x", action: "turn_on" }),
        )
      ).status,
    ).toBe(404);
    const ok = await post({ "Content-Type": "application/json", Origin: base });
    expect(ok.status).toBe(202);
    expect(await ok.json()).toMatchObject({ id: expect.any(String) as string });
    expect(homey.executed).toEqual([{ deviceId: "homey-lamp", action: "turn_on" }]);
  });

  /** A camera that sends a small picture, or a live picture that never ends. */
  function cameraSource(picture: "still" | "live", answer: () => Response) {
    const source = fakeSource();
    const asked: { live: boolean; signal: AbortSignal }[] = [];
    source.set({
      connected: true,
      devices: [
        {
          id: "homey-door",
          name: "Door camera",
          kind: "camera",
          zones: ["Hall"],
          state: { kind: "unavailable" },
          picture,
        },
        ...source.status().devices,
      ],
    });
    Object.assign(source, {
      picture: (_id: string, live: boolean, signal: AbortSignal) => {
        asked.push({ live, signal });
        return Promise.resolve(answer());
      },
    });
    return { source, asked };
  }

  it("passes a camera's still picture through and keeps nothing", async () => {
    const hub = new DeviceHub();
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const { source } = cameraSource(
      "still",
      () => new Response(jpeg, { headers: { "Content-Type": "image/jpeg" } }),
    );
    hub.add(source);
    const base = await serve(hub);
    const answer = await fetch(`${base}/api/devices/homey-door/picture`);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("image/jpeg");
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(new Uint8Array(await answer.arrayBuffer())).toEqual(jpeg);
    // A still camera has no live picture; a lamp has no picture at all.
    expect((await fetch(`${base}/api/devices/homey-door/live`)).status).toBe(404);
    expect((await fetch(`${base}/api/devices/homey-lamp/picture`)).status).toBe(404);
    expect((await fetch(`${base}/api/devices/nobody/picture`)).status).toBe(404);
  });

  it("refuses what is not a picture", async () => {
    const hub = new DeviceHub();
    const { source } = cameraSource(
      "still",
      () => new Response("<script>", { headers: { "Content-Type": "text/html" } }),
    );
    hub.add(source);
    const base = await serve(hub);
    expect((await fetch(`${base}/api/devices/homey-door/picture`)).status).toBe(502);
  });

  it("ends a live picture when the tablet goes away", async () => {
    const hub = new DeviceHub();
    const boundary = "frame";
    const { source, asked } = cameraSource("live", () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(new TextEncoder().encode(`--${boundary}\r\n`));
          return new Promise((r) => setTimeout(r, 20));
        },
      });
      return new Response(stream, {
        headers: { "Content-Type": `multipart/x-mixed-replace; boundary=${boundary}` },
      });
    });
    hub.add(source);
    const base = await serve(hub);
    const answer = await fetch(`${base}/api/devices/homey-door/live`);
    expect(answer.headers.get("content-type")).toContain("multipart/x-mixed-replace");
    const reader = answer.body?.getReader();
    await reader?.read();
    await reader?.cancel();
    await new Promise((r) => setTimeout(r, 100));
    expect(asked[0]?.live).toBe(true);
    expect(asked[0]?.signal.aborted).toBe(true);
  });

  it("ends a live picture after the time limit", async () => {
    const hub = new DeviceHub();
    const { source, asked } = cameraSource(
      "live",
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull: () => new Promise((r) => setTimeout(r, 10)),
          }),
          { headers: { "Content-Type": "multipart/x-mixed-replace; boundary=x" } },
        ),
    );
    hub.add(source);
    const created = createServer((req, res) => {
      void sendPicture(res, hub, "homey-door", true, {}, 50);
    });
    server = created;
    await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${(created.address() as AddressInfo).port}`;
    const answer = await fetch(`${base}/`);
    await answer.arrayBuffer(); // ends by itself
    expect(asked[0]?.signal.aborted).toBe(true);
  });
});

describe("commands from the Hallway View", () => {
  it("take a set temperature for thermostats in a sensible range (#479)", () => {
    expect(parseCommand({ deviceId: "t", action: "set_temperature", celsius: 20.5 })).toEqual({
      deviceId: "t",
      action: "set_temperature",
      celsius: 20.5,
    });
    expect(parseCommand({ deviceId: "t", action: "set_temperature", celsius: 80 })).toBeUndefined();
    expect(parseCommand({ deviceId: "t", action: "set_temperature" })).toBeUndefined();
  });
});

describe("/healthz (#583)", () => {
  it("says ok first and names each smart home connection, without addresses", () => {
    expect(healthText([])).toBe("ok");
    expect(
      healthText([
        { name: "Homey", connected: true },
        { name: "Home Assistant", connected: false },
        { name: "MQTT", connected: true },
      ]),
    ).toBe("ok\nHomey: up\nHome Assistant: down\nMQTT: up");
  });

  it("lists the systems of the device hub", () => {
    const hub = new DeviceHub();
    hub.add(fakeSource());
    expect(healthText(hub.status().sources)).toBe("ok\nHomey: up");
  });
});

describe("unlocking a door (#236)", () => {
  it("is turn_off on a lock; locking and lamps are not", () => {
    const hub = new DeviceHub();
    const homey = fakeSource();
    hub.add(homey);
    homey.set({
      connected: true,
      devices: [
        {
          id: "homey-lock",
          name: "Front door",
          kind: "lock",
          zones: ["Hallway"],
          state: { kind: "lock", locked: true },
        },
        {
          id: "homey-lamp",
          name: "Lamp",
          kind: "light",
          zones: ["Kitchen"],
          state: { kind: "light", on: true },
        },
      ],
    });
    expect(unlocksDoor(hub, { deviceId: "homey-lock", action: "turn_off" })).toBe(true);
    expect(unlocksDoor(hub, { deviceId: "homey-lock", action: "turn_on" })).toBe(false);
    expect(unlocksDoor(hub, { deviceId: "homey-lamp", action: "turn_off" })).toBe(false);
  });
});
