// Positions in this file are synthetic test points, not anyone's home.
/* eslint-disable security/detect-non-literal-fs-filename -- temporary test folders */
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { handleOverpassRequest, OverpassCache, roundedQuery } from "./cache-server.ts";
import { overpassQuery, readOverpassQuery } from "./query.ts";

const AT = { lat: 50.1234567, lon: 12.7654321 }; // pii-check: ignore (synthetic)
const QUERY = overpassQuery(AT, 60);
const ANSWER = JSON.stringify({ elements: [{ type: "way", id: 1 }] });

/** Fake Overpass servers: each answers with the given status, or throws for "down". */
function servers(...answers: (number | "down")[]) {
  const asked: { url: string; body: string }[] = [];
  const fetchImpl: typeof fetch = (url, init) => {
    asked.push({ url: url as string, body: init?.body as string });
    const answer = answers[asked.length - 1] ?? answers[answers.length - 1] ?? "down";
    if (answer === "down") return Promise.reject(new TypeError("fetch failed"));
    return Promise.resolve(new Response(answer === 200 ? ANSWER : "", { status: answer }));
  };
  return { fetch: fetchImpl, asked };
}

describe("DomusVox's Overpass question", () => {
  it("is read back only when it is exactly DomusVox's own", () => {
    expect(readOverpassQuery(QUERY)).toEqual({
      location: { lat: 50.123457, lon: 12.765432 }, // pii-check: ignore (synthetic)
      radius: 60,
    });
    expect(readOverpassQuery(`${QUERY}out;`)).toBeUndefined();
    expect(readOverpassQuery("[out:json];node(1,2,3,4);out;")).toBeUndefined();
  });

  it("is rounded to about 10 metres before it is asked or kept", () => {
    expect(roundedQuery(QUERY)).toContain("around:60,50.123500,12.765400"); // pii-check: ignore (synthetic)
  });
});

describe("OverpassCache", () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it("asks once and answers again from what it kept, also after a restart", async () => {
    dir = await mkdtemp(join(tmpdir(), "domusvox-overpass-"));
    const up = servers(200);
    const cache = new OverpassCache({ dir, fetch: up.fetch });
    expect(await cache.keptOn()).toBe("disk");
    expect(await cache.answer(QUERY)).toEqual({ status: "asked", body: ANSWER });
    expect(await cache.answer(QUERY)).toEqual({ status: "fresh", body: ANSWER });
    expect(up.asked).toHaveLength(1);
    expect(decodeURIComponent(up.asked[0]?.body ?? "")).toContain("50.123500"); // pii-check: ignore (synthetic)
    expect((await readdir(dir)).filter((f) => f.endsWith(".json"))).toHaveLength(1);

    const later = servers("down");
    const restarted = new OverpassCache({ dir, fetch: later.fetch });
    expect(await restarted.answer(QUERY)).toEqual({ status: "fresh", body: ANSWER });
    expect(later.asked).toHaveLength(0);
  });

  it("tries the next server when one is busy", async () => {
    const up = servers(502, 200);
    const cache = new OverpassCache({ servers: ["https://a", "https://b"], fetch: up.fetch });
    expect(await cache.answer(QUERY)).toMatchObject({ status: "asked" });
    expect(up.asked.map((a) => a.url)).toEqual(["https://a", "https://b"]);
  });

  it("gives an old answer when Overpass is down, and says busy when it has none", async () => {
    let now = 0;
    const answers: (number | "down")[] = [200, "down"];
    const up = servers(...answers);
    const cache = new OverpassCache({
      servers: ["https://a"],
      fetch: up.fetch,
      maxAgeMs: 1000,
      now: () => now,
    });
    await cache.answer(QUERY);
    now = 5000;
    expect(await cache.answer(QUERY)).toEqual({ status: "stale", body: ANSWER });
    const other = overpassQuery({ lat: 10, lon: 10 }, 60);
    expect(await cache.answer(other)).toEqual({ status: "busy" });
  });

  it("shares one request when two tablets ask at once", async () => {
    const up = servers(200);
    const cache = new OverpassCache({ fetch: up.fetch });
    const [a, b] = await Promise.all([cache.answer(QUERY), cache.answer(QUERY)]);
    expect(a).toEqual(b);
    expect(up.asked).toHaveLength(1);
  });

  it("answers nothing else", () => {
    expect(new OverpassCache().answer("[out:json];way(1,2,3,4);out;")).toBeUndefined();
  });
});

describe("/api/overpass on the DomusVox server", () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
  });

  async function serve(cache: OverpassCache): Promise<string> {
    const created = createServer((req, res) => {
      void handleOverpassRequest(req, res, cache).then((handled) => {
        if (!handled) res.writeHead(404).end();
      });
    });
    server = created;
    await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(created.address() as AddressInfo).port}/api/overpass`;
  }

  const post = (url: string, query: string) =>
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ data: query }).toString(),
    });

  it("says it is there, answers like Overpass and refuses other questions", async () => {
    const url = await serve(new OverpassCache({ fetch: servers(200).fetch }));
    expect(await (await fetch(url)).json()).toEqual({ cache: true });
    const response = await post(url, QUERY);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-domusvox-cache")).toBe("asked");
    expect(await response.text()).toBe(ANSWER);
    expect((await post(url, "[out:json];node;out;")).status).toBe(400);
  });

  it("answers 502 like a busy Overpass when nothing is kept", async () => {
    const url = await serve(
      new OverpassCache({ servers: ["https://a"], fetch: servers(429).fetch }),
    );
    const response = await post(url, QUERY);
    expect(response.status).toBe(502);
  });
});
