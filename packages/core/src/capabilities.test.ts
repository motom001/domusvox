import { Matter } from "@matter/model";
import { describe, expect, it } from "vitest";
import { CAPABILITIES, fromMatterValue, takesCommand, toMatterValue } from "./capabilities.ts";
import { DEVICE_KINDS } from "./model.ts";

// Matter's own data model from matter.js (@matter/model, Apache-2.0), a dev dependency only.
const cluster = (name: string) => Matter.clusters.find((c) => c.name === name);

describe("the capability vocabulary (#435)", () => {
  it("covers every device kind", () => {
    expect(Object.keys(CAPABILITIES).sort()).toEqual([...DEVICE_KINDS].sort());
  });

  it("names only Matter device types, clusters, attributes and commands that exist", () => {
    const deviceTypes = new Set(Matter.deviceTypes.map((d) => d.name));
    for (const [kind, capability] of Object.entries(CAPABILITIES)) {
      for (const type of capability.deviceTypes) {
        expect(deviceTypes.has(type), `${kind}: device type ${type}`).toBe(true);
      }
      if (capability.state) {
        const { cluster: name, element } = capability.state;
        const attributes = cluster(name)?.attributes.map((a) => a.name) ?? [];
        expect(attributes, `${kind}: ${name}.${element}`).toContain(element);
      }
      for (const [action, command] of Object.entries(capability.commands)) {
        const commands = cluster(command.cluster)?.commands.map((c) => c.name) ?? [];
        expect(commands, `${kind} ${action}: ${command.cluster}.${command.element}`).toContain(
          command.element,
        );
      }
    }
  });

  it("uses clusters that each device type really has", () => {
    for (const [kind, capability] of Object.entries(CAPABILITIES)) {
      if (!capability.state) continue;
      const wanted = capability.state.cluster;
      const type = Matter.deviceTypes.find((d) => d.name === capability.deviceTypes[0]);
      const clusters = type?.requirements.map((r) => r.name) ?? [];
      expect(clusters, `${kind}: ${String(capability.deviceTypes[0])} has ${wanted}`).toContain(
        wanted,
      );
    }
  });

  it("converts to Matter's values and back", () => {
    expect(toMatterValue({ kind: "cover", position: 70 })).toBe(30);
    expect(fromMatterValue("shutter", 30)).toEqual({ kind: "cover", position: 70 });
    expect(toMatterValue({ kind: "contact", open: true })).toBe(false);
    expect(fromMatterValue("window", true)).toEqual({ kind: "contact", open: false });
    expect(toMatterValue({ kind: "temperature", celsius: 21.5 })).toBe(2150);
    expect(fromMatterValue("temperature", 2150)).toEqual({ kind: "temperature", celsius: 21.5 });
    expect(fromMatterValue("shutter", 140)).toEqual({ kind: "unavailable" });
    expect(toMatterValue({ kind: "unavailable" })).toBeUndefined();
    expect(fromMatterValue("soil", 37)).toEqual({ kind: "soil", percent: 37 });
    expect(toMatterValue({ kind: "valve", open: true })).toBe(1);
    expect(fromMatterValue("valve", 2)).toEqual({ kind: "valve", open: true });
    expect(fromMatterValue("valve", 0)).toEqual({ kind: "valve", open: false });
    expect(toMatterValue({ kind: "humidity", percent: 61.5 })).toBe(6150);
    expect(fromMatterValue("humidity", 6150)).toEqual({ kind: "humidity", percent: 61.5 });
    expect(toMatterValue({ kind: "fan", on: true })).toBe(100);
    expect(fromMatterValue("fan", 0)).toEqual({ kind: "fan", on: false, percent: 0 });
    expect(toMatterValue({ kind: "thermostat", celsius: 19.5, target: 20 })).toBe(1950);
    expect(fromMatterValue("thermostat", 1950)).toEqual({ kind: "thermostat", celsius: 19.5 });
    expect(toMatterValue({ kind: "valve", open: true })).toBe(1);
    expect(fromMatterValue("valve", 0)).toEqual({ kind: "valve", open: false });
    expect(fromMatterValue("valve", 7)).toEqual({ kind: "unavailable" });
    // Smoke and carbon monoxide alarms, also from an interconnected one, and water leaks (#244).
    expect(fromMatterValue("smoke", 1)).toEqual({ kind: "alarm", alarm: "smoke" });
    expect(fromMatterValue("smoke", 8)).toEqual({ kind: "alarm", alarm: "co" });
    expect(fromMatterValue("smoke", 3)).toEqual({ kind: "alarm", lowBattery: true });
    expect(fromMatterValue("smoke", 4)).toEqual({ kind: "alarm" });
    expect(fromMatterValue("smoke", "loud")).toEqual({ kind: "unavailable" });
    expect(toMatterValue({ kind: "alarm", alarm: "co" })).toBe(2);
    expect(toMatterValue({ kind: "alarm" }, "smoke")).toBe(0);
    expect(fromMatterValue("leak", true)).toEqual({ kind: "alarm", alarm: "water" });
    expect(toMatterValue({ kind: "alarm" }, "leak")).toBe(false);
    expect(takesCommand("smoke", "turn_off")).toBe(false);
    // Door locks (#236): only LockState 1 is locked.
    expect(fromMatterValue("lock", 1)).toEqual({ kind: "lock", locked: true });
    expect(fromMatterValue("lock", 3)).toEqual({ kind: "lock", locked: false });
    expect(fromMatterValue("lock", 9)).toEqual({ kind: "unavailable" });
    expect(toMatterValue({ kind: "lock", locked: false })).toBe(2);
    expect(takesCommand("lock", "unlock")).toBe(true);
    expect(takesCommand("door", "lock")).toBe(false);
  });

  it("says which kinds take which commands", () => {
    expect(takesCommand("light", "turn_on")).toBe(true);
    expect(takesCommand("shutter", "set_position")).toBe(true);
    expect(takesCommand("gate", "set_position")).toBe(false);
    expect(takesCommand("window", "turn_on")).toBe(false);
    expect(takesCommand("fan", "turn_off")).toBe(true);
    expect(takesCommand("humidity", "turn_on")).toBe(false);
  });
});
