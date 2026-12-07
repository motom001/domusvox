import { describe, expect, it } from "vitest";
import type { DeviceState } from "./integration.ts";
import { HOUSE_SCHEMA, type House } from "./model.ts";
import { airHints, ClimateHistory, roomClimate, trendOf } from "./room-climate.ts";

const MINUTE = 60_000;

const house = (): House => ({
  schema: HOUSE_SCHEMA,
  building: { name: "Test", floors: [{ id: "ground", name: "Ground", level: 0 }] },
  apartment: {
    rooms: [
      { id: "bath", floorId: "ground", name: "Bath", area: { x: 0, y: 0, width: 2, depth: 3 } },
      { id: "hall", floorId: "ground", name: "Hall", area: { x: 2, y: 0, width: 2, depth: 3 } },
    ],
  },
  household: {
    devices: [
      { id: "bath-fan", roomId: "bath", kind: "fan", name: "Fan" },
      { id: "bath-humidity", roomId: "bath", kind: "humidity", name: "Humidity" },
      { id: "bath-temperature", roomId: "bath", kind: "temperature", name: "Thermometer" },
      { id: "hall-temperature", roomId: "hall", kind: "temperature", name: "Thermometer" },
    ],
  },
});

const states = (entries: Record<string, DeviceState>) => new Map(Object.entries(entries));

describe("room climate (#483)", () => {
  it("reads temperature, humidity and fans of a room", () => {
    const climate = roomClimate(
      house(),
      states({
        "bath-fan": { kind: "fan", on: true, percent: 60 },
        "bath-humidity": { kind: "humidity", percent: 78.4 },
        "bath-temperature": { kind: "temperature", celsius: 22.46 },
      }),
      "bath",
    );
    expect(climate).toMatchObject({ celsius: 22.5, humidity: 78, fanOn: true });
    expect(climate.fans.map((f) => f.id)).toEqual(["bath-fan"]);
  });

  it("leaves out what does not answer", () => {
    const climate = roomClimate(
      house(),
      states({ "bath-humidity": { kind: "unavailable" } }),
      "bath",
    );
    expect(climate.humidity).toBeUndefined();
    expect(climate.fanOn).toBe(false);
  });

  it("keeps one value a minute for 24 hours, in memory only", () => {
    const history = new ClimateHistory();
    const t0 = Date.UTC(2026, 11, 7, 7, 0);
    history.add(states({ "bath-humidity": { kind: "humidity", percent: 80 } }), t0);
    history.add(states({ "bath-humidity": { kind: "humidity", percent: 79 } }), t0 + 20_000);
    expect(history.samples("bath-humidity")).toEqual([{ at: t0, value: 79 }]);
    history.add(
      states({ "bath-humidity": { kind: "humidity", percent: 60 } }),
      t0 + 25 * 60 * MINUTE,
    );
    expect(history.samples("bath-humidity")).toEqual([{ at: t0 + 25 * 60 * MINUTE, value: 60 }]);
  });

  it("tells a falling, rising or steady humidity", () => {
    const t0 = 0;
    const falling = [
      { at: t0, value: 78 },
      { at: t0 + 10 * MINUTE, value: 70 },
      { at: t0 + 20 * MINUTE, value: 61 },
    ];
    expect(trendOf(falling, t0 + 20 * MINUTE)).toEqual({
      trend: "falling",
      from: 78,
      to: 61,
      minutes: 20,
    });
    expect(
      trendOf(
        [
          { at: 0, value: 50 },
          { at: 10 * MINUTE, value: 51 },
        ],
        10 * MINUTE,
      )?.trend,
    ).toBe("steady");
    // Too short to say.
    expect(
      trendOf(
        [
          { at: 0, value: 50 },
          { at: MINUTE, value: 60 },
        ],
        MINUTE,
      ),
    ).toBeUndefined();
  });

  it("says when to air and when the fan helps (E2)", () => {
    const h = house();
    const history = new ClimateHistory();
    const humid = states({
      "bath-fan": { kind: "fan", on: false },
      "bath-humidity": { kind: "humidity", percent: 78 },
    });
    expect(airHints(h, humid, history, 0)).toEqual([
      { roomId: "bath", kind: "airNow", humidity: 78 },
    ]);

    const running = (percent: number) =>
      states({
        "bath-fan": { kind: "fan", on: true },
        "bath-humidity": { kind: "humidity", percent },
      });
    history.add(running(78), 0);
    history.add(running(70), 10 * MINUTE);
    expect(airHints(h, running(70), history, 10 * MINUTE)[0]?.kind).toBe("fanHelping");
    history.add(running(61), 20 * MINUTE);
    // Below the mark, but still drying with the fan on: it keeps saying it helps.
    expect(airHints(h, running(61), history, 20 * MINUTE)[0]).toMatchObject({
      kind: "fanHelping",
      trend: { from: 78, to: 61, minutes: 20 },
    });
    expect(
      airHints(
        h,
        states({ "bath-humidity": { kind: "humidity", percent: 50 } }),
        new ClimateHistory(),
        0,
      ),
    ).toEqual([]);
  });
});
