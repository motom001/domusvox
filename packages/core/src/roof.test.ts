import { describe, expect, it } from "vitest";
import { describeFacades } from "./facade.ts";
import { floorName, houseFromSetup } from "./onboarding.ts";
import { gableChoices, roofShapeOf, suggestFloorKinds } from "./roof.ts";
import { parseHouse } from "./validate.ts";

// A 12 × 8 m house, the long sides facing north and south.
const outline = [
  { x: -6, y: -4 },
  { x: 6, y: -4 },
  { x: 6, y: 4 },
  { x: -6, y: 4 },
];

describe("roof", () => {
  it("reads roof shapes as sources name them", () => {
    expect(roofShapeOf("gabled")).toBe("gabled");
    expect(roofShapeOf("Satteldach")).toBe("gabled");
    expect(roofShapeOf("3300")).toBe("half-hipped");
    expect(roofShapeOf("onion")).toBeUndefined();
  });

  it("suggests a lived-in attic under a pitched roof, not under a flat one", () => {
    expect(suggestFloorKinds(3, "gabled")).toEqual(["full", "full", "attic"]);
    expect(suggestFloorKinds(3, "flat")).toEqual(["full", "full", "full"]);
    expect(suggestFloorKinds(1, "gabled")).toEqual(["full"]);
  });

  it("offers the short sides as gable ends first", () => {
    const sides = describeFacades(outline);
    const [usual, other] = gableChoices(outline, sides) ?? [[], []];
    expect(usual.map((s) => s.facing).sort()).toEqual(["E", "W"]);
    expect(other.map((s) => s.facing).sort()).toEqual(["N", "S"]);
  });

  it("names floors under the roof and keeps the roof in the house", () => {
    const house = houseFromSetup({
      site: { outline, sources: [] },
      levels: 4,
      basement: true,
      floorKinds: ["full", "full", "attic", "top-loft"],
      roof: "gabled",
      gables: [1, 3],
      area: { kind: "house" },
    });
    expect(house.building.floors.map((f) => f.kind)).toEqual([
      "basement",
      "full",
      "full",
      "attic",
      "top-loft",
    ]);
    expect(house.building.floors[4]?.name).toEqual(floorName(3, "top-loft"));
    expect(house.building.site?.roof).toBe("gabled");
    expect(house.building.site?.gables).toEqual([1, 3]);
    expect(() => parseHouse(JSON.parse(JSON.stringify(house)))).not.toThrow();
  });
});
