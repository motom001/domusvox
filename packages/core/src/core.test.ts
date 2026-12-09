import { describe, expect, it } from "vitest";
import {
  devicePosition,
  floorExtent,
  leafTip,
  leavesOf,
  openness,
  partById,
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
        "household.devices[1].kind must be one of light, window, door, gate, shutter, temperature, camera, doorbell, fan, humidity, thermostat, soil, valve, lock, alarm, plug, speaker, motion, power, other",
        'household.devices[2].id "kitchen-light" is used more than once',
        "household.devices[2].roomId must name an existing room or outdoor area",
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

  it("leaves cameras out, they have nothing to report", () => {
    const h = house();
    const camera = { id: "cam", roomId: "kitchen", kind: "camera" as const, name: "Camera" };
    const s = summarize(
      { ...h, household: { devices: [...h.household.devices, camera] } },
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

describe("windows, doors and gates that stand open (#210)", () => {
  const withParts = (): House => {
    const h = house();
    return {
      ...h,
      apartment: {
        ...h.apartment,
        openings: [
          {
            id: "kitchen-window-opening",
            floorId: "ground",
            kind: "window",
            roomIds: ["kitchen"],
            start: { x: 1, y: 0 },
            end: { x: 2, y: 0 },
            hinge: "start",
            swing: "right",
          },
        ],
        furniture: [
          {
            id: "drive-gate",
            roomId: "hall",
            category: "gate",
            footprint: [
              { x: 0, y: 5 },
              { x: 3.6, y: 5 },
              { x: 3.6, y: 5.1 },
              { x: 0, y: 5.1 },
            ],
            height: 1.2,
          },
        ],
      },
      household: {
        devices: [
          ...h.household.devices.map((d) =>
            d.id === "kitchen-window"
              ? {
                  id: d.id,
                  roomId: d.roomId,
                  kind: d.kind,
                  name: d.name,
                  attachedTo: "kitchen-window-opening",
                }
              : d,
          ),
          {
            id: "gate",
            roomId: "hall",
            kind: "gate",
            name: "Drive gate",
            attachedTo: "drive-gate",
          },
        ],
      },
    };
  };

  it("checks what a sensor is attached to", () => {
    expect(() => parseHouse(withParts())).not.toThrow();
    const wrong = withParts();
    const devices = wrong.household.devices.map((d) =>
      d.id === "gate" ? { ...d, attachedTo: "nowhere" } : d,
    );
    expect(() => parseHouse({ ...wrong, household: { devices } })).toThrow(
      /attachedTo must name an existing opening or piece of furniture/,
    );
    const thermometer = {
      id: "hall-temperature",
      roomId: "hall",
      kind: "temperature" as const,
      name: "Hall",
      attachedTo: "drive-gate",
    };
    expect(() =>
      parseHouse({ ...wrong, household: { devices: [...wrong.household.devices, thermometer] } }),
    ).toThrow(/attachedTo is not for temperature sensors/);
  });

  // #289: a lamp put into its fitting in Workbench → Smart home made the whole house
  // unreadable, and Home showed the demo house instead.
  it("lets a lamp sit in its light fitting and a shutter on its window", () => {
    const h = withParts();
    const devices = [
      ...h.household.devices.map((d) =>
        d.id === "kitchen-light" ? { ...d, attachedTo: "drive-gate" } : d,
      ),
      {
        id: "kitchen-shutter",
        roomId: "kitchen",
        kind: "shutter" as const,
        name: "Kitchen shutter",
        attachedTo: "kitchen-window-opening",
      },
    ];
    expect(() => parseHouse({ ...h, household: { devices } })).not.toThrow();
  });

  it("lets a camera sit on its piece of furniture and keep a stream address", () => {
    const h = withParts();
    const camera = {
      id: "yard-camera",
      roomId: "hall",
      kind: "camera" as const,
      name: "Yard camera",
      attachedTo: "drive-gate",
      stream: "rtsp://192.168.1.20:554/live",
    };
    const ok = { ...h, household: { devices: [...h.household.devices, camera] } };
    expect(() => parseHouse(ok)).not.toThrow();
    const cameraDevice = parseHouse(ok).household.devices.find((d) => d.id === "yard-camera");
    expect(cameraDevice && devicePosition(ok, cameraDevice)).toEqual({ x: 1.8, y: 5.05 });
    const badStream = { ...camera, stream: "javascript:alert(1)" };
    expect(() =>
      parseHouse({ ...h, household: { devices: [...h.household.devices, badStream] } }),
    ).toThrow(/stream must be an http, https or rtsp address/);
    const streamOnLight = h.household.devices.map((d) =>
      d.id === "kitchen-light" ? { ...d, stream: "https://example.org/live" } : d,
    );
    expect(() => parseHouse({ ...h, household: { devices: streamOnLight } })).toThrow(
      /stream is only for cameras/,
    );
  });

  it("puts a sensor in the middle of its part unless it has a position", () => {
    const h = withParts();
    const window = h.household.devices.find((d) => d.id === "kitchen-window");
    expect(window && devicePosition(h, window)).toEqual({ x: 1.5, y: 0 });
  });

  it("tells closed, tilted and open apart", () => {
    expect(openness({ kind: "contact", open: false })).toBe("closed");
    expect(openness({ kind: "contact", open: true, tilted: true })).toBe("tilted");
    expect(openness({ kind: "contact", open: true })).toBe("open");
  });

  it("finds the leaves and swings them about the hinge", () => {
    const h = withParts();
    const window = partById(h, "kitchen-window-opening");
    if (!window) throw new Error("missing");
    const [leaf] = leavesOf(window);
    // Swinging "right" of start to end is the normal (-dy, dx), here +y.
    expect(leaf).toEqual({ hinge: { x: 1, y: 0 }, tip: { x: 2, y: 0 }, towards: { x: -0, y: 1 } });
    const open = leaf && leafTip(leaf, 90);
    expect(open?.x).toBeCloseTo(1);
    expect(open?.y).toBeCloseTo(1);
    const gate = partById(h, "drive-gate");
    if (!gate) throw new Error("missing");
    // 3.6 m wide: two leaves meeting in the middle.
    expect(leavesOf(gate).map((l) => [l.hinge.x, l.tip.x])).toEqual([
      [0, 1.8],
      [3.6, 1.8],
    ]);
  });

  it("lists open gates and tilted windows", () => {
    const s = summarize(
      withParts(),
      states({
        "kitchen-light": { kind: "light", on: false },
        "kitchen-window": { kind: "contact", open: true, tilted: true },
        "front-door": { kind: "contact", open: false },
        gate: { kind: "contact", open: true, position: 40 },
      }),
    );
    expect(s.level).toBe("attention");
    expect(s.openWindows.map((d) => d.id)).toEqual(["kitchen-window"]);
    expect(s.tilted.map((d) => d.id)).toEqual(["kitchen-window"]);
    expect(s.openGates.map((d) => d.id)).toEqual(["gate"]);
  });
});
