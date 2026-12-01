import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Command } from "@domusvox/core";
import { afterEach, describe, expect, it } from "vitest";
import type { HubStatus } from "./messages.ts";
import { DeviceHub, handleHubRequest, type Source, type SourceStatus } from "./server.ts";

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
});
