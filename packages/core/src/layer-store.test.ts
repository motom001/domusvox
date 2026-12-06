import { describe, expect, it } from "vitest";
import { compose, ifcxLayer } from "./ifcx.ts";
import { MemoryLayerStore, exportIfcx, isBranchName } from "./layer-store.ts";
import { layerStoreContract } from "./layer-store.contract.ts";

describe("MemoryLayerStore", () => {
  layerStoreContract(() => new MemoryLayerStore());
});

describe("exportIfcx", () => {
  it("merges the layers into one file that shows the same tree", () => {
    const built = ifcxLayer("built", [
      { path: "house", children: { Wall: "wall" } },
      { path: "wall", attributes: { height: 2.5, colour: "white" } },
    ]);
    const mine = ifcxLayer("mine", [{ path: "wall", attributes: { height: 2.6 } }]);
    const one = exportIfcx([built, mine], "house.ifcx", { timestamp: "t" });
    expect(compose([one])).toEqual(compose([built, mine]));
    expect(one.data.find((n) => n.path === "wall")?.attributes).toEqual({
      height: 2.6,
      colour: "white",
    });
  });
});

describe("isBranchName", () => {
  it("allows words and refuses the odd", () => {
    expect(isBranchName("Umbau barrierefrei")).toBe(true);
    expect(isBranchName("../etc")).toBe(false);
    expect(isBranchName("")).toBe(false);
  });
});
