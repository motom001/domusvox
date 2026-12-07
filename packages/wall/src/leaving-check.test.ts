import { summarize, type DeviceState } from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import { leavingDevices, lightsStillOn } from "./components/LeavingCheck.tsx";

describe("the leaving check (#403)", () => {
  const house = createDemoHouse();
  const [door, window, light, camera] = [
    house.household.devices.find((d) => d.kind === "door"),
    house.household.devices.find((d) => d.kind === "window"),
    house.household.devices.find((d) => d.kind === "light"),
    house.household.devices.find((d) => d.kind === "camera"),
  ];

  it("lists doors first, then windows, lights and what cannot be told, never cameras", () => {
    if (!door || !window || !light) throw new Error("demo house changed");
    const states = new Map<string, DeviceState>(
      house.household.devices.map((d) => [d.id, { kind: "unavailable" }]),
    );
    for (const d of house.household.devices) {
      if (d.kind === "light") states.set(d.id, { kind: "light", on: false });
      if (d.kind === "window" || d.kind === "door" || d.kind === "gate")
        states.set(d.id, { kind: "contact", open: false });
      if (d.kind === "shutter") states.set(d.id, { kind: "cover", position: 0 });
      if (d.kind === "temperature") states.set(d.id, { kind: "temperature", celsius: 20 });
      if (d.kind === "humidity") states.set(d.id, { kind: "humidity", percent: 50 });
      if (d.kind === "fan") states.set(d.id, { kind: "fan", on: false });
      if (d.kind === "thermostat") states.set(d.id, { kind: "thermostat", target: 20 });
      if (d.kind === "valve") states.set(d.id, { kind: "valve", open: true });
      if (d.kind === "smoke" || d.kind === "leak") states.set(d.id, { kind: "alarm" });
      if (d.kind === "lock") states.set(d.id, { kind: "lock", locked: true });
    }
    states.set(light.id, { kind: "light", on: true });
    states.set(window.id, { kind: "contact", open: true });
    states.set(door.id, { kind: "contact", open: true });
    const list = leavingDevices(summarize(house, states));
    expect(list.map((d) => d.id)).toEqual([door.id, window.id, light.id]);
    if (camera) expect(list).not.toContain(camera);
    expect(lightsStillOn(list, states)).toEqual([light]);
  });

  it("names an unlocked front door right after the open doors (#236)", () => {
    const states = new Map<string, DeviceState>();
    for (const d of house.household.devices) {
      if (d.kind === "light") states.set(d.id, { kind: "light", on: false });
      else if (d.kind === "window" || d.kind === "door" || d.kind === "gate")
        states.set(d.id, { kind: "contact", open: false });
      else states.set(d.id, { kind: "alarm" });
    }
    states.set("front-door-lock", { kind: "lock", locked: false });
    expect(leavingDevices(summarize(house, states)).map((d) => d.id)).toEqual(["front-door-lock"]);
  });

  it("puts an alarm going off first and a low battery after the lights (#244)", () => {
    const states = new Map<string, DeviceState>(
      house.household.devices.map((d) => [d.id, { kind: "light", on: false }]),
    );
    for (const d of house.household.devices) {
      if (d.kind === "window" || d.kind === "door" || d.kind === "gate")
        states.set(d.id, { kind: "contact", open: false });
      if (d.kind !== "light" && d.kind !== "window" && d.kind !== "door" && d.kind !== "gate")
        states.set(d.id, { kind: "alarm" });
      if (d.kind === "lock") states.set(d.id, { kind: "lock", locked: true });
    }
    states.set("landing-smoke", { kind: "alarm", lowBattery: true });
    states.set("laundry-leak", { kind: "alarm", alarm: "water" });
    if (light) states.set(light.id, { kind: "light", on: true });
    const list = leavingDevices(summarize(house, states)).map((d) => d.id);
    expect(list).toEqual(["laundry-leak", light?.id, "landing-smoke"]);
  });
});
