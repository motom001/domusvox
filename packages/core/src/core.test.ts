import { describe, expect, it } from "vitest";
import {
  devicePosition,
  floorExtent,
  HOUSE_SCHEMA,
  HouseValidationError,
  localize,
  parseHouse,
  roomOutline,
  summarize,
  type DeviceState,
  type House,
} from "./index.ts";

const house = (): House => ({
  schema: HOUSE_SCHEMA,
  building: { name: "Test", floors: [{ id: "ground", name: "Ground", level: 0 }] },
  apartment: {
    rooms: [
      {
        id: "kitchen",
        floorId: "ground",
        name: { en: "Kitchen", de: "Küche" },
        area: { x: 0, y: 0, width: 4, depth: 3 },
      },
      { id: "hall", floorId: "ground", name: "Hall", area: { x: 4, y: 0, width: 2, depth: 5 } },
    ],
  },
  household: {
    devices: [
      { id: "kitchen-light", roomId: "kitchen", kind: "light", name: "Light" },
      {
        id: "kitchen-window",
        roomId: "kitchen",
        kind: "window",
        name: "Window",
        position: { x: 2, y: 0 },
      },
      { id: "front-door", roomId: "hall", kind: "door", name: "Front door" },
    ],
  },
});

const states = (entries: Record<string, DeviceState>) => new Map(Object.entries(entries));

describe("localize", () => {
  it("picks the language, falls back to English, accepts plain strings", () => {
    expect(localize({ en: "Kitchen", de: "Küche" }, "de")).toBe("Küche");
    expect(localize({ en: "Kitchen", de: "Küche" }, "fr")).toBe("Kitchen");
    expect(localize({ de: "Küche" }, "fr")).toBe("Küche");
    expect(localize("Hall", "de")).toBe("Hall");
  });
});

describe("geometry", () => {
  it("measures the floor and places devices without a position in the room centre", () => {
    const h = house();
    expect(floorExtent(h, "ground")).toEqual({ width: 6, depth: 5 });
    expect(devicePosition(h, h.household.devices[0]!)).toEqual({ x: 2, y: 1.5 });
    expect(devicePosition(h, h.household.devices[1]!)).toEqual({ x: 2, y: 0 });
  });
});

describe("parseHouse", () => {
  it("accepts a valid house", () => {
    expect(parseHouse(house())).toEqual(house());
  });

  it("reports every problem at once", () => {
    const broken = JSON.parse(JSON.stringify(house())) as {
      apartment: { rooms: { floorId: string; area: { width: number } }[] };
      household: { devices: { id: string; kind: string; roomId: string }[] };
    };
    broken.apartment.rooms[0]!.floorId = "attic";
    broken.apartment.rooms[1]!.area.width = 0;
    broken.household.devices[1]!.kind = "toaster";
    broken.household.devices[2]!.id = "kitchen-light";
    broken.household.devices[2]!.roomId = "garage";

    try {
      parseHouse(broken);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(HouseValidationError);
      const problems = (error as HouseValidationError).problems;
      expect(problems).toEqual([
        "apartment.rooms[0].floorId must name an existing floor",
        "apartment.rooms[1].area needs x, y >= 0 and width, depth > 0 in metres",
        "household.devices[1].kind must be one of light, window, door, shutter, temperature",
        'household.devices[2].id "kitchen-light" is used more than once',
        "household.devices[2].roomId must name an existing room",
      ]);
    }
  });

  it("accepts room outlines, walls and openings, and checks their references", () => {
    const base = house();
    const withParts: House = {
      ...base,
      apartment: {
        rooms: base.apartment.rooms.map((r) =>
          r.id === "kitchen"
            ? {
                ...r,
                outline: [
                  { x: 0, y: 0 },
                  { x: 4, y: 0 },
                  { x: 4, y: 3 },
                  { x: 0, y: 3 },
                ],
              }
            : r,
        ),
        walls: [
          {
            id: "wall-kitchen-hall",
            floorId: "ground",
            roomIds: ["kitchen", "hall"],
            start: { x: 4, y: 0 },
            end: { x: 4, y: 3 },
            thickness: 0.12,
            height: 2.5,
          },
        ],
        openings: [
          {
            id: "door-kitchen-hall",
            floorId: "ground",
            kind: "door",
            wallId: "wall-kitchen-hall",
            roomIds: ["kitchen", "hall"],
            start: { x: 4, y: 1 },
            end: { x: 4, y: 1.9 },
            height: 2,
          },
        ],
      },
    };
    expect(parseHouse(withParts)).toEqual(withParts);

    const broken = JSON.parse(JSON.stringify(withParts)) as {
      apartment: {
        rooms: { outline: unknown }[];
        openings: { kind: string; wallId: string; roomIds: string[] }[];
      };
    };
    broken.apartment.rooms[0]!.outline = [{ x: 0, y: 0 }];
    broken.apartment.openings[0]!.kind = "hatch";
    broken.apartment.openings[0]!.wallId = "nowhere";
    broken.apartment.openings[0]!.roomIds = ["garage"];
    expect(() => parseHouse(broken)).toThrow(
      expect.objectContaining({
        problems: [
          "apartment.rooms[0].outline needs at least three points with x and y in metres",
          "apartment.openings[0].roomIds must list existing rooms",
          "apartment.openings[0].kind must be one of door, window, opening",
          "apartment.openings[0].wallId must name an existing wall",
        ],
      }) as Error,
    );
  });

  it("gives every room an outline, from its rectangle if needed", () => {
    expect(roomOutline(house().apartment.rooms[1]!)).toEqual([
      { x: 4, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 5 },
      { x: 4, y: 5 },
    ]);
  });

  it("rejects input that is not a house", () => {
    expect(() => parseHouse(null)).toThrow(HouseValidationError);
    expect(() => parseHouse({ schema: "other" })).toThrow(/building is missing/);
  });
});

describe("summarize", () => {
  it("is ok when everything is closed and off", () => {
    const s = summarize(
      house(),
      states({
        "kitchen-light": { kind: "light", on: false },
        "kitchen-window": { kind: "contact", open: false },
        "front-door": { kind: "contact", open: false },
      }),
    );
    expect(s.level).toBe("ok");
  });

  it("lists open windows, open doors, lights on and devices that do not answer", () => {
    const s = summarize(
      house(),
      states({
        "kitchen-light": { kind: "light", on: true },
        "kitchen-window": { kind: "contact", open: true },
      }),
    );
    expect(s.level).toBe("attention");
    expect(s.lightsOn.map((d) => d.id)).toEqual(["kitchen-light"]);
    expect(s.openWindows.map((d) => d.id)).toEqual(["kitchen-window"]);
    expect(s.openDoors).toEqual([]);
    expect(s.unavailable.map((d) => d.id)).toEqual(["front-door"]);
  });
});
