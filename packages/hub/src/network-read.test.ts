import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handleNetworkRequest, NetworkHomes, type NetworkReader } from "./network-read.ts";

class LoginError extends Error {
  readonly reason = "login";
}

const readers: NetworkReader[] = [
  {
    id: "fritzbox",
    name: "FRITZ!Box",
    read: () =>
      Promise.resolve({
        integration: "fritzbox",
        devices: [{ externalId: "n-1", name: "FRITZ!Box", role: "router" }],
        links: [],
        clients: { "n-1": 3 },
      }),
  },
  { id: "omada", name: "Omada", read: () => Promise.reject(new LoginError("refused")) },
];

let server: Server;
let base = "";
beforeAll(async () => {
  server = createServer((req, res) => {
    void handleNetworkRequest(req, res, readers).then((done) => {
      if (!done) res.writeHead(404).end();
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(() => {
  server.close();
});

describe("network readings through the home server (#467)", () => {
  it("lists the sources without any secret", async () => {
    const answer = await fetch(`${base}/api/network/sources`);
    expect(await answer.json()).toEqual([
      { id: "fritzbox", name: "FRITZ!Box" },
      { id: "omada", name: "Omada" },
    ]);
  });

  it("reads on POST only, from this server's pages only", async () => {
    const read = await fetch(`${base}/api/network/fritzbox/read`, { method: "POST" });
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ integration: "fritzbox", clients: { "n-1": 3 } });
    expect((await fetch(`${base}/api/network/fritzbox/read`)).status).toBe(405);
    const foreign = await fetch(`${base}/api/network/fritzbox/read`, {
      method: "POST",
      headers: { origin: "https://elsewhere.example" },
    });
    expect(foreign.status).toBe(403);
    expect((await fetch(`${base}/api/network/unifi/read`, { method: "POST" })).status).toBe(404);
  });

  it("says why reading failed", async () => {
    const read = await fetch(`${base}/api/network/omada/read`, { method: "POST" });
    expect(read.status).toBe(502);
    expect(await read.json()).toEqual({ error: "refused", reason: "login" });
  });
});

describe("a home network lies in one home", () => {
  it("lists and reads a reader for its own home only, once a home took it", async () => {
    const homes = new NetworkHomes();
    const own = createServer((req, res) => {
      void handleNetworkRequest(req, res, readers, {}, homes).then((done) => {
        if (!done) res.writeHead(404).end();
      });
    });
    await new Promise<void>((done) => own.listen(0, "127.0.0.1", done));
    const at = `http://127.0.0.1:${String((own.address() as AddressInfo).port)}`;
    try {
      // No home yet: every home sees it.
      expect(await (await fetch(`${at}/api/network/sources?home=b`)).json()).toHaveLength(2);
      const take = await fetch(`${at}/api/network/fritzbox/home?home=a`, { method: "PUT" });
      expect(take.status).toBe(204);
      expect(await (await fetch(`${at}/api/network/sources?home=a`)).json()).toEqual([
        { id: "fritzbox", name: "FRITZ!Box", home: "a" },
        { id: "omada", name: "Omada" },
      ]);
      expect(await (await fetch(`${at}/api/network/sources?home=b`)).json()).toEqual([
        { id: "omada", name: "Omada" },
      ]);
      const other = `${at}/api/network/fritzbox/read?home=b`;
      expect((await fetch(other, { method: "POST" })).status).toBe(404);
      // Another home can neither read nor take it.
      expect(
        (await fetch(`${at}/api/network/fritzbox/home?home=b`, { method: "PUT" })).status,
      ).toBe(404);
      expect(
        (await fetch(`${at}/api/network/fritzbox/read?home=a`, { method: "POST" })).status,
      ).toBe(200);
      const letGo = await fetch(`${at}/api/network/fritzbox/home?home=a`, { method: "DELETE" });
      expect(letGo.status).toBe(204);
      expect(homes.homeOf("fritzbox")).toBeUndefined();
    } finally {
      own.close();
    }
  });
});
