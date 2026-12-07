import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { accessGate, handleTabletRequest, whoIs } from "./access.ts";
import { handlePinRequest, LOCKOUT_MS, PinLock, UNLOCK_MS, withPin } from "./pin.ts";
import { TabletRegistry } from "./tablets.ts";

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

describe("PinLock (#129)", () => {
  it("unlocks a tablet for 15 minutes with the right PIN", async () => {
    let now = 1_000_000;
    const pin = new PinLock({ now: () => now });
    expect(pin.unlock("hall", "1234")).toEqual({ ok: false, reason: "noPin" });
    await pin.set("1234");
    expect(pin.unlock("hall", "1234")).toMatchObject({ ok: true });
    expect(pin.unlockedUntil("hall")).toBe(now + UNLOCK_MS);
    now += UNLOCK_MS;
    expect(pin.unlockedUntil("hall")).toBeUndefined();
  });

  it("locks for five minutes after five wrong PINs", async () => {
    let now = 1_000_000;
    const pin = new PinLock({ now: () => now });
    await pin.set("1234");
    for (let i = 0; i < 4; i++)
      expect(pin.unlock("hall", "0000")).toMatchObject({ reason: "wrong" });
    expect(pin.unlock("hall", "0000")).toMatchObject({ reason: "locked" });
    expect(pin.unlock("hall", "1234")).toMatchObject({ reason: "locked" });
    now += LOCKOUT_MS;
    expect(pin.unlock("hall", "1234")).toMatchObject({ ok: true });
  });

  it("locks every tablet again when the PIN is switched off", async () => {
    const pin = new PinLock();
    await pin.set("1234");
    pin.unlock("hall", "1234");
    await pin.clear();
    expect(pin.unlockedUntil("hall")).toBeUndefined();
    expect(pin.isSet()).toBe(false);
  });
});

describe("the Workbench on the wall over HTTP", () => {
  it("gives a switching tablet the Workbench after the PIN, and only then", async () => {
    const registry = new TabletRegistry();
    const pin = new PinLock();
    server = createServer((req, res) => {
      void (async () => {
        const requester = withPin(whoIs(req, registry), pin);
        if (accessGate(req, res, requester)) return;
        if (await handlePinRequest(req, res, pin, requester)) return;
        if (await handleTabletRequest(req, res, registry, requester)) return;
        res.writeHead(200).end("ok");
      })();
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const pairedAs = async (name: string, role: "switch" | "setup") => {
      const result = await registry.pair(registry.createPairing(name, role).code);
      if (!result.ok) throw new Error("not paired");
      return { Authorization: `Bearer ${result.key}`, "Content-Type": "application/json" };
    };
    const admin = await pairedAs("Laptop", "setup");
    const wall = await pairedAs("Hallway", "switch");

    expect(
      (await fetch(`${base}/api/pin`, { method: "PUT", headers: wall, body: '{"pin":"1234"}' }))
        .status,
    ).toBe(403);
    expect(
      (await fetch(`${base}/api/pin`, { method: "PUT", headers: admin, body: '{"pin":"12"}' }))
        .status,
    ).toBe(400);
    expect(
      (await fetch(`${base}/api/pin`, { method: "PUT", headers: admin, body: '{"pin":"1234"}' }))
        .status,
    ).toBe(204);

    expect((await fetch(`${base}/api/sources`, { headers: wall })).status).toBe(403);
    const wrong = await fetch(`${base}/api/pin/unlock`, {
      method: "POST",
      headers: wall,
      body: '{"pin":"9999"}',
    });
    expect(wrong.status).toBe(400);
    const right = await fetch(`${base}/api/pin/unlock`, {
      method: "POST",
      headers: wall,
      body: '{"pin":"1234"}',
    });
    expect(right.status).toBe(200);
    expect((await fetch(`${base}/api/sources`, { headers: wall })).status).toBe(200);
    const me = (await (await fetch(`${base}/api/me`, { headers: wall })).json()) as Record<
      string,
      unknown
    >;
    expect(me).toMatchObject({ role: "setup", pin: true, tablet: { role: "switch" } });
    expect(typeof me.unlockedUntil).toBe("string");

    await fetch(`${base}/api/pin/lock`, { method: "POST", headers: wall });
    expect((await fetch(`${base}/api/sources`, { headers: wall })).status).toBe(403);
  });
});
