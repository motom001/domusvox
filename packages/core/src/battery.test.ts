import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { BATTERY_LOW_AT, batteryLowAt, isBatteryWeak, withBattery } from "./battery.ts";
import type { DeviceState } from "./integration.ts";
import type { House } from "./model.ts";
import { summarize } from "./status.ts";
import { parseHouse } from "./validate.ts";

const closed: DeviceState = { kind: "contact", open: false };

describe("weak batteries of every sensor (#735)", () => {
  it("takes the system's own battery low first, else the percentage", () => {
    expect(isBatteryWeak(withBattery(closed, { percent: 15 }))).toBe(true);
    expect(isBatteryWeak(withBattery(closed, { percent: 60 }))).toBe(false);
    expect(isBatteryWeak(withBattery(closed, { percent: 10, low: false }))).toBe(false);
    expect(isBatteryWeak(withBattery(closed, { percent: 60, low: true }))).toBe(true);
    expect(isBatteryWeak(withBattery(closed, { percent: 25 }), 30)).toBe(true);
    expect(isBatteryWeak(closed)).toBe(false);
    // Smoke alarms keep saying it their way (#244).
    expect(isBatteryWeak({ kind: "alarm", alarm: false, lowBattery: true })).toBe(true);
  });

  it("shows an empty battery as not answering, never as closed", () => {
    expect(withBattery(closed, { percent: 0 })).toEqual({ kind: "unavailable" });
    expect(withBattery(closed, undefined)).toBe(closed);
    expect(withBattery(closed, { percent: 101.4 })).toEqual({
      ...closed,
      battery: { percent: 100 },
    });
  });

  it("names the weak batteries in one line of the summary, with Ben's threshold", () => {
    const house = parseHouse(demo);
    const states = new Map<string, DeviceState>(
      house.household.devices.map((d) => [d.id, { kind: "unavailable" }]),
    );
    states.set("kitchen-window", withBattery(closed, { percent: 18 }));
    states.set("bedroom-window", withBattery(closed, { percent: 28 }));
    expect(summarize(house, states).lowBattery.map((d) => d.id)).toEqual(["kitchen-window"]);
    expect(batteryLowAt(house)).toBe(BATTERY_LOW_AT);

    const ben: House = { ...house, household: { ...house.household, batteryLowAt: 30 } };
    expect(parseHouse(JSON.parse(JSON.stringify(ben))).household.batteryLowAt).toBe(30);
    expect(
      summarize(ben, states)
        .lowBattery.map((d) => d.id)
        .sort(),
    ).toEqual(["bedroom-window", "kitchen-window"]);
    const odd = { ...house, household: { ...house.household, batteryLowAt: 90 } };
    expect(() => parseHouse(JSON.parse(JSON.stringify(odd)))).toThrow(/batteryLowAt/);
  });
});
