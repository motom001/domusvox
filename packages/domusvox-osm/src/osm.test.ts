import {
  SiteSourceError,
  candidateToSite,
  lookupBuildings,
  siteProblems,
  type FetchLike,
} from "@domusvox/core";
import { describe, expect, it } from "vitest";
import nominatim from "./fixtures/nominatim-town-hall.json" with { type: "json" };
import overpass from "./fixtures/overpass-town-hall.json" with { type: "json" };
import { createOsmSource, osmNumber, overpassQuery, parseNominatim, parseOverpass } from "./osm.ts";

// The fixtures are synthetic, shaped like real answers, around a fictional town hall.

interface Call {
  url: string;
  init: Parameters<FetchLike>[1];
}

function fakeFetch(
  answers: Record<string, unknown>,
  status = 200,
): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = (url, init) => {
    calls.push({ url, init });
    const key = Object.keys(answers).find((k) => url.includes(k));
    return Promise.resolve({
      ok: status < 400,
      status,
      json: () => Promise.resolve(key ? answers[key] : {}),
      text: () => Promise.resolve(JSON.stringify(key ? answers[key] : {})),
    });
  };
  return { fetch, calls };
}

describe("OpenStreetMap source", () => {
  it("reads numbers as OSM writes them", () => {
    expect(osmNumber("12")).toBe(12);
    expect(osmNumber("12,5 m")).toBe(12.5);
    expect(osmNumber("about 10")).toBeUndefined();
    expect(osmNumber(undefined)).toBeUndefined();
  });

  it("finds the address with its state", () => {
    const [match, ...rest] = parseNominatim(nominatim);
    expect(rest).toHaveLength(0);
    expect(match).toMatchObject({
      id: "osm:way/1001",
      country: "DE",
      region: "DE-SN",
      location: { lat: 51.0466, lon: 13.7424 },
    });
  });

  it("reads building outlines, tags and relations, and skips the rest", () => {
    const buildings = parseOverpass(overpass);
    expect(buildings.map((b) => b.id)).toEqual([
      "osm:way/1001",
      "osm:way/1002",
      "osm:relation/2001",
    ]);
    expect(buildings[0]).toMatchObject({ label: "1", levels: 4, roof: "hipped" });
    expect(buildings[0]?.outline).toHaveLength(4);
    expect(buildings[1]?.height).toBe(12.5);
    expect(buildings[2]?.outline).toHaveLength(4);
    expect(() => parseOverpass({})).toThrow(SiteSourceError);
  });

  it("limits the search radius", () => {
    expect(overpassQuery({ lat: 51, lon: 13 }, 10_000)).toContain("around:200,51.000000,13.000000"); // pii-check: ignore (synthetic)
  });

  it("sends only the address to Nominatim and only the position to Overpass", async () => {
    const { fetch, calls } = fakeFetch({ "/search?": nominatim, interpreter: overpass });
    const osm = createOsmSource({ gapMs: 0, userAgent: "DomusVox test" });
    const [match] =
      (await osm.searchAddress?.("  Example Square 1, Example Town ", {
        fetch,
        language: "de",
      })) ?? [];
    expect(calls[0]?.url).toBe(
      "https://nominatim.openstreetmap.org/search?q=Example+Square+1%2C+Example+Town&format=jsonv2&addressdetails=1&limit=5&accept-language=de",
    );
    expect(calls[0]?.init?.headers?.["User-Agent"]).toBe("DomusVox test");
    if (!match) throw new Error("no match");

    const lookup = await lookupBuildings(match, [osm], { fetch });
    expect(calls[1]?.init?.method).toBe("POST");
    expect(calls[1]?.init?.body).not.toContain("Example");
    expect(lookup.used).toEqual(["osm"]);
    expect(lookup.buildings[0]?.candidate.id).toBe("osm:way/1001");
    expect(lookup.buildings[0]?.distance).toBe(0);
    // Buildings and roads come from one request.
    expect(calls).toHaveLength(2);
    expect(lookup.roads).toHaveLength(1);
    const withSides = candidateToSite(lookup.buildings[0]!.candidate, {
      neighbours: lookup.buildings.map((b) => b.candidate),
      roads: lookup.roads,
    });
    expect(withSides.facades?.find((f) => f.kind === "street")?.facing).toBe("N");

    const site = candidateToSite(lookup.buildings[0]?.candidate ?? parseOverpass(overpass)[0]!);
    expect(siteProblems(site)).toEqual([]);
    expect(site.levels).toBe(4);
    expect(site.sources[0]?.text).toBe("© OpenStreetMap contributors");
    // Roughly 84 x 67 m, as drawn in the fixture.
    const xs = site.outline.map((p) => p.x);
    expect(Math.max(...xs)).toBeCloseTo(84, 0);
  });

  it("does not search for very short input", async () => {
    const { fetch, calls } = fakeFetch({});
    expect(await createOsmSource({ gapMs: 0 }).searchAddress?.("ab", { fetch })).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("asks the next Overpass server when the first one is busy", async () => {
    const urls: string[] = [];
    const fetch: FetchLike = (url) => {
      urls.push(url);
      const busy = url.includes("first");
      return Promise.resolve({
        ok: !busy,
        status: busy ? 429 : 200,
        json: () => Promise.resolve(overpass),
        text: () => Promise.resolve(""),
      });
    };
    const osm = createOsmSource({
      gapMs: 0,
      overpassUrl: [
        "https://first.example/api/interpreter",
        "https://second.example/api/interpreter",
      ],
    });
    const buildings = await osm.buildings?.({ lat: 51.0466, lon: 13.7424 }, { fetch }); // pii-check: ignore (synthetic)
    expect(buildings).toHaveLength(3);
    expect(urls).toEqual([
      "https://first.example/api/interpreter",
      "https://second.example/api/interpreter",
    ]);
  });

  it("asks once for buildings and roads together, and says which servers failed", async () => {
    let calls = 0;
    const fetch: FetchLike = (url) => {
      calls++;
      if (url.includes("first")) return Promise.reject(new TypeError("Load failed"));
      return new Promise(() => undefined); // never answers
    };
    const osm = createOsmSource({
      tilesStyleUrl: false,
      gapMs: 0,
      timeoutMs: 20,
      retries: 0,
      overpassUrl: [
        "https://first.example/api/interpreter",
        "https://second.example/api/interpreter",
      ],
    });
    const at = { lat: 51.0466, lon: 13.7424 }; // pii-check: ignore (synthetic)
    const results = await Promise.allSettled([
      osm.buildings?.(at, { fetch }),
      osm.roads?.(at, { fetch }),
    ]);
    expect(calls).toBe(2);
    const [first] = results;
    expect(first.status).toBe("rejected");
    const reason = (first as PromiseRejectedResult).reason as Error;
    expect(reason.message).toBe(
      "osm: first.example: TypeError: Load failed; second.example: no answer within 20 ms",
    );
  });

  it("asks the next server while the first one is still silent", async () => {
    const urls: string[] = [];
    const fetch: FetchLike = (url) => {
      urls.push(url);
      if (url.includes("first")) return new Promise(() => undefined);
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(overpass),
        text: () => Promise.resolve(""),
      });
    };
    const osm = createOsmSource({
      gapMs: 0,
      hedgeMs: 10,
      timeoutMs: 10_000,
      overpassUrl: [
        "https://first.example/api/interpreter",
        "https://second.example/api/interpreter",
        "https://third.example/api/interpreter",
      ],
    });
    const at = { lat: 51.0466, lon: 13.7424 }; // pii-check: ignore (synthetic)
    const fallbacks: unknown[] = [];
    expect(
      await osm.buildings?.(at, {
        fetch,
        onFallback: (f) => {
          fallbacks.push(f);
        },
      }),
    ).toHaveLength(3);
    expect(urls).toEqual([
      "https://first.example/api/interpreter",
      "https://second.example/api/interpreter",
    ]);
    // Said why and where to (#312).
    expect(fallbacks).toEqual([
      { source: "osm", from: "first.example", to: "second.example", reason: "slow" },
    ]);
  });

  it("tells the region of a position, and keeps the position", async () => {
    const { fetch, calls } = fakeFetch({ "/reverse?": nominatim[0] });
    const at = { lat: 51.04655, lon: 13.74251 }; // pii-check: ignore (synthetic)
    const match = await createOsmSource({ gapMs: 0 }).reverse?.(at, { fetch, language: "de" });
    expect(calls[0]?.url).toContain("/reverse?lat=51.046550&lon=13.742510"); // pii-check: ignore (synthetic)
    expect(match).toMatchObject({ region: "DE-SN", country: "DE", location: at });
    const none = fakeFetch({ "/reverse?": { error: "Unable to geocode" } });
    expect(
      await createOsmSource({ gapMs: 0 }).reverse?.(at, { fetch: none.fetch }),
    ).toBeUndefined();
  });

  it("waits and asks again while all servers are at capacity", async () => {
    let calls = 0;
    const fetch: FetchLike = () => {
      calls++;
      const full = calls < 3;
      return Promise.resolve({
        ok: !full,
        status: full ? 502 : 200,
        json: () => Promise.resolve(overpass),
        text: () => Promise.resolve(""),
      });
    };
    const osm = createOsmSource({
      tilesStyleUrl: false,
      gapMs: 0,
      backoffMs: 5,
      overpassUrl: "https://only.example/api/interpreter",
    });
    const at = { lat: 51.0466, lon: 13.7424 }; // pii-check: ignore (synthetic)
    expect(await osm.buildings?.(at, { fetch })).toHaveLength(3);
    expect(calls).toBe(3);
  });

  it("asks again after a failure", async () => {
    let fail = true;
    const fetch: FetchLike = () => {
      if (fail) return Promise.reject(new TypeError("Load failed"));
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(overpass),
        text: () => Promise.resolve(""),
      });
    };
    const osm = createOsmSource({
      tilesStyleUrl: false,
      gapMs: 0,
      retries: 0,
      overpassUrl: "https://only.example/api/interpreter",
    });
    const at = { lat: 51.0466, lon: 13.7424 }; // pii-check: ignore (synthetic)
    await expect(osm.buildings?.(at, { fetch })).rejects.toMatchObject({ code: "network" });
    fail = false;
    expect(await osm.buildings?.(at, { fetch })).toHaveLength(3);
  });

  it("says when the service is busy", async () => {
    const { fetch } = fakeFetch({}, 429);
    await expect(
      createOsmSource({ gapMs: 0 }).searchAddress?.("Example Square 1", { fetch }),
    ).rejects.toMatchObject({ code: "busy" });
  });
});
