import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { connectionsOf } from "./connections.ts";
import { schemaProblems } from "./ifcx.ts";
import { houseToIfcx, ifcxPath } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import type { House } from "./model.ts";
import {
  routeLength,
  routesFor,
  routesOf,
  routesOnFloor,
  withRoutes,
  type Route,
} from "./routes.ts";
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

const kitchenCable: Route = {
  id: "line-kitchen",
  kind: "electrical",
  floorId: "ground-floor",
  points: [
    { x: 1, y: 1 },
    { x: 4, y: 1 },
    { x: 4, y: 5 },
  ],
  height: 2.3,
  run: "wall",
  junctions: [1],
  connection: "circuit-kitchen>kitchen",
};
const waterPipe: Route = {
  id: "line-water",
  kind: "water",
  floorId: "ground-floor",
  points: [
    { x: 0, y: 0 },
    { x: 0, y: 2 },
  ],
  height: -0.03,
  run: "floor",
  diameter: 0.02,
  suggested: true,
};
const withLines = () => withRoutes(house(), [kitchenCable, waterPipe]);

describe("routes, the drawn lines (#555)", () => {
  it("are found by trade, floor and the connection they carry", () => {
    const h = withLines();
    expect(routesOf(h).map((r) => r.id)).toEqual(["line-kitchen", "line-water"]);
    expect(routesOf(h, "water").map((r) => r.id)).toEqual(["line-water"]);
    expect(routesOnFloor(h, "upper-floor")).toEqual([]);
    expect(routesFor(h, "circuit-kitchen>kitchen").map((r) => r.id)).toEqual(["line-kitchen"]);
  });

  it("carry a connection that stage 1 knows", () => {
    const ids = new Set(connectionsOf(house()).map((c) => c.id));
    expect(ids.has(kitchenCable.connection ?? "")).toBe(true);
  });

  it("measure their length along the points", () => {
    expect(routeLength(kitchenCable)).toBe(7);
  });

  it("drop the field when none are left", () => {
    expect("routes" in withRoutes(withLines(), [])).toBe(false);
  });

  it("are checked with the house", () => {
    expect(invalid(withLines())).toEqual([]);
    const broken = withRoutes(house(), [
      { ...kitchenCable, floorId: "attic", points: [{ x: 0, y: 0 }], junctions: [3] },
      { ...waterPipe, id: "kitchen", kind: "steam" as Route["kind"], diameter: 0 },
    ]);
    expect(invalid(broken)).toEqual([
      "routes[0].floorId must name a floor",
      "routes[0].points needs at least two points",
      "routes[0].junctions must be point numbers",
      'routes[1].id "kitchen" is used twice',
      "routes[1].kind must be one of electrical, water, heating, gas, air, ventilation, conduit, network, other",
      "routes[1].diameter must be above zero",
    ]);
  });
});

describe("routes as an IFCX layer (#555)", () => {
  const layers = houseToIfcx(withLines(), { id: "demo" });
  const data = layers.routes.data;
  const at = (id: string) => data.find((n) => n.path === ifcxPath("route", id) && n.attributes);

  it("uses cable, pipe and duct segments in their storey and keeps to the schemas", () => {
    expect(schemaProblems([layers.routes])).toEqual([]);
    expect(at("line-kitchen")?.attributes?.["bsi::ifc::class"]).toMatchObject({
      code: "IfcCableSegment",
    });
    expect(at("line-kitchen")?.attributes?.["domusvox::carries"]).toBe("circuit-kitchen>kitchen");
    expect(at("line-water")?.attributes?.["bsi::ifc::class"]).toMatchObject({
      code: "IfcPipeSegment",
    });
    const storey = data.find((n) => n.path === ifcxPath("storey", "ground-floor"));
    expect(storey?.children).toEqual({
      Route_line_kitchen: ifcxPath("route", "line-kitchen"),
      Route_line_water: ifcxPath("route", "line-water"),
    });
  });

  it("comes back the same from the layers", () => {
    const h = withLines();
    const l = houseToIfcx(h, { id: "demo" });
    expect(ifcxToHouse([l.built, l.routes]).routes).toEqual(h.routes);
    expect(ifcxToHouse([l.built], h).routes).toEqual(h.routes);
    expect(ifcxToHouse([l.built], house()).routes).toBeUndefined();
  });
});
