import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { compareMeasure, isBetter, isMeasureOrigin } from "./measure-origin.ts";
import { parseHouse } from "./validate.ts";

describe("measure origin", () => {
  it("ranks laser over scan over map over a guess", () => {
    expect(isBetter({ origin: "laser" }, { origin: "scan" })).toBe(true);
    expect(isBetter({ origin: "map" }, { origin: "scan" })).toBe(false);
    expect(isBetter({ origin: "estimated" }, undefined)).toBe(true);
  });

  it("prefers the newer of two equal sources", () => {
    expect(
      isBetter({ origin: "scan", at: "2026-12-06" }, { origin: "scan", at: "2026-01-01" }),
    ).toBe(true);
  });

  it("lets a stated accuracy count", () => {
    expect(isBetter({ origin: "plan", accuracy: 0.2 }, { origin: "scan" })).toBe(false);
  });

  it("agrees within both uncertainties and keeps the better value", () => {
    const verdict = compareMeasure(
      { value: 4.2, provenance: { origin: "map" } },
      { value: 4.03, provenance: { origin: "laser" } },
    );
    expect(verdict.kind).toBe("agree");
    expect(verdict.kind === "agree" && verdict.keep).toBe("incoming");
  });

  it("replaces with a better source that disagrees, and keeps against a worse one", () => {
    expect(
      compareMeasure(
        { value: 3.0, provenance: { origin: "scan" } },
        { value: 3.4, provenance: { origin: "laser" } },
      ).kind,
    ).toBe("replace");
    expect(
      compareMeasure(
        { value: 3.0, provenance: { origin: "laser" } },
        { value: 3.4, provenance: { origin: "scan" } },
      ).kind,
    ).toBe("keep");
  });

  it("knows the names", () => {
    expect(isMeasureOrigin("laser")).toBe(true);
    expect(isMeasureOrigin("guess")).toBe(false);
  });
});

describe("provenance in the house model", () => {
  const room = demo.apartment.rooms[0];
  const withRoom = (provenance: unknown) => ({
    ...demo,
    apartment: {
      ...demo.apartment,
      rooms: [{ ...room, provenance }, ...demo.apartment.rooms.slice(1)],
    },
  });

  it("is checked when present", () => {
    expect(() => parseHouse(withRoom({ origin: "guess" }))).toThrow(/provenance/);
    expect(() => parseHouse(withRoom({ origin: "laser", accuracy: 0.003 }))).not.toThrow();
  });
});
