import { parseHouse, type House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { floorOf, planFromPlaces, takeOverPlaces, type Place } from "./places.ts";

// Made-up zones, the way Homey nests them.
const zones: Place[] = [
  { id: "home", name: "Zuhause" },
  { id: "eg", name: "Erdgeschoss", parent: "home" },
  { id: "kitchen", name: "Küche", parent: "eg" },
  { id: "living", name: "Wohnzimmer", parent: "eg" },
  { id: "og", name: "1. OG", parent: "home" },
  { id: "bath", name: "Bad", parent: "og" },
  { id: "kids", name: "Kinderzimmer", parent: "og" },
  { id: "cellar", name: "Keller", parent: "home" },
  { id: "heating", name: "Heizungsraum", parent: "cellar" },
  { id: "garden", name: "Garten", parent: "home" },
  { id: "garage", name: "Garage", parent: "home" },
];

const empty: House = {
  schema: "domusvox.house/0.1",
  building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Erdgeschoss" }] },
  apartment: { rooms: [], walls: [] },
  household: { devices: [] },
} as unknown as House;

describe("a house from the smart home's places (#366)", () => {
  it("reads floors from their names", () => {
    expect(floorOf("Erdgeschoss")).toBe(0);
    expect(floorOf("EG")).toBe(0);
    expect(floorOf("2. OG")).toBe(2);
    expect(floorOf("Obergeschoss")).toBe(1);
    expect(floorOf("Keller")).toBe(-1);
    expect(floorOf("Dachgeschoss")).toBe("attic");
    expect(floorOf("Ground floor")).toBe(0);
    expect(floorOf("Küche")).toBeUndefined();
  });

  it("makes floors with their rooms and leaves the garden out", () => {
    const plan = planFromPlaces(zones, "Erdgeschoss");
    expect(plan.floors.map((f) => [f.name, f.level, f.rooms.map((r) => r.name)])).toEqual([
      ["Keller", -1, ["Heizungsraum"]],
      ["Erdgeschoss", 0, ["Küche", "Wohnzimmer", "Garage"]],
      ["1. OG", 1, ["Bad", "Kinderzimmer"]],
    ]);
    expect(plan.floors[1]?.rooms[0]).toEqual({ name: "Küche", use: "kitchen" });
    expect(plan.outside).toEqual(["Garten"]);
  });

  it("puts rooms of a flat list on the ground floor", () => {
    const plan = planFromPlaces(
      [
        { id: "a", name: "Kitchen" },
        { id: "b", name: "Bedroom" },
      ],
      "Ground floor",
    );
    expect(plan.floors).toEqual([
      {
        name: "Ground floor",
        level: 0,
        rooms: [
          { name: "Kitchen", use: "kitchen" },
          { name: "Bedroom", use: "bedroom" },
        ],
      },
    ]);
  });

  it("adds the rooms with typical sizes, keeps what is there, and stays a valid house", () => {
    const plan = planFromPlaces(zones, "Erdgeschoss");
    const { house, added } = takeOverPlaces(empty, plan);
    expect(added).toBe(6);
    expect(house.building.floors.map((f) => [f.level, f.name])).toEqual([
      [-1, "Keller"],
      [0, "Erdgeschoss"],
      [1, "1. OG"],
    ]);
    const kitchen = house.apartment.rooms.find((r) => r.name === "Küche");
    expect(kitchen).toMatchObject({
      floorId: "ground",
      use: "kitchen",
      provenance: { origin: "estimated" },
    });
    expect(kitchen?.area).toEqual({ x: 0, y: 0, width: 3.5, depth: 3 });
    expect(() => parseHouse(house)).not.toThrow();
    // Taking over again adds nothing.
    expect(takeOverPlaces(house, plan).added).toBe(0);
  });
});
