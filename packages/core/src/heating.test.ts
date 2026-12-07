import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { connectionsAt, connectionsOf } from "./connections.ts";
import {
  heatOfRoom,
  heatingHints,
  heatingOf,
  heatingProblems,
  newHeatingId,
  pruneHeating,
  putHeatSource,
  putHeatingCircuit,
  putHeatingSurface,
  putManifold,
  removeHeatingPart,
} from "./heating.ts";
import { schemaProblems } from "./ifcx.ts";
import { houseToIfcx, ifcxPath } from "./ifcx-house.ts";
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

describe("the heating (#477, #478)", () => {
  it("is in the demo house: a gas boiler, a wood stove, two circuits and a manifold", () => {
    const h = heatingOf(house());
    expect(h.heatSources.map((s) => s.kind)).toEqual(["gas_boiler", "wood_stove"]);
    expect(h.circuits.map((c) => c.type)).toEqual(["mixed", "direct"]);
    expect(h.manifolds[0]?.outlets.map((o) => o.number)).toEqual([1, 2, 3, 4, 5]);
    expect(invalid(house())).toEqual([]);
  });

  it("is empty for a house without one", () => {
    const rest = Object.fromEntries(Object.entries(house()).filter(([k]) => k !== "heating"));
    expect(heatingOf(rest as unknown as House)).toEqual({
      heatSources: [],
      circuits: [],
      manifolds: [],
      surfaces: [],
    });
  });

  it("says how a room gets warm", () => {
    const living = heatOfRoom(house(), "living-room");
    expect(living.map((r) => [r.what, r.id])).toEqual([
      ["surface", "surface-living-room"],
      ["source", "heat-wood-stove"],
    ]);
    expect(living[0]).toMatchObject({
      surfaceKind: "floor",
      outlets: [1, 2],
      manifold: { id: "manifold-ground-floor" },
      circuit: { id: "hc-underfloor" },
    });
    expect(heatOfRoom(house(), "bathroom")).toMatchObject([
      { what: "radiator", id: "bathroom-towel-radiator", circuit: { id: "hc-radiators" } },
    ]);
    expect(heatOfRoom(house(), "landing")).toEqual([]);
  });

  it("counts a loop that names the room itself as underfloor heating of the room", () => {
    const h = putManifold(house(), {
      ...heatingOf(house()).manifolds[0]!,
      outlets: [...heatingOf(house()).manifolds[0]!.outlets, { number: 6, feeds: "laundry" }],
    });
    expect(heatOfRoom(h, "laundry")).toMatchObject([
      { what: "surface", id: "laundry", surfaceKind: "floor", outlets: [6] },
    ]);
  });

  it("adds and replaces parts, keeps outlets in order and removes links with a part", () => {
    let h = putManifold(house(), {
      id: "manifold-upper",
      name: "Upper",
      circuitId: "hc-underfloor",
      outlets: [{ number: 2 }, { number: 1, feeds: "surface-kitchen" }],
    });
    expect(heatingOf(h).manifolds[1]?.outlets.map((o) => o.number)).toEqual([1, 2]);
    h = putHeatingSurface(h, { id: "surface-bath", roomId: "bathroom", kind: "wall" });
    h = putHeatingCircuit(h, { id: "hc-extra", name: "Extra", feeds: ["surface-bath"] });
    h = putHeatSource(h, { id: "heat-hp", name: "Heat pump", kind: "heat_pump_air", power: 9 });
    expect(heatingOf(h).heatSources).toHaveLength(3);
    h = removeHeatingPart(h, "surface-kitchen");
    expect(heatingOf(h).surfaces.some((s) => s.id === "surface-kitchen")).toBe(false);
    expect(heatingOf(h).manifolds[0]?.outlets[2]).toEqual({
      number: 3,
      length: 95,
      actuatorId: "kitchen-loop-valve",
    });
    h = removeHeatingPart(h, "hc-underfloor");
    expect(heatingOf(h).manifolds.every((m) => m.circuitId === undefined)).toBe(true);
    h = removeHeatingPart(h, "heat-gas-boiler");
    expect(heatingOf(h).circuits[0]?.heatSourceId).toBeUndefined();
    expect(invalid(h)).toEqual([]);
  });

  it("makes new ids that are not taken", () => {
    let n = 0;
    const steps = [0, 0, 1];
    const random = () => (steps[n++] ?? 0.5) / 36 ** 6;
    const h = putHeatSource(house(), { id: "heat-000000", name: "x", kind: "other" });
    expect(newHeatingId(h, "heat", random)).toBe("heat-000001");
  });

  it("drops room, plan and device links to parts that are gone", () => {
    const h = house();
    const gone: House = {
      ...h,
      apartment: {
        ...h.apartment,
        rooms: h.apartment.rooms.filter((r) => r.id !== "guest-wc"),
        furniture: (h.apartment.furniture ?? []).filter((f) => f.id !== "study-radiator"),
      },
    };
    const pruned = heatingOf(pruneHeating(gone));
    expect(pruned.surfaces.some((s) => s.roomId === "guest-wc")).toBe(false);
    expect(pruned.circuits[1]?.feeds).not.toContain("study-radiator");
    expect(pruned.manifolds[0]?.outlets[4]).toEqual({ number: 5, length: 25 });
    expect(pruneHeating(h)).toBe(h);
  });

  it("gives calm hints: an outlet without a target, a surface without a loop, a stove taking room air", () => {
    let h = putManifold(house(), {
      ...heatingOf(house()).manifolds[0]!,
      outlets: [...heatingOf(house()).manifolds[0]!.outlets, { number: 6 }],
    });
    h = putHeatingSurface(h, { id: "surface-bath", roomId: "bathroom", kind: "floor" });
    h = putHeatSource(h, { ...heatingOf(h).heatSources[1]!, combustionAir: "room" });
    expect(heatingHints(h)).toEqual([
      { kind: "outlet-without-target", id: "manifold-ground-floor", outlet: 6 },
      { kind: "surface-without-loop", id: "surface-bath" },
      { kind: "room-air-stove", id: "heat-wood-stove" },
    ]);
    expect(heatingHints(house())).toEqual([]);
  });

  it("shows its links as connections of the trade heating (#464)", () => {
    const c = connectionsOf(house(), "heating");
    expect(c.map((x) => x.id)).toEqual([
      "heat-gas-boiler>hc-underfloor",
      "heat-gas-boiler>hc-radiators",
      "hc-radiators>bedroom-radiator",
      "hc-radiators>childrens-room-radiator",
      "hc-radiators>study-radiator",
      "hc-radiators>bathroom-towel-radiator",
      "hc-underfloor>manifold-ground-floor",
      "manifold-ground-floor:1>surface-living-room",
      "manifold-ground-floor:2>surface-living-room",
      "manifold-ground-floor:3>surface-kitchen",
      "manifold-ground-floor:4>surface-hallway",
      "manifold-ground-floor:5>surface-guest-wc",
    ]);
    expect(c.every((x) => x.kind === "feeds" && x.source.layer === "heating")).toBe(true);
    expect(c.find((x) => x.id === "manifold-ground-floor:3>surface-kitchen")?.from).toEqual({
      id: "manifold-ground-floor",
      port: "3",
    });
    expect(connectionsAt(house(), "surface-living-room")).toHaveLength(2);
  });

  it("links a stove's water jacket to the heat source it feeds", () => {
    const h = putHeatSource(house(), {
      ...heatingOf(house()).heatSources[1]!,
      waterJacket: true,
      feeds: "heat-gas-boiler",
    });
    expect(connectionsOf(h, "heating")[0]?.id).toBe("heat-wood-stove>heat-gas-boiler");
    expect(invalid(h)).toEqual([]);
  });

  it("names what is wrong", () => {
    expect(heatingProblems([], new Set())).toEqual(["heating must be an object"]);
    const problems = heatingProblems(
      {
        heatSources: [
          { id: "a", name: "", kind: "candle", combustionAir: "window" },
          { id: "b", name: "Pump", kind: "heat_pump_air", combustionAir: "room", power: -1 },
          { id: "c", name: "Stove", kind: "wood_stove", feeds: "c" },
        ],
        circuits: [
          {
            id: "x",
            name: "X",
            heatSourceId: "nope",
            type: "fast",
            flowTemperature: 35,
            returnTemperature: 40,
          },
          { id: "a", name: "Twice", feeds: [1] },
        ],
        manifolds: [
          {
            id: "m",
            name: "M",
            circuitId: "nope",
            outlets: [{ number: 1 }, { number: 1, length: 0 }, { number: 40, flow: 30 }],
          },
          { id: "used", name: "N", outlets: "1" },
        ],
        surfaces: [{ id: "s", roomId: "", kind: "roof", outline: [{ x: 0, y: 0 }], spacing: 2 }],
      },
      new Set(["used"]),
    );
    expect(problems).toEqual([
      'heating.circuits[1].id "a" is used twice',
      'heating.manifolds[1].id "used" is used twice',
      "heating.heatSources[0].name is missing",
      "heating.heatSources[0].kind must be one of gas_boiler, oil_boiler, pellet_boiler, heat_pump_air, heat_pump_ground, district_heating, wood_stove, fireplace, electric, other",
      "heating.heatSources[0].combustionAir must be room or outside",
      "heating.heatSources[1].combustionAir is only for heat sources that burn",
      "heating.heatSources[1].power must be kW between 0 and 1000",
      "heating.heatSources[2].feeds must be another heat source",
      "heating.heatSources[2].feeds needs a water jacket",
      "heating.circuits[0].heatSourceId is unknown",
      "heating.circuits[0].type must be direct or mixed",
      "heating.circuits[0].returnTemperature must be below flowTemperature",
      "heating.circuits[1].feeds must be a list of ids",
      "heating.manifolds[0].circuitId is unknown",
      "heating.manifolds[0].outlets[1].number 1 is used twice",
      "heating.manifolds[0].outlets[1].length must be metres between 0 and 300",
      "heating.manifolds[0].outlets[2].number must be 1 to 32",
      "heating.manifolds[0].outlets[2].flow must be litres per minute between 0 and 20",
      "heating.manifolds[1].outlets must be a list",
      "heating.surfaces[0].roomId is missing",
      "heating.surfaces[0].kind must be floor, wall or ceiling",
      "heating.surfaces[0].outline needs at least three points",
      "heating.surfaces[0].spacing must be centimetres between 5 and 40",
    ]);
  });

  it("is checked with the house, and its ids must not clash with other parts", () => {
    const h = putHeatingSurface(house(), { id: "kitchen", roomId: "kitchen", kind: "floor" });
    expect(invalid(h)).toEqual(['heating.surfaces[4].id "kitchen" is used twice']);
  });
});

