import type { DeviceStates } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { CoreLink, coreStatus, smartHomeLocation, type EventSourceLike } from "./browser.ts";
import type { CommandFailed, HubStatus } from "./messages.ts";

const status: HubStatus = {
  sources: [{ id: "homey", name: "Homey", connected: true }],
  devices: [
    {
      id: "homey-lamp",
      name: "Lamp",
      kind: "light",
      zones: ["Kitchen"],
      state: { kind: "light", on: false },
      source: "homey",
    },
  ],
};

function fakeEvents() {
  const handlers = new Map<string, (event: { data: string }) => void>();
  const events: EventSourceLike & {
    closed: boolean;
    fire(type: string, data: unknown): void;
  } = {
    onerror: null,
    closed: false,
    addEventListener(type, listener) {
      handlers.set(type, listener);
    },
    close() {
      this.closed = true;
    },
    fire(type, data) {
      handlers.get(type)?.({ data: JSON.stringify(data) });
    },
  };
  return events;
}

describe("CoreLink in the views", () => {
  it("follows the core's events and goes unavailable when the server is gone", () => {
    const events = fakeEvents();
    const link = new CoreLink(status, { eventSource: () => events });
    const seen: DeviceStates[] = [];
    link.subscribe((s) => seen.push(s));
    link.start();
    const lampOn = structuredClone(status);
    (lampOn.devices[0] as { state: unknown }).state = { kind: "light", on: true };
    events.fire("status", lampOn);
    expect(link.states().get("homey-lamp")).toEqual({ kind: "light", on: true });
    expect(link.sourceName("homey-lamp")).toBe("Homey");
    events.onerror?.();
    expect(link.states().get("homey-lamp")).toEqual({ kind: "unavailable", offline: "DomusVox" });
    expect(seen).toHaveLength(3);
    link.stop();
    expect(events.closed).toBe(true);
  });

  it("knows where camera pictures are (#438)", () => {
    const link = new CoreLink(
      {
        ...status,
        devices: [
          ...status.devices,
          {
            id: "homeassistant-camera-door",
            name: "Door",
            kind: "camera",
            zones: [],
            state: { kind: "unavailable" },
            source: "homeassistant",
            picture: "live",
          },
          {
            id: "homey-cam",
            name: "Garden",
            kind: "camera",
            zones: [],
            state: { kind: "unavailable" },
            source: "homey",
            picture: "still",
          },
        ],
      },
      { base: "." },
    );
    expect(link.picture("homeassistant-camera-door")).toEqual({
      still: "./api/devices/homeassistant-camera-door/picture",
      live: "./api/devices/homeassistant-camera-door/live",
    });
    expect(link.picture("homey-cam")).toEqual({ still: "./api/devices/homey-cam/picture" });
    expect(link.picture("homey-lamp")).toBeUndefined();
  });

  it("passes on commands a system could not carry out", () => {
    const events = fakeEvents();
    const link = new CoreLink(status, { eventSource: () => events });
    const failed: CommandFailed[] = [];
    link.onCommandFailed((f) => failed.push(f));
    link.start();
    events.fire("command", { id: "1", deviceId: "homey-lamp", source: "Homey" });
    expect(failed).toEqual([{ id: "1", deviceId: "homey-lamp", source: "Homey" }]);
  });

  it("sends commands to its own server and resolves once accepted", async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const link = new CoreLink(status, {
      fetch: (url, init) => {
        calls.push({ url: url as string, init });
        return Promise.resolve(Response.json({ id: "abc" }, { status: 202 }));
      },
    });
    expect(await link.send({ deviceId: "homey-lamp", action: "turn_on" })).toEqual({ id: "abc" });
    expect(calls[0]?.url).toBe("/api/devices/command");
    expect(calls[0]?.init?.method).toBe("POST");
    const refusing = new CoreLink(status, {
      fetch: () => Promise.resolve(Response.json({}, { status: 404 })),
    });
    await expect(refusing.execute({ deviceId: "x", action: "turn_on" })).rejects.toThrow();
  });

  it("finds no smart home on a static copy of DomusVox", async () => {
    const html = () =>
      Promise.resolve(new Response("<html>", { headers: { "content-type": "text/html" } }));
    expect(await coreStatus({ fetch: html })).toBeUndefined();
    const missing = () => Promise.resolve(new Response("", { status: 404 }));
    expect(await coreStatus({ fetch: missing })).toBeUndefined();
    const none = () => Promise.resolve(Response.json({ sources: [], devices: [] }));
    expect(await coreStatus({ fetch: none })).toBeUndefined();
    const some = () => Promise.resolve(Response.json(status));
    expect(await coreStatus({ fetch: some })).toEqual(status);
  });
});

describe("smartHomeLocation (#366)", () => {
  const base = { fields: [], set: true, locked: false, values: {}, kept: "disk" as const };
  it("takes the first connected system with a location", () => {
    const location = { lat: 51.0466, lon: 13.7424 };
    expect(
      smartHomeLocation([
        { ...base, id: "homey", name: "Homey", status: { connected: false }, location },
        {
          ...base,
          id: "homeassistant",
          name: "Home Assistant",
          status: { connected: true },
          location,
        },
      ]),
    ).toEqual({ name: "Home Assistant", location });
    expect(smartHomeLocation([{ ...base, id: "homey", name: "Homey" }])).toBeUndefined();
    expect(smartHomeLocation(undefined)).toBeUndefined();
  });
});
