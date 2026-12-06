import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { accessGate, handleTabletRequest, whoIs } from "./access.ts";
import { handleTabletCareRequest, parseReport, TabletPresence } from "./tablet-care.ts";
import { TabletRegistry } from "./tablets.ts";

let server: Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  server = undefined;
});

async function start() {
  const registry = new TabletRegistry();
  const presence = new TabletPresence();
  const ids = () => registry.list().map((t) => t.id);
  server = createServer((req, res) => {
    void (async () => {
      const requester = whoIs(req, registry);
      if (accessGate(req, res, requester)) return;
      if (await handleTabletCareRequest(req, res, presence, requester, ids)) return;
      if (await handleTabletRequest(req, res, registry, requester)) return;
      res.writeHead(404).end();
    })();
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const pair = async (name: string, role: "view" | "switch" | "setup") => {
    const result = await registry.pair(registry.createPairing(name, role).code);
    if (!result.ok) throw new Error("not paired");
    return { id: result.tablet.id, headers: { Authorization: `Bearer ${result.key}` } };
  };
  return { base, pair, presence };
}

/** Reads events from a stream until `count` "command" events came. */
async function commands(response: Response, count: number): Promise<string[]> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const found: string[] = [];
  while (found.length < count) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value);
    found.splice(
      0,
      found.length,
      ...[...text.matchAll(/event: command\ndata: (.*)\n/gu)].map((m) => m[1]!),
    );
  }
  await reader.cancel();
  return found;
}

describe("looking after tablets (#416)", () => {
  it("knows which tablet is online and sends it commands", async () => {
    const { base, pair } = await start();
    const admin = await pair("Laptop", "setup");
    const wall = await pair("Hallway", "switch");
    const json = { ...admin.headers, "Content-Type": "application/json" };

    const before = (await (
      await fetch(`${base}/api/tablets/status`, { headers: admin.headers })
    ).json()) as Record<string, { online: boolean }>;
    expect(before[wall.id]?.online).toBe(false);
    const offline = await fetch(`${base}/api/tablets/${wall.id}/command`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ action: "reload" }),
    });
    expect(offline.status).toBe(409);

    const stream = await fetch(`${base}/api/me/events`, { headers: wall.headers });
    expect(stream.status).toBe(200);
    const received = commands(stream, 1);
    await new Promise((r) => setTimeout(r, 50));

    const report = await fetch(`${base}/api/me/report`, {
      method: "POST",
      headers: { ...wall.headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        version: "0.4.0",
        page: "/",
        wall: true,
        battery: { level: 0.82, charging: true },
      }),
    });
    expect(report.status).toBe(204);
    const status = (await (
      await fetch(`${base}/api/tablets/status`, { headers: admin.headers })
    ).json()) as Record<string, unknown>;
    expect(status[wall.id]).toMatchObject({
      online: true,
      report: { version: "0.4.0", wall: true, battery: { level: 0.82, charging: true } },
    });

    const sent = await fetch(`${base}/api/tablets/${wall.id}/command`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ action: "reload" }),
    });
    expect(sent.status).toBe(202);
    expect(await received).toEqual(['{"action":"reload"}']);
  });

  it("lets only a setup device send commands", async () => {
    const { base, pair } = await start();
    await pair("Laptop", "setup");
    const wall = await pair("Hallway", "switch");
    const res = await fetch(`${base}/api/tablets/${wall.id}/command`, {
      method: "POST",
      headers: { ...wall.headers, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reload" }),
    });
    expect(res.status).toBe(403);
    expect((await fetch(`${base}/api/me/events`)).status).toBe(401);
  });

  it("keeps only what a report may say", () => {
    expect(
      parseReport({
        version: "0.4.0",
        page: "/house-3d.html",
        battery: { level: 2, charging: true },
        extra: "x",
      }),
    ).toEqual({
      version: "0.4.0",
      page: "/house-3d.html",
    });
    expect(parseReport({ page: "javascript:alert(1)" })).toEqual({});
    expect(parseReport(null)).toBeUndefined();
  });
});
