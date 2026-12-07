import { createDemoHouse } from "@domusvox/demo-house";
import type { HubDevice } from "@domusvox/hub";
import { describe, expect, it } from "vitest";
import { newDevices } from "./new-devices.ts";

const device = (id: string, zones: readonly string[]): HubDevice => ({
  id,
  name: id,
  kind: "light",
  zones,
  state: { kind: "light", on: false },
  source: "homey",
});

describe("new devices: where are they? (#13)", () => {
  it("asks about devices without a room, with the room their zone suggests", () => {
    const house = createDemoHouse();
    const placed = house.household.devices[0]!;
    const found = newDevices(
      house,
      [device(placed.id, []), device("homey-lamp", ["Kitchen"]), device("homey-plug", ["Shed"])],
      new Set(),
    );
    expect(found.map((f) => [f.device.id, f.roomId])).toEqual([
      ["homey-lamp", "kitchen"],
      ["homey-plug", undefined],
    ]);
  });

  it("keeps quiet about devices someone said later to", () => {
    const house = createDemoHouse();
    expect(newDevices(house, [device("homey-lamp", ["Kitchen"])], new Set(["homey-lamp"]))).toEqual(
      [],
    );
  });
});
