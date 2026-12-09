import type { House } from "@domusvox/core";
import type { BridgedDevice } from "@domusvox/homey";
import { describe, expect, it } from "vitest";
import { byZone, floorOfRoom, floorsWithRooms, placeMany } from "./board.ts";

const house: House = {
  schema: "domusvox.house/0.1",
  building: {
    name: "Test",
    floors: [
      { id: "upper", level: 1, name: "Upper floor" },
      { id: "ground", level: 0, name: "Ground floor" },
      { id: "attic", level: 2, name: "Attic" },
    ],
  },
  apartment: {
    rooms: [
      { id: "study", floorId: "ground", name: "Study", area: { x: 0, y: 0, width: 3, depth: 3 } },
      {
        id: "kitchen",
        floorId: "ground",
        name: "Kitchen",
        area: { x: 3, y: 0, width: 3, depth: 3 },
      },
      { id: "bath", floorId: "upper", name: "Bath", area: { x: 0, y: 0, width: 2, depth: 2 } },
    ],
  },
  household: { devices: [] },
} as unknown as House;

const device = (id: string, name: string, zones: string[] = []): BridgedDevice => ({
  id,
  name,
  kind: "light",
  zones,
  state: { kind: "light", on: false },
});

describe("the device board (#47)", () => {
  it("offers the floors with rooms from the lowest up, their rooms by name", () => {
    expect(floorsWithRooms(house, "en")).toEqual([
      {
        id: "ground",
        name: "Ground floor",
        rooms: [
          { id: "kitchen", name: "Kitchen" },
          { id: "study", name: "Study" },
        ],
      },
      { id: "upper", name: "Upper floor", rooms: [{ id: "bath", name: "Bath" }] },
    ]);
    expect(floorOfRoom(house, "bath")).toBe("upper");
    expect(floorOfRoom(house, "gone")).toBeUndefined();
  });

  it("groups devices by their own zone, those without one last", () => {
    const groups = byZone(
      [
        device("a", "Spot", ["Kitchen", "Home"]),
        device("b", "Lamp"),
        device("c", "Ceiling", ["Kitchen"]),
        device("d", "Lantern", ["Garden"]),
      ],
      "en",
    );
    expect(groups.map((g) => [g.zone, g.devices.map((d) => d.name)])).toEqual([
      ["Garden", ["Lantern"]],
      ["Kitchen", ["Ceiling", "Spot"]],
      ["", ["Lamp"]],
    ]);
  });

  it("puts several devices into one room, or each into its own", () => {
    const lamps = [device("a", "Spot"), device("b", "Lamp")];
    const together = placeMany(house, lamps, () => "kitchen");
    expect(together.household.devices.map((d) => [d.id, d.roomId])).toEqual([
      ["a", "kitchen"],
      ["b", "kitchen"],
    ]);
    const apart = placeMany(house, lamps, (d) => (d.id === "a" ? "bath" : undefined));
    expect(apart.household.devices.map((d) => [d.id, d.roomId])).toEqual([["a", "bath"]]);
  });
});
