import type { DeviceStates } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { homeyStatus, HomeyIntegration, type EventSourceLike } from "./browser.ts";
import type { BridgedDevice } from "./homey.ts";

const lamp: BridgedDevice = {
  id: "homey:lamp",
  name: "Lamp",
  kind: "light",
  zones: ["Kitchen"],
  state: { kind: "light", on: false },
};

function fakeSource() {
  const source: EventSourceLike & { closed: boolean } = {
    onmessage: null,
    onerror: null,
    closed: false,
    close() {
      this.closed = true;
    },
  };
  return source;
}

describe("HomeyIntegration in the Hallway View", () => {
  it("follows the server's events and goes unavailable when the server is gone", () => {
    const source = fakeSource();
    const homey = new HomeyIntegration(
      { configured: true, connected: true, devices: [lamp] },
      { eventSource: () => source },
    );
    const seen: DeviceStates[] = [];
    const connection: boolean[] = [];
    homey.subscribe((s) => seen.push(s));
    homey.onConnection((c) => connection.push(c));
    homey.start();
    source.onmessage?.({
      data: JSON.stringify({
        configured: true,
        connected: true,
        devices: [{ ...lamp, state: { kind: "light", on: true } }],
      }),
    });
    expect(homey.states().get("homey:lamp")).toEqual({ kind: "light", on: true });
    source.onerror?.();
    expect(homey.states().get("homey:lamp")).toEqual({ kind: "unavailable" });
    expect(connection).toEqual([false]);
    expect(seen).toHaveLength(3);
    homey.stop();
    expect(source.closed).toBe(true);
  });

  it("sends commands to its own server", async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const homey = new HomeyIntegration(
      { configured: true, connected: true, devices: [lamp] },
      {
        fetch: (url, init) => {
          calls.push({ url: url as string, init });
          return Promise.resolve(Response.json({ ok: true }));
        },
      },
    );
    await homey.execute({ deviceId: "homey:lamp", action: "turn_on" });
    expect(calls[0]?.url).toBe("/api/homey/command");
    expect(calls[0]?.init?.method).toBe("POST");
  });

  it("finds no Homey on a static copy of DomusVox", async () => {
    const html = () =>
      Promise.resolve(new Response("<html>", { headers: { "content-type": "text/html" } }));
    expect(await homeyStatus({ fetch: html })).toBeUndefined();
    const missing = () => Promise.resolve(new Response("", { status: 404 }));
    expect(await homeyStatus({ fetch: missing })).toBeUndefined();
    const off = () => Promise.resolve(Response.json({ configured: false }));
    expect(await homeyStatus({ fetch: off })).toBeUndefined();
    const on = () =>
      Promise.resolve(Response.json({ configured: true, connected: false, devices: [] }));
    expect(await homeyStatus({ fetch: on })).toMatchObject({ configured: true });
  });
});
