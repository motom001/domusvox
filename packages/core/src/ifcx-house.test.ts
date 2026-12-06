import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { compose, flatten, schemaProblems, walk } from "./ifcx.ts";
import {
  DOMUSVOX_SCHEMAS,
  IFCX_STANDARD_SCHEMAS,
  hash128,
  houseToIfcx,
  ifcxPath,
} from "./ifcx-house.ts";
import type { House } from "./model.ts";
import { wallsFromRooms } from "./plan-edit.ts";

const sample = (): House => {
  let house = demo as unknown as House;
  for (const floor of house.building.floors) house = wallsFromRooms(house, floor.id);
  return house;
};

const classOf = (attributes: Readonly<Record<string, unknown>>) =>
  (attributes["bsi::ifc::class"] as { code: string } | undefined)?.code;

describe("houseToIfcx", () => {
  const house = sample();
  const layers = houseToIfcx(house, { id: "demo", timestamp: "2026-12-06T00:00:00Z" });
  const stack = [layers.built, layers.furnishing, layers.smartHome];

  it("passes the schema check of every attribute", () => {
    expect(schemaProblems(stack, { ...IFCX_STANDARD_SCHEMAS, ...DOMUSVOX_SCHEMAS })).toEqual([]);
  });

  it("composes into project → site → building → storeys", () => {
    const trees = compose(stack);
    expect(trees).toHaveLength(1);
    const [project] = trees;
    const building = project?.children.get("Site")?.children.get("Building");
    expect(classOf(building!.attributes)).toBe("IfcBuilding");
    expect(building?.children.size).toBe(house.building.floors.length);
  });

  it("writes walls as axis, width and height with a derived body", () => {
    const wall = house.apartment.walls?.[0];
    const node = flatten(stack).get(ifcxPath("wall", wall!.id));
    expect(classOf(node!.attributes)).toBe("IfcWall");
    expect(node?.attributes["bsi::ifc::prop::Width"]).toBeGreaterThan(0);
    expect(Object.keys(node!.children)).toEqual(expect.arrayContaining(["Axis", "Body"]));
    const body = flatten(stack).get(node!.children.Body!);
    expect(body?.attributes["domusvox::derived"]).toBeDefined();
  });

  it("puts every room, piece of furniture and device in the tree", () => {
    const [project] = compose(stack);
    const seen = new Set<string>();
    for (const step of walk(project!)) {
      const id = step.node.attributes["domusvox::id"];
      if (typeof id === "string") seen.add(id);
    }
    for (const room of house.apartment.rooms) expect(seen).toContain(room.id);
    for (const item of house.apartment.furniture ?? []) expect(seen).toContain(item.id);
    for (const device of house.household.devices) expect(seen).toContain(device.id);
  });

  it("writes opening widths to the millimetre, so an IDS check of 0.9 m passes (#373)", () => {
    const flat = flatten(stack);
    for (const opening of house.apartment.openings ?? []) {
      const width = flat.get(ifcxPath("opening", opening.id))?.attributes["bsi::ifc::prop::Width"];
      expect(width).toBe(Math.round((width as number) * 1000) / 1000);
    }
  });

  it("gives the same paths every time", () => {
    const again = houseToIfcx(house, { id: "demo", timestamp: "2026-12-06T00:00:00Z" });
    expect(again).toEqual(layers);
    expect(ifcxPath("wall", "w1")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(hash128("a")).not.toBe(hash128("b"));
  });
});

describe("measurement origin in IFCX", () => {
  it("writes where a wall's measurements come from, estimated when unknown", () => {
    let house = sample();
    const wall = house.apartment.walls?.[0];
    house = {
      ...house,
      apartment: {
        ...house.apartment,
        walls: (house.apartment.walls ?? []).map((w) =>
          w.id === wall?.id ? { ...w, provenance: { origin: "laser", at: "2026-12-06" } } : w,
        ),
      },
    };
    const stack = [houseToIfcx(house).built];
    const nodes = flatten(stack);
    expect(nodes.get(ifcxPath("wall", wall!.id))?.attributes["domusvox::origin"]).toEqual({
      origin: "laser",
      at: "2026-12-06",
    });
    const other = house.apartment.walls?.[1];
    expect(nodes.get(ifcxPath("wall", other!.id))?.attributes["domusvox::origin"]).toEqual({
      origin: "estimated",
    });
    expect(schemaProblems(stack, { ...IFCX_STANDARD_SCHEMAS, ...DOMUSVOX_SCHEMAS })).toEqual([]);
  });
});