describe("the heating as an IFCX layer (#478)", () => {
  const layers = houseToIfcx(house(), { id: "demo" });
  const data = layers.heating.data;
  const at = (kind: string, id: string) =>
    data.find((n) => n.path === ifcxPath(kind, id) && n.attributes);

  it("uses IFC classes with predefined types and keeps to the schemas", () => {
    expect(schemaProblems([layers.heating])).toEqual([]);
    expect(at("heat-source", "heat-gas-boiler")?.attributes?.["bsi::ifc::class"]).toMatchObject({
      code: "IfcBoiler",
    });
    expect(at("heating-circuit", "hc-underfloor")?.attributes?.["domusvox::heating"]).toMatchObject(
      {
        part: "circuit",
        predefinedType: "HEATING",
      },
    );
    expect(at("manifold", "manifold-ground-floor")?.attributes?.["bsi::ifc::class"]).toMatchObject({
      code: "IfcPipeFitting",
    });
  });

  it("hangs circuits under their heat source and names what they feed after Brick", () => {
    expect(at("heat-source", "heat-gas-boiler")?.children).toEqual({
      Circuit_hc_underfloor: ifcxPath("heating-circuit", "hc-underfloor"),
      Circuit_hc_radiators: ifcxPath("heating-circuit", "hc-radiators"),
    });
    expect(at("heating-circuit", "hc-underfloor")?.attributes?.["domusvox::feeds"]).toEqual([
      ifcxPath("manifold", "manifold-ground-floor"),
    ]);
    expect(at("manifold", "manifold-ground-floor")?.attributes?.["domusvox::feeds"]).toContain(
      ifcxPath("heating-surface", "surface-kitchen"),
    );
  });

  it("comes back the same from the layers", () => {
    const h = house();
    const l = houseToIfcx(h, { id: "demo" });
    const back = ifcxToHouse([l.built, l.furnishing, l.smartHome, l.heating]);
    const byId = <T extends { id: string }>(items: readonly T[] = []) =>
      [...items].sort((a, b) => a.id.localeCompare(b.id));
    const want = heatingOf(h);
    expect(byId(back.heating?.heatSources)).toEqual(byId(want.heatSources));
    expect(byId(back.heating?.circuits)).toEqual(byId(want.circuits));
    expect(byId(back.heating?.manifolds)).toEqual(byId(want.manifolds));
    expect(byId(back.heating?.surfaces)).toEqual(byId(want.surfaces));
    expect(ifcxToHouse([l.built, l.heating], h).heating).toEqual(h.heating);
    expect(ifcxToHouse([l.built], h).heating).toEqual(h.heating);
  });
});
