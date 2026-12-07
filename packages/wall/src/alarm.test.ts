import { summarize, type DeviceState } from "@domusvox/core";
import { createDemoHouse, initialDemoStates } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import { alarmRooms, soundingAlarms } from "./components/AlarmAlert.tsx";
import { stateLabel } from "./components/DeviceControl.tsx";
import { createTranslator } from "./i18n/index.ts";
import { statusText } from "./status-text.ts";

describe("smoke, carbon monoxide and water alarms (#244)", () => {
  const house = createDemoHouse();
  const t = createTranslator("en");
  const quiet = () => new Map<string, DeviceState>(initialDemoStates(house));

  it("are quiet in the demo house and leave the status line as it was", () => {
    const states = quiet();
    expect(soundingAlarms(house, states)).toEqual([]);
    expect(summarize(house, states).alarms).toEqual([]);
  });

  it("put smoke and carbon monoxide before water and name their rooms for the plan", () => {
    const states = quiet();
    states.set("laundry-leak", { kind: "alarm", alarm: "water" });
    states.set("landing-smoke", { kind: "alarm", alarm: "smoke" });
    expect(soundingAlarms(house, states).map((a) => a.device.id)).toEqual([
      "landing-smoke",
      "laundry-leak",
    ]);
    expect([...alarmRooms(house, states)].sort()).toEqual(["landing", "laundry"]);
  });

  it("say what and where in the status line, first, and name a low battery", () => {
    const states = quiet();
    states.set("hallway-smoke", { kind: "alarm", alarm: "co" });
    states.set("landing-smoke", { kind: "alarm", lowBattery: true });
    const text = statusText(summarize(house, states), house, t, "en", states);
    expect(text.headline).toBe("Alarm!");
    expect(text.lines[0]).toBe("Carbon monoxide alarm: Smoke alarm, Hallway");
    expect(text.lines).toContain("1 alarm needs a new battery: Smoke alarm, Landing");
  });

  it("show their state in words on the device", () => {
    expect(stateLabel({ kind: "alarm", alarm: "water" }, "en", t)).toBe("Water leak!");
    expect(stateLabel({ kind: "alarm", lowBattery: true }, "en", t)).toBe("Battery low");
    expect(stateLabel({ kind: "alarm" }, "en", t)).toBe("Quiet");
  });
});
