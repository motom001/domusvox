import type { House } from "@domusvox/core";
import type { BridgedDevice } from "@domusvox/homey";
import { describe, expect, it } from "vitest";
import { createTranslator } from "../i18n/index.ts";
import {
  boardFloors,
  byZone,
  floorOfRoom,
  floorsWithRooms,
  OUTSIDE_TAB,
  outsideFloor,
  placeMany,
  readyPlace,
} from "./board.ts";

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

describe("devices outside on the board (#614)", () => {
  const t = createTranslator("de");
  const sited: House = {
    ...house,
    building: {
      ...house.building,
      site: {
        outline: [],
        sources: [],
        outdoor: [{ id: "garden", kind: "garden", use: "private" }],
      },
    },
  };

  it("offers outside after the floors, with the kinds the site has none of yet", () => {
    expect(boardFloors(house, "de", t).map((f) => f.id)).toEqual(["ground", "upper"]);
    const outside = boardFloors(sited, "de", t).at(-1);
    expect(outside?.id).toBe(OUTSIDE_TAB);
    expect(outside?.name).toBe("Draußen");
    expect(outside?.rooms.map((r) => r.name)).toEqual([
      "Garten",
      "Balkon",
      "Terrasse",
      "Stellplatz",
    ]);
    expect(floorOfRoom(sited, "garden")).toBe(OUTSIDE_TAB);
  });

  it("adds the terrace when the first device goes there", () => {
    const terrace = outsideFloor(sited, t)?.rooms.find((r) => r.name === "Terrasse");
    if (!terrace) throw new Error("no terrace");
    const next = placeMany(sited, [device("a", "Lampe")], () => terrace.id);
    expect(next.building.site?.outdoor?.map((a) => a.id)).toEqual(["garden", "terrace"]);
    expect(next.household.devices.map((d) => d.roomId)).toEqual(["terrace"]);
    expect(readyPlace(next, "garden")).toEqual({ house: next, id: "garden" });
  });
});
