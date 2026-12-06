import { describe, expect, it } from "vitest";
import { compose, ifcxLayer } from "./ifcx.ts";
import { requirementFindings } from "./ifcx-requirements.ts";

describe("requirements", () => {
  it("names elements that miss a required attribute", () => {
    const cls = (code: string) => ({ "bsi::ifc::class": { code, uri: code } });
    const file = ifcxLayer("t", [
      {
        path: "storey",
        attributes: { ...cls("IfcBuildingStorey"), "bsi::ifc::prop::Name": "EG" },
        children: { W: "wall" },
      },
      { path: "wall", attributes: { ...cls("IfcWall"), "bsi::ifc::prop::Width": 0.2 } },
    ]);
    expect(requirementFindings(compose([file]))).toEqual([
      {
        where: "W",
        ifcClass: "IfcWall",
        missing: ["bsi::ifc::prop::Height", "domusvox::origin", "domusvox::fingerprint"],
        because: "walls are drawn from axis, width and height and compared on return",
      },
    ]);
  });
});
