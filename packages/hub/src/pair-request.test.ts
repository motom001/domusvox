import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { accessGate, handleTabletRequest, neededRole, whoIs } from "./access.ts";
import { MAX_REQUESTS, PAIRING_MS, TabletRegistry } from "./tablets.ts";

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

async function start(registry: TabletRegistry) {
  server = createServer((req, res) => {
    void (async () => {
      const requester = whoIs(req, registry);
      if (accessGate(req, res, requester)) return;
      if (await handleTabletRequest(req, res, registry, requester)) return;
      res.writeHead(200).end("ok");
    })();
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const post = (body: unknown, headers: Record<string, string> = {}) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});

/** A registry that is no longer open, and the key of a tablet that sets up. */
async function withSetup(now?: () => number) {
  const registry = new TabletRegistry(now ? { now } : {});
  const paired = await registry.pair(registry.createPairing("Office", "setup").code);
  if (!paired.ok) throw new Error(paired.reason);
  return { registry, setup: { authorization: `Bearer ${paired.key}` } };
}

describe("a hub that asks to be let in", () => {
  it("needs no key to ask, and setup to answer", () => {
    expect(neededRole("POST", "/api/pair/hub/request")).toBeUndefined();
    expect(neededRole("POST", "/api/pair/hub/request/abc")).toBeUndefined();
    expect(neededRole("GET", "/api/tablets/requests")).toBe("setup");
    expect(neededRole("POST", "/api/tablets/requests/abc")).toBe("setup");
  });

  it("waits until someone who sets up lets it in, then fetches its key once", async () => {
    const { registry, setup } = await withSetup();
    const base = await start(registry);

    const asked = await fetch(`${base}/api/pair/hub/request`, post({ name: "Homey Pro" }));
    expect(asked.status).toBe(202);
    const { id, token } = (await asked.json()) as { id: string; token: string };

    const poll = () => fetch(`${base}/api/pair/hub/request/${id}`, post({ token }));
    expect((await poll()).status).toBe(202);

    // The Workbench sees it, with where it came from.
    const list = await fetch(`${base}/api/tablets/requests`, { headers: setup });
    const { requests } = (await list.json()) as {
      requests: { id: string; name: string; from: string }[];
    };
    expect(requests).toEqual([expect.objectContaining({ id, name: "Homey Pro" })]);
    expect(requests[0]?.from).toContain("127.0.0.1");
    expect(JSON.stringify(requests)).not.toContain(token);

    const approved = await fetch(
      `${base}/api/tablets/requests/${id}`,
      post({ role: "switch", home: "zuhause" }, setup),
    );
    expect(approved.status).toBe(201);

    const answer = await poll();
    expect(answer.status).toBe(201);
    const { key, tablet } = (await answer.json()) as {
      key: string;
      tablet: { kind: string; role: string; home: string };
    };
    expect(tablet).toMatchObject({ kind: "hub", role: "switch", home: "zuhause" });
    expect(key).toMatch(/^dvx_/u);
    // Once only.
    expect((await poll()).status).toBe(404);
    // The key works for what the hub may do, and not for more.
    expect(
      (await fetch(`${base}/api/devices`, { headers: { authorization: `Bearer ${key}` } })).status,
    ).toBe(200);
    expect(
      (await fetch(`${base}/api/tablets`, { headers: { authorization: `Bearer ${key}` } })).status,
    ).toBe(403);
  });

  it("learns when it was turned away", async () => {
    const { registry, setup } = await withSetup();
    const base = await start(registry);
    const { id, token } = (await (
      await fetch(`${base}/api/pair/hub/request`, post({ name: "Homey" }))
    ).json()) as { id: string; token: string };
    expect(
      (await fetch(`${base}/api/tablets/requests/${id}`, { method: "DELETE", headers: setup }))
        .status,
    ).toBe(204);
    expect((await fetch(`${base}/api/pair/hub/request/${id}`, post({ token }))).status).toBe(403);
    expect(registry.list().some((t) => t.kind === "hub")).toBe(false);
  });

  it("never lets a hub set up, and needs a home", async () => {
    const { registry, setup } = await withSetup();
    const base = await start(registry);
    const { id } = (await (
      await fetch(`${base}/api/pair/hub/request`, post({ name: "Homey" }))
    ).json()) as { id: string };
    const answer = (body: unknown) =>
      fetch(`${base}/api/tablets/requests/${id}`, post(body, setup));
    expect((await answer({ role: "setup", home: "zuhause" })).status).toBe(400);
    expect((await answer({ role: "view" })).status).toBe(400);
  });

  it("does not answer a wrong token, nor a tablet that may not set up", async () => {
    const { registry } = await withSetup();
    const base = await start(registry);
    const { id } = (await (
      await fetch(`${base}/api/pair/hub/request`, post({ name: "Homey" }))
    ).json()) as { id: string };
    expect(
      (await fetch(`${base}/api/pair/hub/request/${id}`, post({ token: "guess" }))).status,
    ).toBe(404);
    expect((await fetch(`${base}/api/tablets/requests`)).status).toBe(401);
  });
});

describe("TabletRegistry pairing requests", () => {
  it("keeps one request per hub and address, and at most a few at once", () => {
    const registry = new TabletRegistry();
    const first = registry.requestPairing("Homey", "10.0.0.2");
    const again = registry.requestPairing("Homey", "10.0.0.2");
    expect(registry.pendingRequests().map((r) => r.id)).toEqual([again?.id]);
    expect(registry.requestState(first!.id, first!.token)).toEqual({ state: "unknown" });
    for (let i = 1; i < MAX_REQUESTS; i++) registry.requestPairing(`Hub ${i}`, "10.0.0.3");
    expect(registry.requestPairing("One more", "10.0.0.4")).toBeUndefined();
  });

  it("lets a request run out after the pairing time", async () => {
    let now = 1_000_000;
    const { registry } = await withSetup(() => now);
    const request = registry.requestPairing("Homey", "10.0.0.2")!;
    now += PAIRING_MS + 1;
    expect(registry.requestState(request.id, request.token)).toEqual({ state: "expired" });
    await expect(registry.approveRequest(request.id, "view", "zuhause")).rejects.toThrow("unknown");
  });
});
