import { groundAt, type FetchLike } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { usgsPackage } from "./manifest.ts";
import { createUsgsSource, heightUrl, parseHeight } from "./usgs.ts";

const place = { lat: 38, lon: -95 }; // pii-check: ignore (synthetic)

describe("USGS source", () => {
  it("reads the height, and nothing where there is no data", () => {
    expect(parseHeight({ location: {}, value: "8.649645805", resolution: 1 })).toBeCloseTo(8.65, 2);
    expect(parseHeight({ value: "-1000000" })).toBeUndefined();
    expect(() => parseHeight({ error: "x" })).toThrow();
  });

  it("asks for one point in WGS 84, in metres", () => {
    const url = new URL(heightUrl(place));
    expect(url.searchParams.get("x")).toBe("-95.000000");
    expect(url.searchParams.get("y")).toBe("38.000000");
    expect(url.searchParams.get("units")).toBe("Meters");
  });

  it("gives the ground at the house through the core", async () => {
    let n = 0;
    const fetch: FetchLike = (url) => {
      n += 1;
      // A synthetic slope: lower towards the south.
      const y = Number(new URL(url).searchParams.get("y"));
      const value = String(200 + (y - place.lat) * 111_320 * 0.1);
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ value }),
        text: () => Promise.resolve(JSON.stringify({ value })),
      });
    };
    const ground = await groundAt([createUsgsSource({ gapMs: 0 })], { country: "US" }, place, {
      fetch,
    });
    expect(n).toBe(5);
    expect(ground?.height).toBe(200);
    expect(ground?.fall).toBe(3);
    expect(ground?.towards).toBe(180);
    expect(ground?.attribution.source).toBe("USGS");
  });

  it("is offered for the whole United States", async () => {
    expect(usgsPackage.regions).toEqual(["US"]);
    expect(usgsPackage.bounds).toBeUndefined();
    expect((await usgsPackage.load()).id).toBe("usgs");
  });
});
