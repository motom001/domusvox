import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import {
  heatingHints,
  heatingOf,
  newHeatingId,
  pruneHeating,
  putChimney,
  putHeatSource,
  putHeatingDesign,
  removeHeatingPart,
  type Chimney,
} from "./heating.ts";
import { houseToIfcx } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import type { House } from "./model.ts";
import { HouseValidationError, parseHouse } from "./validate.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

const invalid = (h: unknown) => {
  try {
    parseHouse(h);
    return [];
  } catch (error) {
    if (error instanceof HouseValidationError) return error.problems;
    throw error;
  }
};

const chimney: Chimney = {
  id: "chimney-1",
  name: { en: "Chimney", de: "Schornstein" },
  roomId: "living-room",
  height: 9,
  flueDiameter: 18,
};

describe("chimneys with their stoves (#569)", () => {
  it("connects exactly the chosen heat sources and keeps the rest of the heating", () => {
    const base = putHeatingDesign(house(), { standard: "1977_1994" });
    const h = putChimney(base, chimney, ["heat-wood-stove"]);
    const heating = heatingOf(h);
    expect(heating.chimneys).toEqual([chimney]);
    expect(heating.heatSources.find((s) => s.id === "heat-wood-stove")?.chimneyId).toBe(
      "chimney-1",
    );
    expect(heating.design).toEqual({ standard: "1977_1994" });
    expect(invalid(h)).toEqual([]);
    // Unticking drops the link.
    const none = putChimney(h, chimney, []);
    expect(heatingOf(none).heatSources.some((s) => s.chimneyId)).toBe(false);
    expect(newHeatingId(h, "chimney", () => 0)).not.toBe("chimney-1");
  });

  it("hints at a shared flue and at a stove without a chimney, only once chimneys are known", () => {
    expect(heatingHints(house()).some((x) => x.kind === "stove-without-chimney")).toBe(false);
    const empty = putChimney(house(), chimney, []);
    expect(heatingHints(empty)).toContainEqual({
      kind: "stove-without-chimney",
      id: "heat-wood-stove",
    });
    const shared = putChimney(house(), chimney, ["heat-wood-stove", "heat-gas-boiler"]);
    expect(heatingHints(shared)).toContainEqual({ kind: "shared-flue", id: "chimney-1" });
    const two = putChimney(house(), { ...chimney, flues: 2 }, [
      "heat-wood-stove",
      "heat-gas-boiler",
    ]);
    expect(heatingHints(two).some((x) => x.kind === "shared-flue")).toBe(false);
  });

  it("drops the link when the chimney is removed, and keeps the design", () => {
    const h = putChimney(putHeatingDesign(house(), { outsideTemperature: -14 }), chimney, [
      "heat-wood-stove",
    ]);
    const gone = removeHeatingPart(h, "chimney-1");
    expect(heatingOf(gone).chimneys).toEqual([]);
    expect(heatingOf(gone).heatSources.some((s) => s.chimneyId)).toBe(false);
    expect(heatingOf(gone).design).toEqual({ outsideTemperature: -14 });
    // Removing another part keeps chimneys and design too.
    const other = removeHeatingPart(h, "hc-radiators");
    expect(heatingOf(other).chimneys).toEqual([chimney]);
    expect(heatingOf(other).design).toEqual({ outsideTemperature: -14 });
  });

  it("keeps chimneys through IFCX and pruning", () => {
    const h = putChimney(house(), chimney, ["heat-wood-stove"]);
    const back = ifcxToHouse(
      (({ built, heating }) => [built, heating])(houseToIfcx(h, { id: "demo" })),
    );
    expect(heatingOf(back).chimneys).toEqual([chimney]);
    expect(heatingOf(back).heatSources.find((s) => s.id === "heat-wood-stove")?.chimneyId).toBe(
      "chimney-1",
    );
    const noRoom = pruneHeating({
      ...h,
      apartment: {
        ...h.apartment,
        rooms: h.apartment.rooms.filter((r) => r.id !== "living-room"),
      },
    });
    expect(heatingOf(noRoom).chimneys?.[0]?.roomId).toBeUndefined();
  });

  it("refuses broken chimneys and links", () => {
    const bad = putChimney(house(), { ...chimney, height: -1, flueDiameter: 2, flues: 0 }, []);
    const problems = invalid(bad).join(" ");
    expect(problems).toMatch(/height must be metres/u);
    expect(problems).toMatch(/flueDiameter must be/u);
    expect(problems).toMatch(/flues must be 1 to 12/u);
    const unknown = putHeatSource(house(), {
      ...(heatingOf(house()).heatSources[1] ?? { id: "x", name: "x", kind: "wood_stove" }),
      chimneyId: "nope",
    });
    expect(invalid(unknown).join(" ")).toMatch(/chimneyId is unknown/u);
  });
});
