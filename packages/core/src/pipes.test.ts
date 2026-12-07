import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { connectionById, connectionsAt, connectionsOf } from "./connections.ts";
import { schemaProblems } from "./ifcx.ts";
import { houseToIfcx, ifcxPath } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import type { House } from "./model.ts";
import {
  fittingIfc,
  mainShutoff,
  newPipeId,
  pipesOf,
  prunePipes,
  putFitting,
  putPipe,
  removeFitting,
  removePipe,
  shutoffsFor,
} from "./pipes.ts";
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

/** A gas supply: entry, meter, main gas cock, a cock at the cooker. */
const withGas = (): House => {
  let h = house();
  h = putFitting(h, "gas", {
    id: "gas-entry",
    role: "entry",
    name: "House connection",
    roomId: "laundry",
  });
  h = putFitting(h, "gas", { id: "gas-meter", role: "meter", name: "Gas meter" });
  h = putFitting(h, "gas", { id: "gas-main", role: "shutoff", name: "Main gas cock" });
  h = putFitting(h, "gas", { id: "gas-cooker-cock", role: "shutoff", name: "Cooker" });
  h = putPipe(h, "gas", { id: "gas-1", from: "gas-entry", to: "gas-meter" });
  h = putPipe(h, "gas", { id: "gas-2", from: "gas-meter", to: "gas-main" });
  h = putPipe(h, "gas", { id: "gas-3", from: "gas-main", to: "gas-cooker-cock", dn: 15 });
  h = putPipe(h, "gas", { id: "gas-4", from: "gas-cooker-cock", to: "kitchen-storage" });
  return h;
};

describe("water and gas, what is connected to what (#557)", () => {
  it("the demo house has its water and is valid", () => {
    expect(invalid(house())).toEqual([]);
    expect(pipesOf(house(), "water").fittings.length).toBeGreaterThan(5);
    expect(pipesOf(house(), "gas")).toEqual({ fittings: [], pipes: [] });
  });

  it("finds the main stopcock", () => {
    expect(mainShutoff(house(), "water")?.id).toBe("water-main");
    expect(mainShutoff(withGas(), "gas")?.id).toBe("gas-main");
    expect(mainShutoff(house(), "gas")).toBeUndefined();
  });

  it("says which valves to close for a tap, the nearest first", () => {
    expect(shutoffsFor(house(), "water", "guest-wc-sink").map((f) => f.id)).toEqual([
      "water-valve-ground",
      "water-main",
    ]);
    // Cold from the upper floor valve, hot from the tank: both ways, each valve once.
    expect(shutoffsFor(house(), "water", "bathroom-sink").map((f) => f.id)).toEqual([
      "water-valve-upper",
      "water-main",
    ]);
    expect(shutoffsFor(withGas(), "gas", "kitchen-storage").map((f) => f.id)).toEqual([
      "gas-cooker-cock",
      "gas-main",
    ]);
    expect(shutoffsFor(house(), "water", "kitchen")).toEqual([]);
  });

  it("are connections of trade water and gas, named after the pipe", () => {
    const h = withGas();
    expect(connectionsOf(h, "gas").map((c) => c.id)).toEqual(["gas-1", "gas-2", "gas-3", "gas-4"]);
    expect(connectionById(h, "water-pipe-washer")).toEqual({
      id: "water-pipe-washer",
      trade: "water",
      kind: "feeds",
      from: { id: "water-valve-ground" },
      to: { id: "laundry-washer-dryer" },
      source: { layer: "water", id: "water-pipe-washer" },
    });
    expect(connectionsAt(h, "bathroom-bathtub", "water")).toHaveLength(2);
  });

  it("removes a fitting with its pipes, and a single pipe", () => {
    const h = removeFitting(withGas(), "gas", "gas-meter");
    expect(pipesOf(h, "gas").pipes.map((p) => p.id)).toEqual(["gas-3", "gas-4"]);
    expect(pipesOf(removePipe(h, "gas", "gas-3"), "gas").pipes.map((p) => p.id)).toEqual(["gas-4"]);
  });

  it("gives new ids that are free in water and gas", () => {
    const values = [0, 0, 0.5];
    const random = () => values.shift() ?? 0.9;
    const h = putFitting(withGas(), "gas", { id: "gas-000000", role: "other", name: "x" });
    expect(newPipeId(h, "gas", random)).toBe("gas-i00000");
  });

  it("drops room and plan links to parts that are gone, pipes may dangle", () => {
    let h = withGas();
    h = putFitting(h, "gas", { id: "gas-x", role: "other", name: "x", roomId: "attic" });
    const pruned = prunePipes(h);
    expect(pipesOf(pruned, "gas").fittings.find((f) => f.id === "gas-x")?.roomId).toBeUndefined();
    expect(prunePipes(pruned)).toBe(pruned);
  });

  it("is checked with the house", () => {
    let h = withGas();
    h = putPipe(h, "gas", { id: "gas-5", from: "gas-main", to: "gas-main", medium: "hot" });
    h = putFitting(h, "water", { id: "kitchen", role: "tap" as "outlet", name: "" });
    h = putFitting(h, "gas", { id: "water-main", role: "shutoff", name: "Twice" });
    expect(invalid(h)).toEqual([
      'water.fittings[8].id "kitchen" is used twice',
      "water.fittings[8].name is missing",
      "water.fittings[8].role must be one of entry, meter, shutoff, filter, pressure_reducer, check_valve, water_heater, outlet, other",
      'gas.fittings[4].id "water-main" is used twice',
      "gas.pipes[4] must connect two different ends",
      "gas.pipes[4].medium is for water only",
    ]);
  });
});

describe("water and gas as IFCX layers (#557)", () => {
  const layers = houseToIfcx(withGas(), { id: "demo" });

  it("use the IFC 4.3 words and keep to the schemas", () => {
    expect(schemaProblems([layers.water, layers.gas])).toEqual([]);
    expect(fittingIfc("meter", "gas")).toEqual({ code: "IfcFlowMeter", type: "GASMETER" });
    expect(fittingIfc("shutoff", "water")).toEqual({ code: "IfcValve", type: "ISOLATING" });
    const meter = layers.water.data.find(
      (n) => n.path === ifcxPath("water-fitting", "water-meter") && n.attributes,
    );
    expect(meter?.attributes?.["bsi::ifc::class"]).toMatchObject({ code: "IfcFlowMeter" });
    const pipe = layers.gas.data.find(
      (n) => n.path === ifcxPath("gas-pipe", "gas-4") && n.attributes,
    );
    expect(pipe?.attributes?.["bsi::ifc::class"]).toMatchObject({ code: "IfcPipeSegment" });
    expect(pipe?.attributes?.["domusvox::feeds"]).toEqual([
      ifcxPath("furniture", "kitchen-storage"),
    ]);
  });

  it("comes back the same, water and gas kept apart", () => {
    const h = withGas();
    const back = ifcxToHouse([layers.built, layers.furnishing, layers.water, layers.gas]);
    expect(back.water).toEqual(h.water);
    expect(back.gas).toEqual(h.gas);
    expect(ifcxToHouse([layers.built], h).gas).toEqual(h.gas);
  });
});
