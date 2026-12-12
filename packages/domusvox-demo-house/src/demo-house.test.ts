import { summarize } from "@domusvox/core";
import { describe, expect, it, vi } from "vitest";
import {
  createDemoHouse,
  DEMO_DAY,
  DEMO_MOMENTS,
  DemoIntegration,
  playDemoDay,
  startDemo,
} from "./index.ts";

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

describe("demo furniture (found while testing 0.5.0-next)", () => {
  it("keeps every door free on both sides, as far as the door is wide", () => {
    const house = createDemoHouse();
    const floorOf = new Map(house.apartment.rooms.map((r) => [r.id, r.floorId]));
    const blocked: string[] = [];
    for (const piece of house.apartment.furniture ?? []) {
      const xs = piece.footprint.map((p) => p.x);
      const ys = piece.footprint.map((p) => p.y);
      for (const door of house.apartment.openings ?? []) {
        if (door.kind !== "door" || door.floorId !== floorOf.get(piece.roomId)) continue;
        const width = Math.hypot(door.end.x - door.start.x, door.end.y - door.start.y);
        const upright = door.start.x === door.end.x;
        const zone = upright
          ? [
              door.start.x - width,
              door.start.x + width,
              Math.min(door.start.y, door.end.y),
              Math.max(door.start.y, door.end.y),
            ]
          : [
              Math.min(door.start.x, door.end.x),
              Math.max(door.start.x, door.end.x),
              door.start.y - width,
              door.start.y + width,
            ];
        const [x0, x1, y0, y1] = zone as [number, number, number, number];
        if (
          Math.min(...xs) < x1 &&
          Math.max(...xs) > x0 &&
          Math.min(...ys) < y1 &&
          Math.max(...ys) > y0
        ) {
          blocked.push(`${piece.id} blocks ${door.id}`);
        }
      }
    }
    expect(blocked).toEqual([]);
  });
});

describe("demo bathroom fan (#483)", () => {
  it("dries the humid bathroom while the fan runs", async () => {
    vi.useFakeTimers();
    try {
      const integration = new DemoIntegration(createDemoHouse(), undefined, { dryStepMs: 1000 });
      expect(integration.states().get("bathroom-humidity")).toEqual({
        kind: "humidity",
        percent: 74,
      });
      await integration.execute({ deviceId: "bathroom-fan", action: "turn_on" });
      expect(integration.states().get("bathroom-fan")).toEqual({ kind: "fan", on: true });
      vi.advanceTimersByTime(3000);
      expect(integration.states().get("bathroom-humidity")).toEqual({
        kind: "humidity",
        percent: 68,
      });
      vi.advanceTimersByTime(60_000);
      expect(integration.states().get("bathroom-humidity")).toEqual({
        kind: "humidity",
        percent: 55,
      });
      integration.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("demo day", () => {
  it("only uses devices of the demo house, with fitting states", () => {
    const house = createDemoHouse();
    const states = new DemoIntegration(house).states();
    for (const event of DEMO_DAY) {
      expect(states.get(event.deviceId)?.kind, event.deviceId).toBe(event.state.kind);
    }
  });

  it("has two bells, and someone talks on the garden gate's intercom (#585)", () => {
    const house = createDemoHouse();
    const bells = house.household.devices.filter((d) => d.kind === "doorbell");
    expect(bells.map((b) => b.id)).toEqual(["front-door-bell", "garden-gate-bell"]);
    expect(bells[0]?.attachedTo).toBe("front-door-opening");
    expect(
      DEMO_DAY.some(
        (e) => e.deviceId === "garden-gate-bell" && e.state.kind === "doorbell" && e.state.talking,
      ),
    ).toBe(true);
    expect(DEMO_DAY.some((e) => e.deviceId === "front-door-bell")).toBe(true);
  });

  it("ends where it started, so the loop never drifts", () => {
    const house = createDemoHouse();
    const integration = new DemoIntegration(house, undefined, { shutterStepMs: 0 });
    const before = new Map(integration.states());
    vi.useFakeTimers();
    try {
      const stop = playDemoDay(integration, { intervalMs: 1000 });
      vi.advanceTimersByTime(DEMO_DAY.length * 1000);
      stop();
      expect(new Map(integration.states())).toEqual(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("changes the house while it plays and stops when asked", () => {
    const house = createDemoHouse();
    const integration = new DemoIntegration(house);
    const listener = vi.fn();
    integration.subscribe(listener);
    vi.useFakeTimers();
    try {
      const stop = playDemoDay(integration, { intervalMs: 1000 });
      vi.advanceTimersByTime(1000);
      expect(integration.states().get("bathroom-window")).toEqual({
        kind: "contact",
        open: true,
        tilted: true,
      });
      stop();
      vi.advanceTimersByTime(5000);
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("demo links (#730)", () => {
  it("only uses devices of the demo house, with fitting states", () => {
    const states = new DemoIntegration(createDemoHouse()).states();
    for (const [name, events] of Object.entries(DEMO_MOMENTS)) {
      for (const event of events) {
        expect(states.get(event.deviceId)?.kind, `${name}: ${event.deviceId}`).toBe(
          event.state.kind,
        );
      }
    }
  });

  it("opens with the front door ringing and keeps the house still", () => {
    const integration = new DemoIntegration(createDemoHouse());
    vi.useFakeTimers();
    try {
      startDemo(integration, "doorbell", { intervalMs: 1000 });
      const after = new Map(integration.states());
      expect(after.get("front-door-bell")).toEqual({ kind: "doorbell", ringing: true });
      vi.advanceTimersByTime(10_000);
      expect(new Map(integration.states())).toEqual(after);
    } finally {
      vi.useRealTimers();
    }
  });

  it("plays the demo day without a known moment", () => {
    for (const demo of [null, "toString", "something"]) {
      const integration = new DemoIntegration(createDemoHouse());
      vi.useFakeTimers();
      try {
        const stop = startDemo(integration, demo, { intervalMs: 1000 });
        vi.advanceTimersByTime(1000);
        expect(integration.states().get("bathroom-window"), String(demo)).toEqual({
          kind: "contact",
          open: true,
          tilted: true,
        });
        stop();
      } finally {
        vi.useRealTimers();
      }
    }
  });
});
