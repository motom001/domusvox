import { summarize } from "@domusvox/core";
import { describe, expect, it, vi } from "vitest";
import { createDemoHouse, DemoIntegration } from "./index.ts";

describe("demo house", () => {
  it("is a valid house with two floors and a state for every device", () => {
    const house = createDemoHouse();
    expect(house.building.floors).toHaveLength(2);
    const integration = new DemoIntegration(house);
    for (const device of house.household.devices) {
      expect(integration.states().has(device.id)).toBe(true);
    }
  });

  it("starts with something to say in the status line", () => {
    const house = createDemoHouse();
    const summary = summarize(house, new DemoIntegration(house).states());
    expect(summary.level).toBe("attention");
    expect(summary.openWindows.map((d) => d.id)).toEqual(["kitchen-window"]);
    expect(summary.lightsOn.map((d) => d.id)).toEqual(["living-room-light", "hallway-light"]);
  });

  it("switches lights and tells subscribers", async () => {
    const house = createDemoHouse();
    const integration = new DemoIntegration(house);
    const listener = vi.fn();
    const unsubscribe = integration.subscribe(listener);

    await integration.execute({ deviceId: "kitchen-light", action: "turn_on" });
    expect(integration.states().get("kitchen-light")).toEqual({ kind: "light", on: true });
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    await integration.execute({ deviceId: "kitchen-light", action: "turn_off" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("moves a shutter step by step and reports that it is moving", async () => {
    vi.useFakeTimers();
    try {
      const integration = new DemoIntegration(createDemoHouse(), undefined, { shutterStepMs: 100 });
      await integration.execute({
        deviceId: "bedroom-shutter",
        action: "set_position",
        position: 100,
      });
      expect(integration.states().get("bedroom-shutter")).toEqual({
        kind: "cover",
        position: 0,
        moving: "opening",
      });
      vi.advanceTimersByTime(500);
      expect(integration.states().get("bedroom-shutter")).toEqual({
        kind: "cover",
        position: 50,
        moving: "opening",
      });
      // Tapping again while it moves turns it around.
      await integration.execute({
        deviceId: "bedroom-shutter",
        action: "set_position",
        position: 0,
      });
      vi.advanceTimersByTime(1000);
      expect(integration.states().get("bedroom-shutter")).toEqual({ kind: "cover", position: 0 });
      integration.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses to switch devices that are not lights", async () => {
    const integration = new DemoIntegration(createDemoHouse());
    await expect(
      integration.execute({ deviceId: "kitchen-window", action: "turn_on" }),
    ).rejects.toThrow(/cannot be switched/);
    await expect(
      integration.execute({ deviceId: "kitchen-light", action: "set_position", position: 0 }),
    ).rejects.toThrow(/cannot be moved/);
  });
});
