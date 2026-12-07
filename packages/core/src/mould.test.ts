import { describe, expect, it } from "vitest";
import type { DeviceState } from "./integration.ts";
import { HOUSE_SCHEMA, type House } from "./model.ts";
import {
  assumedUValue,
  dewPoint,
  gapToSide,
  outsideSides,
  roomMould,
  RSI,
  surfaceHumidity,
  surfaceTemperature,
} from "./mould.ts";
import { houseToIfcx } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import { ClimateHistory } from "./room-climate.ts";
import { parseHouse } from "./validate.ts";

const HOUR = 3_600_000;

const house = (extra: Partial<House["apartment"]> = {}, built: number | null = 1965): House => ({
  schema: HOUSE_SCHEMA,
  building: {
    name: "Test",
    floors: [{ id: "ground", name: "Ground", level: 0 }],
    ...(built === null ? {} : { built }),
  },
  apartment: {
    rooms: [
      { id: "bed", floorId: "ground", name: "Bed", area: { x: 0, y: 0, width: 4, depth: 4 } },
      { id: "hall", floorId: "ground", name: "Hall", area: { x: 4, y: 0, width: 2, depth: 4 } },
    ],
    furniture: [
      {
        id: "wardrobe",
        roomId: "bed",
        category: "storage",
        footprint: [
          { x: 0.5, y: 0 },
          { x: 2.5, y: 0 },
          { x: 2.5, y: 0.6 },
          { x: 0.5, y: 0.6 },
        ],
        height: 2,
      },
    ],
    ...extra,
  },
  household: {
    devices: [
      { id: "bed-humidity", roomId: "bed", kind: "humidity", name: "Humidity" },
      { id: "bed-temperature", roomId: "bed", kind: "temperature", name: "Thermometer" },
    ],
  },
});

const states = (entries: Record<string, DeviceState>) => new Map(Object.entries(entries));

describe("mould physics (#485)", () => {
  it("matches the example of the issue", () => {
    // 20 °C, 50 % inside, −5 °C outside, uninsulated wall U 1.4.
    const free = surfaceTemperature(1.4, RSI.free, 20, -5);
    expect(free).toBeCloseTo(13, 0);
    expect(surfaceHumidity(20, 50, free)).toBeCloseTo(81, 0);
    const behind = surfaceTemperature(1.4, RSI.direct, 20, -5);
    expect(behind).toBeLessThan(5);
    expect(surfaceHumidity(20, 50, behind)).toBe(100);
    // Well insulated wall, wardrobe right at it.
    const insulated = surfaceTemperature(0.25, RSI.direct, 20, -5);
    expect(insulated).toBeCloseTo(15, 0);
    expect(surfaceHumidity(20, 50, insulated)).toBeLessThan(75);
  });

  it("knows the dew point and the wall of an era", () => {
    expect(dewPoint(20, 50)).toBeCloseTo(9.3, 1);
    expect(assumedUValue(1900)).toBe(1.7);
    expect(assumedUValue(1965)).toBe(1.2);
    expect(assumedUValue(2024)).toBe(0.23);
  });
});

describe("outside walls (#485)", () => {
  it("finds the sides no other room shares", () => {
    const sides = outsideSides(house(), "bed");
    // Top, bottom and left of the bedroom; the right side is shared with the hall.
    expect(sides).toHaveLength(3);
    expect(sides.some((s) => s.start.x === 4 && s.end.x === 4)).toBe(false);
  });

  it("takes drawn walls that bound one room only", () => {
    const walled = house({
      walls: [
        {
          id: "w1",
          floorId: "ground",
          roomIds: ["bed"],
          start: { x: 0, y: 0 },
          end: { x: 4, y: 0 },
        },
        {
          id: "w2",
          floorId: "ground",
          roomIds: ["bed", "hall"],
          start: { x: 4, y: 0 },
          end: { x: 4, y: 4 },
        },
      ],
    });
    expect(outsideSides(walled, "bed").map((s) => s.wall?.id)).toEqual(["w1"]);
  });

  it("measures the gap of furniture standing along a wall", () => {
    const [top] = outsideSides(house(), "bed");
    const wardrobe = house().apartment.furniture?.[0];
    if (!top || !wardrobe) throw new Error("missing");
    expect(gapToSide(wardrobe, top)).toBe(0);
    const away = {
      ...wardrobe,
      footprint: wardrobe.footprint.map((p) => ({ ...p, y: p.y + 0.3 })),
    };
    expect(gapToSide(away, top)).toBeUndefined();
  });
});

