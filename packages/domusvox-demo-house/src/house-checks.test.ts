/**
 * The checks every build runs on the sample house (#346): plan rules, the
 * schema of every IFCX attribute, and what DomusVox requires of a model.
 * A sample or template with a door in a wall corner, a room nobody can
 * reach or a missing value fails the build.
 */
import { describe, expect, it } from "vitest";
import {
  DOMUSVOX_SCHEMAS,
  IFCX_STANDARD_SCHEMAS,
  compose,
  checkResult,
  houseToIfcx,
  planHints,
  requirementFindings,
  schemaProblems,
  wallsFromRooms,
  type House,
} from "@domusvox/core";
import { createDemoHouse } from "./index.ts";

const withWalls = (house: House): House =>
  house.building.floors.reduce((next, floor) => wallsFromRooms(next, floor.id), house);

describe("the sample house", () => {
  const house = withWalls(createDemoHouse());
  const layers = houseToIfcx(house, { id: "sample", timestamp: "2026-12-06T00:00:00Z" });
  const stack = [layers.built, layers.furnishing, layers.smartHome];

  it("has no plan mistakes", () => {
    expect(planHints(house).filter((hint) => hint.level === "error")).toEqual([]);
  });

  it("is barrier-free enough to be a good example", () => {
    // What the house accepts as meant (its unheated laundry and landing, #788) is no finding.
    expect(checkResult(house, { profiles: ["barrier-free"] }).open).toEqual([]);
  });

  it("passes the schema of every IFCX attribute", () => {
    expect(schemaProblems(stack, { ...IFCX_STANDARD_SCHEMAS, ...DOMUSVOX_SCHEMAS })).toEqual([]);
  });

  it("carries everything DomusVox requires", () => {
    expect(requirementFindings(compose(stack))).toEqual([]);
  });
});
