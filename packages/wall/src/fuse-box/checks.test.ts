import { createDemoHouse } from "@domusvox/demo-house";
import { electricalOf, putCircuit, putModule, type BoardModule, type House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { maxCurrentFor, outageOf, partHints, partProblems } from "./checks.ts";
import { withValue } from "./ModuleDetails.tsx";

const demo = createDemoHouse();
const part = (house: House, id: string): BoardModule => {
  const found = electricalOf(house).modules.find((m) => m.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe("warnings at the parts of the fuse box", () => {
  it("finds nothing in the demo house", () => {
    for (const m of electricalOf(demo).modules) expect(partProblems(demo, m)).toEqual([]);
  });

  it("asks for an RCD in front of a breaker with a circuit", () => {
    const house = putModule(demo, withValue(part(demo, "breaker-kitchen"), "fedBy", undefined));
    expect(partProblems(house, part(house, "breaker-kitchen"))).toEqual(["noRcd"]);
  });

  it("notes an RCD behind another RCD", () => {
    const house = putModule(demo, { ...part(demo, "rcd-2"), fedBy: "rcd-1" });
    expect(partProblems(house, part(house, "rcd-2"))).toEqual(["rcdBehindRcd"]);
  });

  it("notes a cable that is thin for the breaker", () => {
    const house = putModule(demo, { ...part(demo, "breaker-lights-ground"), ratedCurrent: 20 });
    expect(partProblems(house, part(house, "breaker-lights-ground"))).toEqual(["cableThin"]);
    expect(maxCurrentFor(1.5)).toBe(16);
    expect(maxCurrentFor(3)).toBeUndefined();
  });

  it("notes a high voltage drop at a long cable with a big load", () => {
    const circuit = electricalOf(demo).circuits.find((c) => c.id === "circuit-kitchen");
    if (!circuit?.cable) throw new Error("circuit");
    const house = putCircuit(demo, {
      ...circuit,
      cable: { ...circuit.cable, length: 80 },
      load: 3500,
    });
    expect(partProblems(house, part(house, "breaker-kitchen"))).toContain("dropHigh");
  });
});

describe("outageOf", () => {
  it("takes the parts that hang on an RCD and their circuits along", () => {
    const house = demo;
    const rcd = electricalOf(house).modules.find((m) => m.kind === "rcd");
    expect(rcd).toBeDefined();
    if (!rcd) return;
    const { modules, circuits } = outageOf(house, rcd.id);
    expect(modules.map((m) => m.id)).toContain(rcd.id);
    expect(modules.length).toBeGreaterThan(1);
    expect(circuits.length).toBeGreaterThan(0);
  });
});

describe("selectivity and empty circuits (#654)", () => {
  it("warns when the breaker in front is not larger, and hints at a circuit that feeds nothing", () => {
    const house = createDemoHouse();
    const kitchen = electricalOf(house).modules.find((m) => m.id === "breaker-kitchen");
    const cooker = electricalOf(house).modules.find((m) => m.id === "breaker-cooker");
    if (!kitchen || !cooker) throw new Error("no breaker");
    const small: BoardModule = { ...kitchen, id: "small", slot: 9, fedBy: kitchen.id };
    const withSmall = putModule(house, small);
    expect(partProblems(withSmall, small)).toContain("notSelective");
    expect(partProblems(withSmall, { ...small, ratedCurrent: 10 })).not.toContain("notSelective");
    expect(partHints(house, cooker)).toEqual(["feedsNothing"]);
  });
});
