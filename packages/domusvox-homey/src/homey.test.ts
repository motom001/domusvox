import { createDemoHouse } from "@domusvox/demo-house";
import type { House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import devicesJson from "./fixtures/devices.json" with { type: "json" };
import zonesJson from "./fixtures/zones.json" with { type: "json" };
import {
  bridge,
  domusvoxId,
  kindOf,
  normalizeName,
  placeInHouse,
  stateOf,
  writeFor,
  zonePath,
  type HomeyDevice,
  type HomeyZone,
} from "./homey.ts";

const devices = Object.values(devicesJson) as HomeyDevice[];
const zones = new Map(Object.values(zonesJson as Record<string, HomeyZone>).map((z) => [z.id, z]));
const byName = (name: string) => {
  const d = devices.find((x) => x.name === name);
  if (!d) throw new Error(name);
  return d;
};

describe("Homey devices in DomusVox terms", () => {
  it("knows lights, contacts, gates, shutters, temperatures and cameras", () => {
    expect(kindOf(byName("Kitchen light"))).toBe("light");
    expect(kindOf(byName("Kitchen window"))).toBe("window");
    expect(kindOf(byName("Front door"))).toBe("door");
    expect(kindOf(byName("Garage door"))).toBe("gate");
    expect(kindOf(byName("Living room shutter"))).toBe("shutter");
    expect(kindOf(byName("Living room climate"))).toBe("temperature");
    expect(kindOf(byName("Floor lamp"))).toBe("light");
    expect(kindOf(byName("Driveway camera"))).toBe("camera");
    expect(kindOf(byName("Washing machine plug"))).toBeUndefined();
  });

  it("reads door and gate from German names too", () => {
    const contact = (name: string): HomeyDevice => ({
      id: "x",
      name,
      zone: "z",
      class: "sensor",
      capabilities: ["alarm_contact"],
    });
    expect(kindOf(contact("Haustür"))).toBe("door");
    expect(kindOf(contact("Terrassentuer"))).toBe("door");
    expect(kindOf(contact("Hoftor"))).toBe("gate");
    expect(kindOf(contact("Fenster Bad"))).toBe("window");
  });

  it("turns capability values into states and never guesses", () => {
    expect(stateOf(byName("Kitchen light"), "light")).toEqual({ kind: "light", on: true });
    expect(stateOf(byName("Kitchen window"), "window")).toEqual({ kind: "contact", open: true });
    expect(stateOf(byName("Front door"), "door")).toEqual({ kind: "contact", open: false });
    expect(stateOf(byName("Garage door"), "gate")).toEqual({ kind: "contact", open: false });
    expect(stateOf(byName("Living room shutter"), "shutter")).toEqual({
      kind: "cover",
      position: 25,
    });
    expect(stateOf(byName("Living room climate"), "temperature")).toEqual({
      kind: "temperature",
      celsius: 21.4,
    });
    expect(stateOf(byName("Hallway light"), "light")).toEqual({ kind: "unavailable" });
  });

  it("turns commands into capability writes", () => {
    const light = byName("Kitchen light");
    const shutter = byName("Living room shutter");
    expect(writeFor({ deviceId: domusvoxId(light.id), action: "turn_off" }, light)).toEqual({
      homeyId: light.id,
      capability: "onoff",
      value: false,
    });
    expect(
      writeFor(
        { deviceId: domusvoxId(shutter.id), action: "set_position", position: 140 },
        shutter,
      ),
    ).toEqual({ homeyId: shutter.id, capability: "windowcoverings_set", value: 1 });
    expect(
      writeFor({ deviceId: domusvoxId(light.id), action: "turn_on" }, shutter),
    ).toBeUndefined();
    expect(
      writeFor({ deviceId: domusvoxId(shutter.id), action: "turn_on" }, shutter),
    ).toBeUndefined();
  });

  it("follows zones up to the top", () => {
    expect(zonePath(byName("Kitchen light").zone, zones)).toEqual([
      "Kitchen",
      "Ground floor",
      "Home",
    ]);
    const loop = new Map<string, HomeyZone>([
      ["a", { id: "a", name: "A", parent: "b" }],
      ["b", { id: "b", name: "B", parent: "a" }],
    ]);
    expect(zonePath("a", loop)).toEqual(["A", "B"]);
  });

  it("bridges only what DomusVox shows, with prefixed ids", () => {
    const bridged = bridge(devices, zones);
    expect(bridged).toHaveLength(9);
    expect(bridged.every((d) => d.id.startsWith("homey:"))).toBe(true);
  });
});

describe("placing Homey devices in the house", () => {
  const empty = (house: House): House => ({ ...house, household: { devices: [] } });

  it("matches zone names to room names in any language", () => {
    expect(normalizeName(" Küche ")).toBe("kuche");
    const { placed, unplaced } = placeInHouse(empty(createDemoHouse()), bridge(devices, zones));
    const room = (name: string) => placed.find((d) => d.name === name)?.roomId;
    expect(room("Kitchen window")).toBe("kitchen");
    expect(room("Floor lamp")).toBe("living-room");
    expect(room("Front door")).toBe("hallway");
    expect(unplaced.map((d) => d.name).sort()).toEqual(["Driveway camera", "Garage door"]);
  });

  it("uses a parent zone when the device's own zone has no room", () => {
    const house = empty(createDemoHouse());
    const [first] = bridge([byName("Kitchen light")], zones);
    if (!first) throw new Error("no device");
    const moved = { ...first, zones: ["Pantry", "Küche", "Home"] };
    expect(placeInHouse(house, [moved]).placed[0]?.roomId).toBe("kitchen");
  });

  it("keeps devices the house already has", () => {
    const house = createDemoHouse();
    const [first] = bridge([byName("Kitchen light")], zones);
    if (!first) throw new Error("no device");
    const same = { ...first, id: "kitchen-light" };
    expect(placeInHouse(house, [same]).placed).toEqual([]);
  });
});
