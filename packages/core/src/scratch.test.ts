import { describe, expect, it } from "vitest";
import { siteFromScratch } from "./scratch.ts";
import { siteProblems } from "./site.ts";

describe("a house from scratch", () => {
  it("turns the street side towards the given direction", () => {
    const site = siteFromScratch({ front: 9, depth: 12, street: "E", levels: 3 });
    expect(siteProblems(site)).toEqual([]);
    expect(site.location).toBeUndefined();
    expect(site.sources).toEqual([]);
    expect(site.levels).toBe(3);
    const street = site.facades?.filter((f) => f.kind === "street");
    expect(street).toEqual([expect.objectContaining({ facing: "E", length: 9 })]);
    expect(site.facades?.find((f) => f.facing === "N")?.length).toBe(12);
  });

  it("marks no street side when the direction is not known", () => {
    const site = siteFromScratch({ front: 10, depth: 8 });
    expect(site.facades?.map((f) => f.kind)).toEqual(["other", "other", "other", "other"]);
    expect(site.facades?.find((f) => f.facing === "N")?.length).toBe(10);
  });

  it("keeps sizes within sensible limits", () => {
    const site = siteFromScratch({ front: 0, depth: Number.NaN, street: "S" });
    const xs = site.outline.map((p) => p.x);
    const ys = site.outline.map((p) => p.y);
    expect(Math.max(...xs)).toBe(3);
    expect(Math.max(...ys)).toBe(10);
  });
});
