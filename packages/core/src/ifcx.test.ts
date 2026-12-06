import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  IFCX_VERSION,
  IfcxError,
  assertIfcxFile,
  compose,
  diff,
  flatten,
  ifcxLayer,
  roots,
  schemaProblems,
  walk,
  type IfcxNode,
  type IfcxSchemas,
} from "./ifcx.ts";

const layer = (id: string, data: IfcxNode[], schemas: IfcxSchemas = {}) =>
  ifcxLayer(id, data, { timestamp: "2026-12-06T00:00:00Z", schemas });

describe("flatten", () => {
  it("lets a later layer win and null remove a key", () => {
    const built = layer("built", [
      { path: "wall", attributes: { height: 250, colour: "white" }, children: { Axis: "axis" } },
    ]);
    const mine = layer("mine", [
      { path: "wall", attributes: { height: 260, colour: null }, children: { Axis: null } },
    ]);
    const wall = flatten([built, mine]).get("wall");
    expect(wall?.attributes).toEqual({ height: 260 });
    expect(wall?.children).toEqual({});
  });
});

describe("compose", () => {
  const types = layer("types", [
    { path: "sofa-type", attributes: { width: 200 }, children: { Body: "sofa-body" } },
    { path: "sofa-body", attributes: { mesh: "box" } },
  ]);
  const house = layer("house", [
    { path: "house", children: { Living: "living" } },
    { path: "living", children: { Sofa: "sofa" } },
    { path: "sofa", inherits: { type: "sofa-type" }, attributes: { x: 1 } },
  ]);

  it("builds the tree from roots and resolves inherits", () => {
    const [tree] = compose([types, house]);
    expect(tree?.path).toBe("house");
    const sofa = tree?.children.get("Living")?.children.get("Sofa");
    expect(sofa?.attributes).toEqual({ width: 200, x: 1 });
    expect(sofa?.children.get("Body")?.attributes).toEqual({ mesh: "box" });
  });

  it("lets the occurrence override its type", () => {
    const own = layer("own", [{ path: "sofa", attributes: { width: 180 } }]);
    const [tree] = compose([types, house, own]);
    const sofa = tree?.children.get("Living")?.children.get("Sofa");
    expect(sofa?.attributes.width).toBe(180);
  });

  it("names the roots and walks the tree", () => {
    const nodes = flatten([types, house]);
    expect(roots(nodes)).toEqual(["house"]);
    const [tree] = compose([types, house]);
    const names = [...walk(tree!)].map((step) => step.names.join("/"));
    expect(names).toEqual(["", "Living", "Living/Sofa", "Living/Sofa/Body"]);
  });

  it("refuses cycles and missing targets", () => {
    const loop = layer("loop", [
      { path: "top", children: { A: "a" } },
      { path: "a", children: { B: "b" } },
      { path: "b", children: { A: "a" } },
    ]);
    expect(() => compose([loop])).toThrow(IfcxError);
    const missing = layer("missing", [{ path: "top", children: { A: "nowhere" } }]);
    expect(() => compose([missing])).toThrow(/Unknown node/);
  });
});

describe("diff", () => {
  it("keeps only what changed", () => {
    const base = layer("base", [
      { path: "wall", attributes: { height: 250, width: 24 } },
      { path: "door", attributes: { width: 90 } },
    ]);
    const next = layer("next", [{ path: "wall", attributes: { height: 260, width: 24 } }]);
    const change = diff([base], [next], "change", { timestamp: "t" });
    expect(change.data).toEqual([
      { path: "door", attributes: { width: null } },
      { path: "wall", attributes: { height: 260 } },
    ]);
  });

  it("is the inverse of federation", () => {
    const record = fc.dictionary(
      fc.constantFrom("a", "b", "c"),
      fc.oneof(fc.integer(), fc.string()),
    );
    const nodes = fc.array(
      fc.record({ path: fc.constantFrom("p", "q", "r"), attributes: record }),
      { maxLength: 6 },
    );
    fc.assert(
      fc.property(nodes, nodes, (a, b) => {
        const base = [layer("a", a)];
        const next = [layer("b", b)];
        const change = diff(base, next, "d");
        const strip = (map: ReturnType<typeof flatten>) =>
          [...map.values()]
            .filter((n) => Object.keys(n.attributes).length > 0)
            .map((n) => [n.path, n.attributes])
            .sort();
        expect(strip(flatten([...base, change]))).toEqual(strip(flatten(next)));
      }),
    );
  });
});

describe("checks", () => {
  const schemas: IfcxSchemas = {
    "bsi::ifc::prop::Height": { value: { dataType: "Real" } },
    "bsi::ifc::class": {
      value: {
        dataType: "Object",
        objectRestrictions: {
          values: { code: { dataType: "String" }, uri: { dataType: "String" } },
        },
      },
    },
  };

  it("finds attributes without schema or with wrong values", () => {
    const file = layer(
      "built",
      [
        { path: "wall", attributes: { "bsi::ifc::prop::Height": "high" } },
        { path: "slab", attributes: { "bsi::ifc::class": { code: "IfcSlab" } } },
        { path: "roof", attributes: { "domusvox::unknown": 1 } },
      ],
      schemas,
    );
    expect(schemaProblems([file])).toEqual([
      "wall bsi::ifc::prop::Height should be a number",
      "slab bsi::ifc::class.uri is missing",
      "roof domusvox::unknown: no schema",
    ]);
  });

  it("accepts only the pinned version", () => {
    expect(() => {
      assertIfcxFile(layer("ok", []));
    }).not.toThrow();
    const other = {
      ...layer("x", []),
      header: { ...layer("x", []).header, ifcxVersion: "ifcx_beta" },
    };
    expect(() => {
      assertIfcxFile(other);
    }).toThrow(IFCX_VERSION);
    expect(() => {
      assertIfcxFile({ header: layer("x", []).header, data: [{}] });
    }).toThrow(/path/);
  });
});