describe("mould risk of a room (#485)", () => {
  it("warns behind the wardrobe on assumed values and names the basis", () => {
    const result = roomMould(house(), new Map(), "bed");
    expect(result?.basis).toMatchObject({
      uValue: 1.2,
      uSource: "year",
      year: 1965,
      humiditySource: "assumed",
      insideMeasured: false,
      outsideMeasured: false,
    });
    const behind = result?.spots.find((s) => s.furniture?.id === "wardrobe");
    expect(behind).toMatchObject({ cover: "direct", level: "risk" });
    // A free wall at 50 % assumed is not worth a word.
    expect(result?.spots.every((s) => s.furniture)).toBe(true);
  });

  it("shows nothing for a well built wall", () => {
    const good = house({}, 2020);
    expect(roomMould(good, new Map(), "bed")?.spots).toEqual([]);
  });

  it("knows nothing without year or U-value", () => {
    expect(roomMould(house({}, null), new Map(), "bed")).toBeUndefined();
    expect(roomMould(house(), new Map(), "nowhere")).toBeUndefined();
  });

  it("only watches a short humid moment and warns when it lasts", () => {
    const humid = states({
      "bed-humidity": { kind: "humidity", percent: 70 },
      "bed-temperature": { kind: "temperature", celsius: 20 },
    });
    const now = Date.now();
    const short = roomMould(house(), humid, "bed", { now });
    expect(short?.basis.humiditySource).toBe("short");
    expect(short?.spots.every((s) => s.level === "watch")).toBe(true);

    const history = new ClimateHistory();
    for (let h = 13; h >= 0; h--) history.add(humid, now - h * HOUR);
    const lasting = roomMould(house(), humid, "bed", { now, history });
    expect(lasting?.basis.humiditySource).toBe("lasting");
    expect(lasting?.spots.some((s) => s.level === "risk" && !s.furniture)).toBe(true);
  });

  it("uses the wall's own U-value before the year", () => {
    const walled = house({
      walls: [
        {
          id: "w1",
          floorId: "ground",
          roomIds: ["bed"],
          start: { x: 0, y: 0 },
          end: { x: 4, y: 0 },
          uValue: 0.2,
        },
      ],
    });
    const result = roomMould(walled, new Map(), "bed", { outsideCelsius: -5 });
    expect(result?.basis).toMatchObject({ uValue: 0.2, uSource: "wall", outsideMeasured: true });
  });

  it("checks year and U-value in the house file", () => {
    const bad = {
      ...house(),
      building: { ...house().building, built: 65 },
    };
    expect(() => parseHouse(bad)).toThrow(/building.built/);
  });
});

describe("year and U-value in IFCX (#485)", () => {
  it("travel as YearOfConstruction and ThermalTransmittance", () => {
    const walled = house({
      walls: [
        {
          id: "w1",
          floorId: "ground",
          roomIds: ["bed"],
          start: { x: 0, y: 0 },
          end: { x: 4, y: 0 },
          uValue: 0.35,
        },
      ],
    });
    const layers = houseToIfcx(walled, { id: "t", timestamp: "2026-12-07T00:00:00Z" });
    const back = ifcxToHouse([layers.built]);
    expect(back.building.built).toBe(1965);
    expect(back.apartment.walls?.[0]?.uValue).toBe(0.35);
  });
});
